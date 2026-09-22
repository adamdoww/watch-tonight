import { Tabs, useSegments } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { primeAds } from '@/lib/ads';
import { useAuth } from '@/lib/auth';
import { useDesktop } from '@/lib/desktop';
import { markWatched } from '@/lib/library';
import {
  deferConfirmation,
  markNotWatched,
  pendingConfirmation,
  restorePending,
  suppress,
  type PendingMovie,
} from '@/lib/watching';
import { PendingPrompt, type PromptStep, type Reason } from '@/ui/PendingPrompt';
import { PosterFlight, type PosterRect } from '@/ui/PosterFlight';
import { TabBar } from '@/ui/TabBar';
import { Toast, useToast } from '@/ui/Toast';
import { TopNav } from '@/ui/TopNav';

export default function AppLayout() {
  const { stage, setupComplete } = useAuth();
  const desktop = useDesktop();

  /**
   * Consent and the tracking prompt, asked once, HERE — on arrival in the app rather than
   * during the quiz wait. They used to run inside the loading screen's four-second ad
   * budget, which meant a new user answered two system dialogs and then saw no ad at all,
   * because the budget was gone by the time either was dismissed.
   *
   * This spot covers both audiences with one call: someone who has just finished
   * onboarding lands here immediately afterwards, and an existing user hits it on their
   * next launch. Doing it on the onboarding "ready" screen would only ever reach the first
   * of those.
   *
   * Fire and forget on purpose — nothing on this screen waits for it, and a refusal is an
   * ordinary outcome that means non-personalised ads rather than no app.
   *
   * ⚠ THE GUARD IS NOT OPTIONAL, AND AN EMPTY DEPENDENCY ARRAY HERE IS A BUG. Seen on the
   * device 2026-09-15: Apple's tracking prompt appeared **over the welcome screen**, to a
   * signed-out stranger who had not yet chosen to sign in.
   *
   * The cause is the root layout's own rule — the gate draws a cover OVER the navigator
   * rather than unmounting it, because unmounting `<Stack>` tears down the whole tree
   * including AuthProvider. So on a cold start this layout MOUNTS before the redirect to
   * /welcome lands, and a mount-only effect fires regardless of who is looking at it.
   *
   * Asking permission to track before someone has signed in is bad manners, is the wrong
   * moment to spend a one-shot prompt iOS never shows twice, and invites an App Review
   * question about why a signed-out app wants the IDFA.
   *
   * Gating on `setupComplete` rather than merely `signed-in` is deliberate: an account
   * exists from the `create` screen onward, so signed-in alone would still fire mid
   * onboarding. This waits until country and services are chosen, which is exactly the
   * moment the user first reaches the app for real. `primeAds` short-circuits on `started`,
   * so re-running as the state settles is free.
   */
  useEffect(() => {
    if (stage !== 'signed-in' || !setupComplete) return;
    void primeAds();
  }, [stage, setupComplete]);

  return (
    // A plain wrapper so the confirmation can sit beside the navigator rather than inside
    // a tab. Tabs is never unmounted or swapped — the root layout already paid for that
    // lesson once, and tearing a navigator down takes its whole subtree with it.
    <View style={{ flex: 1 }}>
      <Tabs
        // A browser gets a web app's top bar, not the phone's floating pill. Positioned by the
        // navigator rather than drawn over the scenes, so they start below it on their own.
        tabBar={(props) => (desktop ? <TopNav {...props} /> : <TabBar {...props} />)}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: '#000' },
          tabBarPosition: desktop ? 'top' : 'bottom',
        }}
      >
        <Tabs.Screen name="index" options={{ title: 'Tonight' }} />
        <Tabs.Screen name="library" options={{ title: 'Library' }} />
        <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
      </Tabs>

      <PendingConfirmation />
    </View>
  );
}

/**
 * Flow 5's six-hour loop, hung on the app shell rather than on any one tab.
 *
 * WHY HERE. "On app open" means whichever tab they land on, and the shell is the only
 * thing all three share. Putting it on Tonight would mean someone who opens straight into
 * their Library is never asked.
 *
 * AND WHY NOT HIGHER. The root layout would also cover the quiz and the picks screen, and
 * being stopped mid-quiz to be asked about last night is worse than waiting until they are
 * done. Those are root-level routes outside this group, so mounting here is the boundary —
 * but this layout stays mounted UNDER them while they are open, hence the segments guard
 * below. Without it the modal draws over the quiz.
 */
function PendingConfirmation() {
  const { session } = useAuth();
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const { width, height } = useWindowDimensions();
  const { toast, announce } = useToast();

  const userId = session?.user.id ?? null;

  const [movie, setMovie] = useState<PendingMovie | null>(null);
  const [step, setStep] = useState<PromptStep>('ask');
  /** The poster in mid-air, on its way into the Library tab. */
  const [flight, setFlight] = useState<{ posterUrl: string | null; from: PosterRect } | null>(null);

  // Whether a prompt is already up, read from inside the check without making it a
  // dependency — re-registering the AppState listener on every open would drop it.
  const showing = useRef(false);

  const check = useCallback(async () => {
    if (!userId || showing.current) return;
    try {
      const due = await pendingConfirmation();
      if (!due) return;
      showing.current = true;
      setStep('ask');
      setMovie(due);
    } catch {
      // A failed check is not worth telling anyone about: nothing was lost, and the same
      // question comes back on the next app open.
    }
  }, [userId]);

  /**
   * On mount, and on every return to the foreground.
   *
   * The foreground half is not extra — it is what makes this work at all. iOS apps are
   * almost never fully quit, so on a real phone "app open" is a return from background;
   * a mount-only check would fire roughly once a week. On web, a reload IS a mount, which
   * is the spec's "reappears on refresh".
   */
  useEffect(() => {
    void check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => sub.remove();
  }, [check]);

  /** Leaves `step` alone: resetting it here would flip the panel back to the question for
   *  the 190ms it spends animating out. It is set when the next prompt opens instead. */
  function close() {
    showing.current = false;
    setMovie(null);
  }

  /**
   * Where the flying poster lands: the middle tab of the floating pill.
   *
   * Derived rather than measured. TabBar centres the pill horizontally and Library is the
   * middle of three, so x is simply the centre of the screen; y comes from the same
   * insets.bottom + 10 the bar itself sits on, plus half its height. The poster shrinks to
   * a near-point on arrival, so a few points either way cannot be seen — and measuring
   * would mean threading a ref out through the tabBar render prop for nothing.
   */
  const libraryTab = { x: width / 2, y: height - insets.bottom - 10 - TAB_BAR_HEIGHT / 2 };

  /**
   * The poster flies into the Library tab, and only THEN does the toast appear — because
   * the toast is the caption on the animation, not a separate announcement.
   *
   * The write does not wait for either. It starts immediately and runs alongside, so the
   * animation is never the thing holding up a database round trip.
   */
  async function onWatched(from: PosterRect | null) {
    const m = movie;
    close();
    if (!userId || !m) return;

    const saved = markWatched(userId, m.id);
    if (from) setFlight({ posterUrl: m.posterUrl, from });

    try {
      await saved;
      // No flight — reduced motion, or the measurement failed — so nothing else is going
      // to say it happened.
      if (!from) announce('Added to your library', null, 'added');
    } catch {
      setFlight(null);
      announce('Could not save that. Try again.', m.posterUrl);
    }
  }

  /**
   * Per the spec this tap alone decides the state — the movie is not watched, full stop.
   * The follow-up only decides whether a suppression row joins it, which is why escaping
   * the follow-up is a complete and correct answer rather than a dropped one.
   */
  async function onDidntWatch() {
    const m = movie;
    if (!userId || !m) return;
    setStep('reason');
    try {
      await markNotWatched(userId, m.id);
    } catch {
      close();
      announce('Could not save that. Try again.', m.posterUrl);
    }
  }

  /**
   * Back out of the follow-up, all the way to the question.
   *
   * It has to UNWIND the not_watched write, not just change the panel: "Didn't watch"
   * records the state on its own tap, so leaving that row in place would put the user back
   * in front of "Did you watch this?" about something already answered — and the X on that
   * panel would then defer a movie that is no longer pending.
   *
   * pendingSince is restored to its original value rather than now, so backing out cannot
   * quietly buy another six hours of silence.
   */
  function onBack() {
    const m = movie;
    setStep('ask');
    if (!userId || !m) return;
    restorePending(userId, m.id, m.pendingSince).catch(() => {
      announce('Could not undo that. Try again.', m.posterUrl);
    });
  }

  async function onReason(reason: Reason) {
    const m = movie;
    close();
    if (!m) return;

    // Architecture rule 9: a circumstantial "didn't watch" returns the movie to the pool
    // and writes NO suppression. Nothing left to WRITE — but there is something to say.
    //
    // Without a line here the app went silent on the one answer that needs reassuring:
    // the user has just told it they did not watch something, and nothing on screen said
    // whether that counted against the movie. It does not, and saying so is the point.
    //
    // Deliberately parallel to the dislike toast — a short acknowledgement, then the
    // consequence — so the two outcomes read as a matched pair rather than one being an
    // event and the other a non-event. "Night" is the app's own unit.
    if (reason === 'circumstantial') {
      announce("No problem. We'll suggest it another night.", m.posterUrl);
      return;
    }

    try {
      const s = await suppress(m.id, 'disliked');
      // Rule 4 means this may have taken a whole franchise. Saying "this movie" while nine
      // of them went is a lie the user finds out about later, so the toast names whichever
      // it actually was.
      announce(
        s.seriesLabel
          ? `Got it. We won't show ${s.seriesLabel} again.`
          : "Got it. We won't show this movie again.",
        m.posterUrl,
      );
    } catch {
      announce('Could not save that. Try again.', m.posterUrl);
    }
  }

  /**
   * The X and the backdrop, which mean different things in the two panels.
   *
   * On the question it is the spec's defer: nothing recorded, still pending, asked again
   * in six hours — and that needs a WRITE, because the movie is still over six hours
   * pending the moment the sheet closes. Without `deferred_at` the prompt would return on
   * the very next app open and the X would be a button that does nothing.
   *
   * On the follow-up it is a neutral non-answer, which the spec says is the same as a
   * circumstantial one. The movie is already not_watched and back in the pool.
   */
  function onDismiss() {
    const m = movie;
    const wasAsking = step === 'ask';
    close();
    if (!userId || !m || !wasAsking) return;
    deferConfirmation(userId, m.id).catch(() => {});
  }

  // Mounted under the quiz and the picks screen while those are open, so the prompt is
  // withheld until the user is actually back in the app.
  const inApp = segments[0] === '(app)';

  return (
    <>
      <PendingPrompt
        movie={inApp ? movie : null}
        step={step}
        onWatched={onWatched}
        onDidntWatch={onDidntWatch}
        onReason={onReason}
        onBack={onBack}
        onDismiss={onDismiss}
      />
      {/*
        Higher than the Library's own toast, and measured rather than guessed: Tonight
        anchors its content at insets.bottom + TAB_CLEARANCE (120) and the quiz button is
        the last thing in it, so a strip at the Library's +96 lands ON the app's single
        most important button and leaves a sliver of red showing above it. 186 clears the
        button's top edge with room to spare, and on the other two tabs it is simply a
        little further up the screen.
      */}
      <Toast toast={toast} bottom={insets.bottom + 186} gutter={12} />

      {/*
        Above the tab bar, and OUTSIDE the sheet: the sheet is a Modal, and nothing inside
        one can animate onto the screen behind it.
      */}
      {flight ? (
        <PosterFlight
          posterUrl={flight.posterUrl}
          from={flight.from}
          to={libraryTab}
          onDone={() => {
            setFlight(null);
            announce('Added to your library', null, 'added');
          }}
        />
      ) : null}
    </>
  );
}

/**
 * The floating pill's height: 6pt of padding, a 9 + 22 + 4 + 12 + 9 tab, 6pt more. Only
 * used to aim the poster flight, so it is a constant here rather than a measurement.
 */
const TAB_BAR_HEIGHT = 68;
