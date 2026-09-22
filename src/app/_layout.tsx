import * as Linking from 'expo-linking';
import { Stack, usePathname, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider, useAuth } from '@/lib/auth';
import { conversionPending, GuestConversion } from '@/lib/guest';
import { rememberRecoveryLink } from '@/lib/recovery-link';

SplashScreen.preventAutoHideAsync();

/**
 * The only thing the gate enforces is the sign-in boundary.
 *
 * Telling us your country and services is no longer a barrier — an account that has not
 * finished that is let into the app, which shows what is still missing. Forcing it meant
 * the setup screens had nowhere for "back" to go, and it left people who quit halfway
 * stuck on a screen they could not leave.
 */
const SIGNED_OUT_SCREENS = ['welcome', 'email', 'name', 'create', 'signin'];

/**
 * Reachable while signed in: the remaining setup, opened from onboarding or later.
 *
 * 'create' is in here because the account comes into existence on that screen — the
 * stage flips to signed-in while the user is still standing on it, and without this the
 * gate throws them into the app before the screen can send them on to the questions.
 */
const SETUP_SCREENS = ['create', 'birthdate', 'country', 'services', 'seen', 'ready'];

/**
 * Root-level routes the gate does not police, in EITHER direction.
 *
 * `reset-password` is the only one, and it needs both exemptions. Someone arriving from
 * the emailed link is signed OUT until the token in the URL fragment has been read, so
 * the ordinary signed-out bounce would throw them to /welcome before the screen could
 * read it — the link would simply never work. A moment later the same screen is signed
 * IN, still mid-task, and must not be swept into the app before the new password has
 * actually been set.
 *
 * Keyed on the route rather than on a flag the screen sets, so there is no window between
 * mounting and the flag arriving where the gate can act.
 */
const UNGATED_ROOT_SCREENS = ['reset-password'];

/**
 * The account screens a GUEST may stand on, even though a guest is signed in.
 *
 * A guest has a session, so without this the gate sweeps them into the app the moment they
 * open the screens that would turn them into an account — which is every route out of
 * being a guest. 'welcome' is deliberately not here: a guest who lands on it is already
 * past it, and the way to make an account is offered inside the app.
 */
const GUEST_ACCOUNT_SCREENS = ['email', 'name', 'create', 'signin'];

function Gate() {
  const { stage, profile, justSignedIn, clearJustSignedIn, isGuest } = useAuth();
  const segments = useSegments();
  const pathname = usePathname();
  const router = useRouter();

  const inOnboarding = segments[0] === '(onboarding)';
  const screen = inOnboarding ? segments[1] ?? '' : '';

  const ungated = !inOnboarding && UNGATED_ROOT_SCREENS.includes(segments[0] ?? '');

  let target: string | null = null;
  if (ungated) {
    // Deliberately nothing. See UNGATED_ROOT_SCREENS.
  } else if (stage === 'signed-out') {
    if (!inOnboarding || !SIGNED_OUT_SCREENS.includes(screen)) target = '/welcome';
  } else if (stage === 'signed-in') {
    if (justSignedIn && !profile && !conversionPending()) {
      // A sign-in that produced no profile row is a brand new account, so it goes
      // straight to the setup questions. This lives here, keyed on the sign-in event,
      // rather than inside any one provider's code — which is what makes it apply to
      // email, Google, Apple and anything added later without each repeating it.
      // KEEP IT THAT WAY when wiring a new provider.
      //
      // Someone who merely reopened the app is not sent here: that raises
      // INITIAL_SESSION, not SIGNED_IN, and they get the app plus the unfinished alert.
      //
      // A guest converting to an account is the one sign-in that must NOT come here: they
      // answered these questions already, and `conversionPending()` is what says so. The
      // new account has no profile row yet for exactly the same reason a new account never
      // does, so the row alone cannot tell the two apart.
      target = '/country';
    } else if (
      inOnboarding &&
      !SETUP_SCREENS.includes(screen) &&
      !(isGuest && GUEST_ACCOUNT_SCREENS.includes(screen))
    ) {
      // Signed in: the app, or the setup flow. The account screens are behind them.
      target = '/';
    }
  }

  // Segments briefly report both groups mid-navigation. Comparing against the path we
  // are actually on stops that from firing a redirect to where we already are.
  const redirecting = target !== null && target !== pathname;

  useEffect(() => {
    if (redirecting && target) router.replace(target as never);
  }, [redirecting, target, router]);

  // Consume the flag once they have arrived, so it cannot fire a second time.
  useEffect(() => {
    if (justSignedIn && stage === 'signed-in' && pathname === '/country') clearJustSignedIn();
  }, [justSignedIn, stage, pathname, clearJustSignedIn]);

  useEffect(() => {
    if (stage !== 'loading') void SplashScreen.hideAsync();
  }, [stage]);

  if (stage === 'loading' || redirecting) return <View style={styles.cover} />;
  return null;
}

export default function RootLayout() {
  /*
   * ⚠ REGISTERED HERE, NOT ON THE RESET SCREEN, AND THAT IS THE WHOLE POINT.
   *
   * A deep link arriving while the app is already running is a one-off `url` event. Expo
   * Router consumes it to navigate to /reset-password, so a listener attached by that
   * screen subscribes AFTER the event has already fired and never hears it —
   * `getInitialURL()` does not cover it either, because that is only the cold start.
   * The screen then waited on a link that was never coming.
   *
   * This layout mounts before any screen, so it catches both cases. It assumes nothing
   * about who is signed in, so unlike the ads prompt in `(app)/_layout.tsx` it needs no
   * auth guard.
   */
  useEffect(() => {
    void Linking.getInitialURL().then(rememberRecoveryLink).catch(() => {});
    const sub = Linking.addEventListener('url', (event) => rememberRecoveryLink(event.url));
    return () => sub.remove();
  }, []);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <AuthProvider>
          <Stack screenOptions={{ headerShown: false }}>
            {/*
              THE iOS EDGE-SWIPE IS TURNED OFF ON EXACTLY TWO SCREENS, and both for a
              concrete reason rather than tidiness.

              `picks` is swipe-driven: the carousel is a horizontal pan, and a swipe that
              starts near the left edge is claimed by the navigator instead — so going back
              from the third movie to the second threw the user out to the Tonight tab.
              The close X is the way off this screen.

              `loading` is mid-AI-call. Swiping out of it abandons a set that has already
              been paid for and leaves the pending hand-off stranded, so the picks screen
              would come up empty and send them back to the questions.

              The quiz and /watching keep theirs: neither is swipe-driven, and on those an
              edge swipe is the ordinary iOS back that people expect.
            */}
            <Stack.Screen name="picks" options={{ gestureEnabled: false }} />
            <Stack.Screen name="loading" options={{ gestureEnabled: false }} />
          </Stack>
          <Gate />
          <GuestConversion />
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  cover: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#fff' },
});
