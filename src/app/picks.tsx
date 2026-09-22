import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  runOnUI,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/lib/auth';
import { clearPickRating, ratePick, type PickVerdict } from '@/lib/quiz';
import { AccountPrompt, type PromptReason } from '@/ui/AccountPrompt';
import { useDesktop } from '@/lib/desktop';
import { humanError } from '@/lib/errors';
import { markWatched } from '@/lib/library';
import { takePendingSet } from '@/lib/pending-quiz';
import { refreshPicks } from '@/lib/quiz';
import { supabase } from '@/lib/supabase';
import { wholeSentences } from '@/lib/text';
import { clearPending, markPending, suppress } from '@/lib/watching';
import type { Suggestion } from '@/quiz/session';
import { brand, ground } from '@/theme/colors';
import {
  BanCircleIcon,
  CheckCircleIcon,
  ChevronLeftIcon,
  CloseIcon,
  ShuffleIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from '@/ui/icons';
import { CouchMark } from '@/ui/CouchMark';
import { Toast, useToast } from '@/ui/Toast';

/**
 * The three picks, being built a section at a time. Right now: the carousel and the
 * position dots, and deliberately nothing else.
 *
 * A carousel: the centred card is full size, its neighbours shrink and dim, and enough
 * of them shows to say there is more than one.
 *
 * THE CARD IS THE POSTER, and that is now a settled question rather than a default.
 * A full-bleed HBO-style hero was built and rejected twice, and the reason is worth
 * keeping because it is a property of the DATA rather than of the design:
 *
 *   - verticalBackdrop is 720x1558, built to fill a whole phone screen. In a half-height
 *     frame it crops 57% of the composition away and magnifies what is left into an
 *     unreadable close-up.
 *   - horizontalBackdrop is a 16:9 frame grab. It survives the crop and looks cinematic,
 *     but it is an UNLABELLED STILL — you can look at it indefinitely and never learn
 *     which movie it is. That is what killed the approach.
 *   - The poster is the only image carrying the title and the art direction, which is the
 *     entire job here. It is portrait, so it cannot go full-bleed across a half-height
 *     frame, and that is the trade.
 *
 * The three picks come from the quiz Edge Function, which returns nine and shows three,
 * so the first two shuffles cost nothing.
 */

/**
 * The set already knows WHICH service each movie is on — suggest_candidates resolves it,
 * and per the spec a movie on several of the user's services shows the first match. Only
 * the branding is missing, so that is all this fetches. Availability and what a service
 * is called stay separately replaceable, the same split serviceCounts uses.
 */
async function withBranding(suggestions: Suggestion[]): Promise<Pick[]> {
  const ids = [...new Set(suggestions.map((s) => s.service_id).filter(Boolean))];
  const { data } = ids.length
    ? await supabase.from('service').select('id, name, logo_url').in('id', ids)
    : { data: [] };
  const brand = new Map(
    (data ?? []).map((s) => [
      s.id as string,
      { name: s.name as string, logoUrl: (s.logo_url as string | null) ?? null },
    ]),
  );
  return suggestions.map((s) => ({
    id: s.id,
    serviceId: s.service_id ?? null,
    title: s.title,
    poster_url: s.poster_url,
    overview: s.overview,
    release_year: s.release_year,
    runtime: s.runtime,
    why: s.why,
    service: brand.get(s.service_id) ?? null,
  }));
}

type Pick = {
  id: string;
  /** Which service it is on. Kept so the account sheet can look up the deep link. */
  serviceId: string | null;
  title: string;
  poster_url: string | null;
  overview: string | null;
  release_year: number | null;
  runtime: number | null;
  /** The AI's one reason this movie, for these answers. */
  why: string;
  /** Where the user can actually watch it. Null only if the branding lookup failed. */
  service: { name: string; logoUrl: string | null } | null;
};

/** "1h 42m". Minutes alone under an hour, because "0h 48m" is not how anyone says it. */
function runtimeLabel(minutes: number | null): string | null {
  if (!minutes) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * 1.4, matching the Library tile — not a guess. Sampled across 200 catalog posters the
 * shapes run 1.327 to 1.5: 3:4 is 42%, 1.401 is 33%, and true 2:3 is only 19%. 1.4 sits
 * in the middle of that spread and holds the worst horizontal crop to about 2.4% a side.
 */
const POSTER_RATIO = 1.4;
const GAP = 16;

/**
 * Desktop. Adam's rules for a browser: no swiping, arrows move the carousel, and a movie
 * shows either side of the centred one so the screen is not half empty.
 *
 * ⚠ THE STRIP DOES NOT TRAVEL HERE. All three cards sit in one centred row and the arrows
 * move which one is lit — the phone's translating strip leaves a bare half-screen on the
 * first and last card, which is exactly what Adam objected to. The Card's own scale and
 * opacity still say which is active, so nothing else changes.
 */
const DESK_GAP = 28;
const DESK_COLUMN = 640;
/**
 * Header, dots, identity and the red button. The card takes what is left of the window,
 * so the poster, the title and "Watch tonight" are always above the fold; the plot and
 * the why panel are what you scroll for.
 */
const DESK_CHROME = 346;
const DESK_CARD_MAX = 320;
const DESK_CARD_MIN = 210;

/** Settles without overshoot. A carousel that bounces past the card reads as loose. */
const SPRING = { damping: 20, stiffness: 200, mass: 0.5 } as const;

/** How far a drag must travel to count as a swipe, as a fraction of one card's stride. */
const COMMIT_FRACTION = 0.22;
/** …or how fast it must be moving when released, in points per second. */
const COMMIT_VELOCITY = 420;

/** Resistance past the first and last card, so the ends feel like ends. */
const RUBBER = 0.32;

/** The mark and label on a card that is out of play. Quiet — it is not an alert. */
const DISMISSED_INK = 'rgba(255,255,255,0.72)';

/**
 * Web only. A wheel is not a gesture: one two-finger flick on a trackpad arrives as a
 * burst of events that ramps up, peaks, and then decays through macOS momentum for the
 * best part of a second, with nothing in the stream marking where the fingers lifted.
 *
 * So a burst is bounded two ways. It ends when the wheel finally goes quiet — and it
 * also ends the moment the input starts ACCELERATING again after it had begun to decay,
 * which is exactly what a second flick looks like when it lands on top of the first
 * one's momentum tail. Without the second test, a quick second swipe is swallowed by
 * the first swipe's tail and reads as the carousel ignoring you.
 */
const WHEEL_QUIET_MS = 90;
/** Past this fraction of the burst's own peak, the flick is considered to be decaying. */
const WHEEL_DECAYED = 0.5;
/** A rise of this much against the last event, once decaying, is a fresh push. */
const WHEEL_REPUSH = 1.5;

/**
 * Puts the carousel on a card, and the only place its position is ever committed — so a
 * flick, a drag and a cancelled gesture all land in the same state by the same route.
 *
 * At module scope on purpose. A worklet declared inside the component and wrapped in
 * useCallback has to come through BOTH the Reanimated transform and the React Compiler
 * (`reactCompiler: true` in app.json) still marked as a worklet, or it will not run on
 * the UI thread on a device. Web papers over that — there is only one thread, so a
 * worklet that failed to compile still runs — which is exactly the kind of bug that
 * passes here and fails on the phone. At module scope there is nothing to get wrong.
 */
function settleTo(
  index: SharedValue<number>,
  position: SharedValue<number>,
  next: number,
  count: number,
  animated: boolean,
) {
  'worklet';
  const clamped = Math.max(0, Math.min(next, count - 1));
  index.value = clamped;
  position.value = animated ? withSpring(clamped, SPRING) : clamped;
}

/**
 * What the card shows when the catalog has no usable poster.
 *
 * NOT an error state, and deliberately not labelled as one. Movie of the Night sometimes
 * serves a picture of a grey file icon in place of a poster — a valid JPEG, so the image
 * loads and nothing can detect it at render time. Showing "poster unavailable" would
 * replace one broken-looking card with another.
 *
 * A typographic title card is a real poster form, so this is one: the title set large and
 * anchored bottom-left where a poster's title block sits, over the card's own raised
 * ground, under a short brand rule. Nothing here is new to the app — the colour is the
 * same #1A1A1A the "Why this one" panel uses, and the red is the app's only accent.
 */
function PosterFallback({ title, year }: { title: string; year: number | null }) {
  return (
    <View style={styles.fallback}>
      <View style={styles.fallbackRule} />
      {year ? <Text style={styles.fallbackYear}>{year}</Text> : null}
      <Text style={styles.fallbackTitle} numberOfLines={5} adjustsFontSizeToFit>
        {title}
      </Text>
    </View>
  );
}

/**
 * The desktop carousel's control. A filled disc rather than a bare chevron: at narrower
 * widths it sits over the dimmed neighbouring poster, and a plain glyph on artwork is a
 * glyph nobody can see.
 */
function Arrow({
  side,
  disabled,
  onPress,
}: {
  side: 'left' | 'right';
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={side === 'left' ? 'Previous movie' : 'Next movie'}
      aria-disabled={disabled}
      style={({ pressed }) => [
        styles.arrow,
        side === 'left' ? styles.arrowLeft : styles.arrowRight,
        disabled && styles.arrowOff,
        pressed && !disabled && styles.closePressed,
      ]}
    >
      <View style={side === 'right' ? styles.arrowFlip : undefined}>
        <ChevronLeftIcon size={26} color="#fff" />
      </View>
    </Pressable>
  );
}

/** How a card that is out of play was taken out of it. */
type Dismissal = 'watched' | 'disliked';

function Card({
  pick,
  index,
  position,
  stride,
  width,
  reduceMotion,
  dismissedAs,
}: {
  pick: Pick;
  index: number;
  /** The carousel's position in cards — 1.5 means half way between the second and third. */
  position: SharedValue<number>;
  stride: number;
  width: number;
  reduceMotion: boolean;
  /** Set once the user has said "seen it" or "not for me" about this one. */
  dismissedAs?: Dismissal;
}) {
  const style = useAnimatedStyle(() => {
    if (reduceMotion) return {};
    const at = [index - 1, index, index + 1];
    return {
      transform: [{ scale: interpolate(position.value, at, [0.86, 1, 0.86], Extrapolation.CLAMP) }],
      opacity: interpolate(position.value, at, [0.45, 1, 0.45], Extrapolation.CLAMP),
    };
  });

  return (
    // The card carries no text, so the title is the only thing a screen reader has.
    <Animated.View
      style={[{ width, height: width * POSTER_RATIO }, styles.card, style]}
      accessible
      accessibilityLabel={pick.title}
    >
      {!pick.poster_url ? (
        <PosterFallback title={pick.title} year={pick.release_year} />
      ) : (
        <Image
          source={{ uri: pick.poster_url }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={280}
          accessible={false}
          // The poster must not be hit-testable, and on web this is load-bearing.
          // expo-image renders a real <img>, and a browser answers mousedown-and-move on
          // an <img> with its OWN native image drag — which cancels the pointer stream
          // out from under the pan. A drag starting on a poster died; one starting on the
          // dark gap between them worked. Taking the image out of hit-testing entirely
          // leaves the gesture to the strip, which is the only thing that should have it.
          pointerEvents="none"
        />
      )}

      {/*
        OUT OF PLAY, BUT STILL ON SCREEN. Adam's rule: rejecting a movie does not pull a
        replacement in behind it — the card greys out and stays, and only when all three
        have gone does the app serve three more.

        The scrim is deliberately not opaque. Half the point of leaving the card there is
        that you can still see WHICH movie you turned down, so the poster has to read
        through it.

        The mark repeats the icon on the button that was just pressed, and the label says
        which one — because the two mean very different things. "Seen it" adds a movie to
        your library; "Not for me" can take a whole franchise out of the app. Those should
        never look the same afterwards.
      */}
      {dismissedAs ? (
        <View style={styles.scrim} pointerEvents="none">
          {dismissedAs === 'watched' ? (
            <CheckCircleIcon size={34} color={DISMISSED_INK} />
          ) : (
            <BanCircleIcon size={34} color={DISMISSED_INK} />
          )}
          <Text style={styles.scrimLabel}>
            {dismissedAs === 'watched' ? 'Seen it' : 'Not for me'}
          </Text>
        </View>
      ) : null}
    </Animated.View>
  );
}

export default function Picks() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const desktop = useDesktop();
  const { session, isGuest } = useAuth();

  const userId = session?.user.id ?? null;

  const [picks, setPicks] = useState<Pick[]>([]);
  const [active, setActive] = useState(0);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'empty' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [shuffling, setShuffling] = useState(false);
  const [committing, setCommitting] = useState(false);
  /**
   * Which account-only action a guest just reached for, or null. All three write saved
   * state that changes future picks, which is the boundary an account buys — so all three
   * ask for one here rather than failing at the database.
   */
  const [prompt, setPrompt] = useState<PromptReason | null>(null);
  /**
   * What the user thought of each pick, keyed by movie id. Local so the icon answers the
   * tap immediately; the row it writes is the record.
   *
   * Keyed by movie rather than by card position, because refreshing replaces the three
   * movies under the same session and a positional key would carry a verdict across to a
   * film it was never about.
   */
  const [ratings, setRatings] = useState<Record<string, PickVerdict>>({});
  const [acting, setActing] = useState(false);
  const { toast, announce } = useToast();

  /**
   * The cards the user has finished with, by id.
   *
   * Adam's rule, 2026-09-07: rejecting a movie does NOT pull a replacement in behind it.
   * The card greys out and stays on screen, and only when all three are gone does the app
   * serve three more.
   *
   * The reason is cost, and it is a better reason than it first looks. One AI call returns
   * NINE picks, so a set of three is a third of a call. Refilling one slot at a time spends
   * a stored pick every time someone rejects one movie and then watches another from the
   * same set — a pick that was paid for and never seen. Batching only ever spends when all
   * three were genuinely rejected, which makes one AI call exactly three sets of three.
   */
  const [dismissed, setDismissed] = useState<Record<string, Dismissal>>({});
  /**
   * The movie from THIS set that is currently pending, if any.
   *
   * Adam's rule: pending means "the one I chose tonight", so there is only ever one. Back
   * out of the watching screen, choose a different card, and the first commitment is
   * cleared rather than left behind as a second open question to be asked about tomorrow.
   *
   * Scoped to this set on purpose. A movie left pending from a previous night is a real
   * unanswered question and belongs to the six-hour prompt — clearing that too would mean
   * the app never asks about it.
   */
  const [committed, setCommitted] = useState<string | null>(null);

  // Wider card, and the height follows from POSTER_RATIO. The ceiling is the peeking
  // neighbours: at 0.72 about 38pt of the next poster still shows either side, which is
  // the only thing saying there are three of these.
  // Bounded by BOTH the window's height and what three across plus the arrows can take.
  const deskRow = (width - 2 * (40 + 48 + 16) - 2 * DESK_GAP) / 3;
  /**
   * Four controls on one row, within the screen's 20pt gutters.
   *
   * 92 was a fixed column when there were two of them. Four at 92 is 368pt against the
   * 353 an iPhone 15 leaves and the 335 an SE does, so the row would have run off the edge
   * — min() holds the original pitch on anything wide enough and tightens it below that.
   */
  const actionPitch = Math.min(92, (width - 40) / 4);

  const cardWidth = desktop
    ? Math.min(
        DESK_CARD_MAX,
        Math.max(DESK_CARD_MIN, Math.min((height - DESK_CHROME) / POSTER_RATIO, deskRow)),
      )
    : Math.min(width * 0.72, 300);
  const gap = desktop ? DESK_GAP : GAP;
  const stride = cardWidth + gap;
  const column = Math.min(DESK_COLUMN, width - 80);
  const sidePad = (width - cardWidth) / 2;
  const count = picks.length;

  /**
   * ONE SWIPE MOVES ONE CARD, and the way that is achieved is by owning the movement
   * outright: there is no scroll view here, so nothing moves unless this file moves it.
   *
   * Five earlier attempts all kept a horizontal ScrollView and tried to correct it after
   * the fact — snapToInterval, snapToOffsets + disableIntervalMomentum, an anchor-based
   * clamp, a debounced clamp. Every one of them lost to a mouse wheel, because the
   * scroller had already travelled two cards by the time there was anything to correct,
   * and a wheel fires neither onScrollEndDrag nor onMomentumScrollEnd to correct at.
   *
   * So: a pan gesture, which reports its own start, end and velocity on touch AND on
   * web, plus an explicit wheel handler for trackpads. Both work the same way — follow
   * the input live, then settle — and both are measured from the card the gesture STARTED
   * on, which is what caps a fling at one card however far it travels.
   */
  /** Where the strip sits, in cards. Fractional mid-drag; a whole number at rest. */
  const position = useSharedValue(0);
  /** The card we are settled on. Every gesture is measured from this, never from drift. */
  const index = useSharedValue(0);
  /** position at the moment the current drag began. */
  const from = useSharedValue(0);

  const settle = (next: number) => {
    'worklet';
    settleTo(index, position, next, count, !reduceMotion);
  };

  const pan = Gesture.Pan()
    // Horizontal intent only, so a vertical drag on the poster is not stolen from the
    // page. 10pt is enough to tell the two apart without feeling sticky.
    .activeOffsetX([-10, 10])
    // And the other half of that bargain: 12pt of vertical movement fails the pan
    // outright and hands the gesture to the ScrollView. Without it a finger dragged down
    // the poster is held by the pan, waiting to see if it turns horizontal, and the
    // screen refuses to scroll from the one place the user is most likely to start.
    .failOffsetY([-12, 12])
    .onBegin(() => {
      from.value = index.value;
    })
    .onUpdate((e) => {
      const raw = from.value - e.translationX / stride;
      // Past either end the strip still follows the finger, at a third of the distance.
      // Without this the card is simply nailed down and the gesture feels broken.
      if (raw < 0) position.value = raw * RUBBER;
      else if (raw > count - 1) position.value = count - 1 + (raw - (count - 1)) * RUBBER;
      else position.value = raw;
    })
    .onEnd((e) => {
      const travelled = Math.abs(e.translationX) > stride * COMMIT_FRACTION;
      const flicked = Math.abs(e.velocityX) > COMMIT_VELOCITY;
      // Measured from where the gesture STARTED, so however far a fling travels it can
      // still only resolve to the neighbour.
      const target = travelled || flicked ? from.value + (e.translationX < 0 ? 1 : -1) : from.value;
      settle(target);
    })
    // onEnd does not run when a gesture is cancelled rather than released — an incoming
    // call, the browser taking the pointer back. onFinalize always runs, so this is what
    // guarantees the carousel is never left resting between two cards.
    .onFinalize((_e, success) => {
      if (!success) settle(index.value);
    });

  /**
   * Web trackpads and mouse wheels, which produce no pan gesture at all.
   *
   * Treated as a drag rather than as a click: the strip follows the flick live and then
   * commits, capped at one card, exactly like the pan above. Stepping on the first event
   * of a burst and swallowing the rest also gives one card per flick, but it feels dead —
   * nothing moves until it has already arrived — and it cannot tell a second flick from
   * the first flick's momentum.
   */
  const band = useRef<View>(null);

  /**
   * What the handler needs, refreshed every render but read only when an event arrives.
   *
   * This exists so the effect below can depend on NOTHING and register its listener
   * exactly once. A burst lives across many events and several hundred milliseconds, and
   * the dots call setActive as each card boundary is crossed — so a re-render lands in
   * the middle of nearly every flick. An effect that re-runs on that re-render tears the
   * listener down and takes `origin`, `travel` and the pending timer with it, and the
   * rest of the flick is counted from nowhere.
   */
  const live = useRef({ count, stride, reduceMotion });
  live.current = { count, stride, reduceMotion };

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = band.current as unknown as HTMLElement | null;
    if (!node) return;

    let open = false; // is a burst in progress
    let origin = 0; // the card it started from
    let travel = 0; // px accumulated since it started
    let peak = 0; // the largest single delta it has seen
    let last = 0; // the previous delta, for the re-push test
    let decaying = false;
    let quiet: ReturnType<typeof setTimeout> | null = null;

    const close = () => {
      if (!open) return;
      open = false;
      if (quiet) clearTimeout(quiet);
      quiet = null;
      const { count, stride, reduceMotion } = live.current;
      settleTo(
        index,
        position,
        Math.abs(travel) > stride * COMMIT_FRACTION ? origin + (travel > 0 ? 1 : -1) : origin,
        count,
        !reduceMotion,
      );
    };

    const onWheel = (e: WheelEvent) => {
      const { count, stride } = live.current;
      if (count === 0) return;

      // HORIZONTAL ONLY, and this is a rule about ownership rather than a preference.
      // The page scrolls now, so vertical belongs to the page: taking deltaY here would
      // move the carousel when the user meant to read on, and the preventDefault below
      // would pin the screen in place whenever the pointer was over a poster.
      const delta = e.deltaX;
      const size = Math.abs(delta);
      if (size < 0.5 || Math.abs(e.deltaY) > size) return;
      e.preventDefault();

      // Accelerating again after this burst had started to fade: a second flick landing
      // on the first one's tail. Commit what the first one earned and start counting the
      // second from there, rather than losing it inside the tail.
      const repush = open && decaying && size > last * WHEEL_REPUSH && size > 3;
      if (!open || repush) {
        close();
        origin = index.value;
        travel = 0;
        peak = 0;
        last = 0;
        decaying = false;
        open = true;
      }

      peak = Math.max(peak, size);
      if (size < peak * WHEEL_DECAYED) decaying = true;
      last = size;
      travel += delta;

      // The strip follows the flick, but never past one card either way. The distance a
      // momentum tail covers is not an instruction to cross two of them.
      const raw = origin + Math.max(-stride, Math.min(travel, stride)) / stride;
      position.value =
        raw < 0
          ? raw * RUBBER
          : raw > count - 1
            ? count - 1 + (raw - (count - 1)) * RUBBER
            : raw;

      if (quiet) clearTimeout(quiet);
      quiet = setTimeout(close, WHEEL_QUIET_MS);
    };

    if (desktop) return;
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      node.removeEventListener('wheel', onWheel);
      if (quiet) clearTimeout(quiet);
    };
    // Deliberately empty of anything that changes per render. index and position are
    // useSharedValue handles, which are stable for the life of the component; everything
    // else the handler needs is read from `live` at the moment an event arrives.
  }, [index, position, desktop]);

  /**
   * Desktop: the arrows, and the arrow keys, are the only way the carousel moves. Adam's
   * call — a browser is not a touch screen, so there is no swipe to discover here.
   */
  const step = useCallback(
    (delta: number) => {
      const next = Math.max(0, Math.min(active + delta, count - 1));
      // Through the same module-level worklet the swipe settles with, rather than writing
      // the shared values from here: one way of moving this carousel, not two.
      runOnUI(settleTo)(index, position, next, count, !reduceMotion);
      setActive(next);
    },
    [active, count, index, position, reduceMotion],
  );

  useEffect(() => {
    if (!desktop || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [desktop, step]);

  // The dots follow the real position, so they turn over as the card passes the halfway
  // mark rather than waiting for it to land.
  useAnimatedReaction(
    () => Math.round(position.value),
    (now, before) => {
      if (now === before || count === 0) return;
      runOnJS(setActive)(Math.max(0, Math.min(now, count - 1)));
    },
    [count],
  );

  // A resize changes the stride under us. position is held in CARDS rather than pixels
  // precisely so this does not need to recompute anything — but a rotation mid-drag can
  // still leave it fractional, so it is put back on a card.
  useEffect(() => {
    position.value = index.value;
  }, [stride, position, index]);

  const strip = useAnimatedStyle(() => ({
    transform: [{ translateX: -position.value * stride }],
  }));

  /**
   * Receives the set. THE AI CALL NO LONGER HAPPENS HERE — /loading spends it, because the
   * wait is where the ad runs and the screen showing the ad has to own the wait. By the
   * time anyone arrives on this screen the nine picks already exist; all that is left is
   * the service branding, which is a single cheap lookup.
   *
   * Landing here without a set — a reload, or a deep link — means there is nothing to
   * show, so the user goes back to the questions rather than being served a blank screen
   * or, worse, silently charged another AI call.
   */
  useEffect(() => {
    if (!userId) return;
    const set = takePendingSet();
    if (!set) {
      router.replace('/quiz');
      return;
    }

    let live = true;
    (async () => {
      const branded = await withBranding(set.suggestions);
      if (!live) return;
      setSessionId(set.sessionId);
      setPicks(branded);
      setStatus(set.suggestions.length === 0 ? 'empty' : 'ready');
    })();

    return () => {
      live = false;
    };
  }, [userId, router]);

  /**
   * Shuffle: three others under the same answers, Flow 1 6a-6c. NOT "start over" — that
   * returns to the questions and is a different action.
   *
   * The first two cost nothing, because the picks are already paid for and stored.
   */
  async function shuffle() {
    if (!sessionId || shuffling) return;
    setShuffling(true);
    try {
      const set = await refreshPicks(sessionId);
      if (set.suggestions.length > 0) {
        setPicks(await withBranding(set.suggestions));
        setDismissed({});
        setActive(0);
        index.value = 0;
        position.value = withTiming(0, { duration: 220 });
      }
    } catch (e) {
      // The toast, NOT setError: `error` is only rendered while status !== 'ready', so on
      // a live screen it wrote to a variable nothing reads — a failed shuffle looked
      // exactly like a button that does nothing.
      announce(humanError(e, 'Could not shuffle.'));
    } finally {
      setShuffling(false);
    }
  }

  /**
   * "Watch tonight", Flow 5 step 1: the movie goes pending and the watching screen opens.
   *
   * push rather than replace, so this screen stays mounted underneath. That is what lets
   * the X on the watching screen come back to the same carousel, on the same card, with
   * `committed` intact — which is what the second-commitment rule above needs to work.
   */
  async function watchTonight() {
    const pick = picks[active];
    if (!userId || !pick || committing) return;
    // A guest can still WATCH it — the sheet offers the provider link. What needs an
    // account is the app remembering that they did.
    if (isGuest) {
      setPrompt('watch');
      return;
    }
    setCommitting(true);
    try {
      // Clear first: if this write fails the user is left with the old commitment, which
      // is truthful. Doing it the other way round could leave two pending at once.
      if (committed && committed !== pick.id) await clearPending(userId, committed);
      // The reason travels with the commitment. The watching screen cannot reach the quiz
      // session that produced it — see markPending.
      await markPending(userId, pick.id, pick.why);
      setCommitted(pick.id);
      router.push({ pathname: '/watching', params: { id: pick.id } });
    } catch (e) {
      announce(humanError(e, 'Could not save that. Try again.'), pick.poster_url);
    } finally {
      setCommitting(false);
    }
  }

  /**
   * Three more, once all three have been turned down.
   *
   * This is refreshPicks — the same call shuffle makes — because it is the same act: serve
   * the next slice of the nine already paid for, and only reach for the AI when those run
   * out. There is deliberately no second path for "replace one card".
   *
   * It also cannot hand back a sequel to something just dismissed. The nine came from one
   * suggest_candidates call, which had already collapsed every franchise to a single entry
   * before the model ever saw the list.
   */
  async function nextThree() {
    if (!sessionId) return;
    setStatus('loading');
    try {
      const set = await refreshPicks(sessionId);
      if (set.suggestions.length === 0) {
        setStatus('empty');
        return;
      }
      setPicks(await withBranding(set.suggestions));
      setDismissed({});
      setActive(0);
      index.value = 0;
      // Straight to zero rather than animated: the whole strip is being replaced, so there
      // is nothing for a glide to show.
      position.value = 0;
      setStatus('ready');
    } catch (e) {
      setError(humanError(e, 'Could not find three more.'));
      setStatus('error');
    }
  }

  /**
   * "Was this a good suggestion?" — feedback on the PICK, not on the movie.
   *
   * ⚠ DELIBERATELY NOT GATED ON `dismissed`, unlike the two controls beside it. Whether the
   * app chose well is still answerable after you have said you have seen it — arguably it
   * is only then that you can answer it. So these stay lit and tappable while the card
   * greys, and they never dim.
   *
   * Tapping the verdict you already gave takes it back. The state goes in first so the icon
   * answers the finger, and a failed write puts it back and says so — through the toast,
   * never `setError`, which is only rendered while status !== 'ready' and would be
   * invisible here.
   */
  async function rate(verdict: PickVerdict) {
    const pick = picks[active];
    if (!userId || !pick || !sessionId) return;

    const previous = ratings[pick.id];
    const next = previous === verdict ? undefined : verdict;
    setRatings((r) => ({ ...r, [pick.id]: next as PickVerdict }));

    try {
      if (next) await ratePick({ userId, sessionId, movieId: pick.id, verdict: next });
      else await clearPickRating({ userId, sessionId, movieId: pick.id });
    } catch (e) {
      setRatings((r) => ({ ...r, [pick.id]: previous as PickVerdict }));
      announce(humanError(e, 'Could not save that. Try again.'), pick.poster_url);
    }
  }

  /**
   * "Seen it" and "Not for me" — the two ways of saying not this one.
   *
   * The write lands immediately rather than being held until the set is finished. Someone
   * who taps "seen it" and closes the app has still seen it, and a batch that only commits
   * at the end would lose that.
   */
  async function dismiss(kind: Dismissal) {
    const pick = picks[active];
    if (!userId || !pick || acting || dismissed[pick.id]) return;
    if (isGuest) {
      setPrompt(kind === 'watched' ? 'seen' : 'dislike');
      return;
    }
    setActing(true);
    try {
      if (kind === 'watched') {
        // Flow 3 Path B. markWatched already exists for the Library's own "mark as
        // watched" — the same write, so it is reused rather than written again.
        await markWatched(userId, pick.id);
      } else {
        // "Not for me" on a movie they had already committed to — tap Watch tonight, back
        // out of the watching screen, then reject it. Without this the row stays PENDING
        // while also being suppressed, and six hours later the app asks "did you watch
        // this?" about a movie the user has just said no to.
        //
        // Unconditional rather than guarded on `committed`, because it is scoped to
        // state = 'pending' in the query and is therefore a no-op on anything else. The
        // 'watched' branch needs no equivalent: markWatched's upsert already overwrites
        // the state and nulls pending_since.
        await clearPending(userId, pick.id);

        const s = await suppress(pick.id, 'disliked');
        // ONLY when a franchise went. The grey card already says a single movie is gone,
        // so a toast repeating that is noise — but rule 4 can take eight more that the
        // user never sees leave, and nothing else on screen would say so.
        if (s.count > 1 && s.seriesLabel) {
          announce(`Got it. We won't show anything from ${s.seriesLabel} again.`, pick.poster_url);
        }
      }

      // A movie marked watched is no longer pending, so there is no commitment left to
      // clear if they later choose a different card.
      if (committed === pick.id) setCommitted(null);

      const next = { ...dismissed, [pick.id]: kind };
      if (Object.keys(next).length >= picks.length) await nextThree();
      else setDismissed(next);
    } catch (e) {
      announce(humanError(e, 'Could not save that. Try again.'), pick.poster_url);
    } finally {
      setActing(false);
    }
  }

  const activeDismissed = picks[active] ? dismissed[picks[active].id] : undefined;

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <StatusBar style="light" />

      {/*
        Title centred, close on the right. Onboarding's header does the same job the other
        way round, and it centres the title by BALANCING the control with an empty box of
        the same width on the opposite side — so the title sits on the screen's centre
        line rather than on the centre of whatever space is left over. Same trick here,
        mirrored.

        replace rather than back: the quiz replaced itself with this screen, so there is
        no picks-shaped hole to pop back into, and a stale quiz should not be reachable by
        the browser's back button afterwards.
      */}
      <View style={[styles.header, desktop && { width: column, alignSelf: 'center', paddingHorizontal: 0 }]}>
        {/*
          REFRESHES THE PICKS — three others under the same answers, Flow 1 6a-6c. It is
          NOT "start over"; that sends the user back to the questions and is a different
          action this screen does not currently have.

          Its 34pt box mirrors the close button's, negative margin included, which is what
          keeps "Picks" on the screen's centre line now that the empty balancing box it
          used to sit opposite is gone.

          NOT WIRED. refreshPicks() in lib/quiz.ts already does exactly this and the first
          two refreshes cost nothing, because one AI call returns nine picks and only
          three are shown — but it goes through the Edge Function, which is not deployed.
        */}
        <Pressable
          onPress={shuffle}
          disabled={!sessionId || shuffling}
          accessibilityRole="button"
          accessibilityLabel="Show three other movies"
          hitSlop={16}
          style={({ pressed }) => [
            styles.refresh,
            pressed && styles.closePressed,
            (!sessionId || shuffling) && styles.refreshOff,
          ]}
        >
          <ShuffleIcon size={27} color="#fff" />
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>
          Picks
        </Text>
        <Pressable
          // Pops rather than replaces, so leaving reverses the way the quiz came in. The
          // stack here is [Tonight, picks] — /quiz and /loading each replaced themselves
          // on the way through — so one pop lands on the Tonight tab.
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={16}
          style={({ pressed }) => [styles.close, pressed && styles.closePressed]}
        >
          <CloseIcon size={27} color="#fff" />
        </Pressable>
      </View>

      {/*
        Header pinned, body scrolling — the shape FormStep and the quiz already use. The
        close button is the only way off this screen, so it must not be something you have
        to scroll back up to find.
      */}
      {status !== 'ready' ? (
        /*
          Replaces the BODY only. The header stays mounted either way, so the close button
          — the only way off this screen — is never missing while a set is being built or
          after it has failed.
        */
        <View style={styles.state}>
          <Text style={styles.stateText}>
            {status === 'loading'
              ? 'Finding three movies\u2026'
              : status === 'empty'
                ? "Nothing came back for those answers. That should not happen \u2014 try again."
                : (error ?? 'Could not build your picks.')}
          </Text>
          {status !== 'loading' ? (
            <Pressable
              onPress={() => router.replace('/quiz')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.stateBtn, pressed && styles.closePressed]}
            >
              <Text style={styles.stateBtnLabel}>Start again</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
      >
        {/* The band is the full width of the screen so a drag anywhere across it counts,
            not only one that starts on a poster.

            overflow hidden is load-bearing, not tidiness: the strip is wider than the
            screen, and without a clip it makes the whole PAGE horizontally scrollable.
            The browser then scrolls the document out from under the carousel — which is
            the old ScrollView's bug arriving by a different door. */}
        <View ref={band} style={[styles.band, { height: cardWidth * POSTER_RATIO }]}>
        {(() => {
          const cards = desktop ? (
            <View style={[styles.strip, styles.stripStill, { gap }]}>
              {picks.map((pick, i) => (
                <Card
                  key={pick.id}
                  pick={pick}
                  index={i}
                  position={position}
                  stride={stride}
                  width={cardWidth}
                  reduceMotion={reduceMotion}
                  dismissedAs={dismissed[pick.id]}
                />
              ))}
            </View>
          ) : (
            <Animated.View style={[styles.strip, { paddingHorizontal: sidePad, gap }, strip]}>
              {picks.map((pick, i) => (
                <Card
                  key={pick.id}
                  pick={pick}
                  index={i}
                  position={position}
                  stride={stride}
                  width={cardWidth}
                  reduceMotion={reduceMotion}
                  dismissedAs={dismissed[pick.id]}
                />
              ))}
            </Animated.View>
          );
          // No GestureDetector at all on desktop: there is nothing to swipe with.
          return desktop ? cards : <GestureDetector gesture={pan}>{cards}</GestureDetector>;
        })()}

        {desktop ? (
          <>
            <Arrow
              side="left"
              disabled={active === 0}
              onPress={() => step(-1)}
            />
            <Arrow
              side="right"
              disabled={active >= count - 1}
              onPress={() => step(1)}
            />
          </>
        ) : null}
      </View>

      <View style={styles.dots}>
        {picks.map((p, i) => (
          <View key={p.id} style={[styles.dot, i === active && styles.dotOn]} />
        ))}
      </View>

      {/*
        The centred card's identity, in the reference's order: where you can watch it,
        what it is, then the facts about it. Left aligned to the same 20pt gutter as the
        header, so the whole screen hangs off one edge.

        It changes on the same signal as the dots — the halfway crossing, not the landing —
        so the block and the lit dot always agree about which movie you are looking at.

        The service reads as a LOGO where the catalog has one, as in the reference, and
        falls back to its name as text where it does not. No emoji, no invented mark.
      */}
      {picks[active] ? (
        <View style={[styles.details, desktop && { width: column, alignSelf: 'center', paddingHorizontal: 0 }]}>
          {picks[active].service ? (
            picks[active].service.logoUrl ? (
              <Image
                source={{ uri: picks[active].service.logoUrl }}
                style={styles.serviceLogo}
                contentFit="contain"
                contentPosition="left"
                transition={160}
                accessibilityLabel={`On ${picks[active].service.name}`}
              />
            ) : (
              <Text style={styles.serviceName}>{picks[active].service.name}</Text>
            )
          ) : null}

          {/* Two lines at most. Titles run from "Sully" to the length of a sentence, and a
              third line would move everything under it by a different amount per movie. */}
          <Text style={styles.movie} numberOfLines={2}>
            {picks[active].title}
          </Text>

          <Text style={styles.meta}>
            {[picks[active].release_year, runtimeLabel(picks[active].runtime)]
              .filter(Boolean)
              .join('   ')}
          </Text>

          {/*
            THE ROW STAYS, THE BUTTON GOES. Adam's call, 2026-09-07, after seeing the first
            attempt replace all three controls with a single line: that read as the tap
            having done nothing.

            So a dismissed card keeps both actions where they were — the one you chose
            inverts to a solid disc, the other dims out — and only "Watch tonight"
            disappears, because it is the one control that would be an outright lie. The
            two icons carry the state, in the same place your finger just was.
          */}
          {!activeDismissed ? (
            <Pressable
              onPress={watchTonight}
              disabled={committing}
              accessibilityRole="button"
              accessibilityLabel="Watch tonight"
              style={({ pressed }) => [styles.watch, pressed && styles.watchPressed]}
            >
              {/*
                The mark sits where the reference puts its play triangle — and this one
                already contains a play triangle, so it reads as both at once. Drawn, not
                shipped, so it takes the button's white directly.

                26 rather than something nearer the 16pt label because the artwork fills
                only about 60% of its own viewBox; 26 puts the visible crescent at roughly
                16pt, level with the label rather than dwarfed by it.
              */}
              <CouchMark size={32} color={brand.onPrimary} />
              <Text style={styles.watchLabel}>Watch tonight</Text>
            </Pressable>
          ) : null}

          {/*
            The reference's My List / Rate / Share row: icon over label, evenly pitched and
            anchored to the same left gutter as everything above it.

            Both are quiet on purpose. They are the two ways of saying "not this one", and
            neither should read as loudly as the red button they sit under.

            Neither pulls a replacement in behind it. The card greys out and stays, and
            three more arrive only once all three have gone — see `dismissed`.
          */}
          <View style={[styles.actions, activeDismissed ? styles.actionsAlone : null]}>
            <Pressable
              onPress={() => dismiss('watched')}
              disabled={acting || activeDismissed !== undefined}
              accessibilityRole="button"
              aria-selected={activeDismissed === 'watched'}
              accessibilityLabel="Seen it"
              style={({ pressed }) => [
                styles.action,
                { width: actionPitch },
                pressed && styles.actionPressed,
                // Dimmed only when the OTHER answer was the one given. The chosen one
                // stays at full strength — it is the state of the card now, not a
                // disabled control.
                activeDismissed && activeDismissed !== 'watched' && styles.actionOff,
              ]}
            >
              {/* The same glyph the library sheet gives "Mark as watched" — it is the
                  same act, so it should not be a different symbol. */}
              <CheckCircleIcon size={26} color="#fff" filled={activeDismissed === 'watched'} />
              <Text style={styles.actionLabel}>Seen it</Text>
            </Pressable>

            <Pressable
              onPress={() => dismiss('disliked')}
              disabled={acting || activeDismissed !== undefined}
              accessibilityRole="button"
              aria-selected={activeDismissed === 'disliked'}
              accessibilityLabel="Not for me"
              style={({ pressed }) => [
                styles.action,
                { width: actionPitch },
                pressed && styles.actionPressed,
                activeDismissed && activeDismissed !== 'disliked' && styles.actionOff,
              ]}
            >
              <BanCircleIcon size={26} color="#fff" filled={activeDismissed === 'disliked'} />
              <Text style={styles.actionLabel}>Not for me</Text>
            </Pressable>

            {/*
              The two verdicts. They record what the user thought of the SUGGESTION and
              change nothing about what comes next — see ratePick(). They sit in this row
              rather than by the why line at Adam's instruction.
            */}
            <Pressable
              onPress={() => void rate('good')}
              accessibilityRole="button"
              aria-selected={ratings[picks[active].id] === 'good'}
              accessibilityLabel="Good pick"
              style={({ pressed }) => [
                styles.action,
                { width: actionPitch },
                pressed && styles.actionPressed,
              ]}
            >
              <ThumbsUpIcon size={26} color="#fff" filled={ratings[picks[active].id] === 'good'} />
              <Text style={styles.actionLabel}>Good pick</Text>
            </Pressable>

            <Pressable
              onPress={() => void rate('bad')}
              accessibilityRole="button"
              aria-selected={ratings[picks[active].id] === 'bad'}
              accessibilityLabel="Bad pick"
              style={({ pressed }) => [
                styles.action,
                { width: actionPitch },
                pressed && styles.actionPressed,
              ]}
            >
              <ThumbsDownIcon size={26} color="#fff" filled={ratings[picks[active].id] === 'bad'} />
              <Text style={styles.actionLabel}>Bad pick</Text>
            </Pressable>
          </View>

          {/*
            Ended on a whole sentence. The catalog's overview is capped at 400 characters
            and cut mid-word, and /watching has trimmed it since it was built — this screen
            showing the same field raggedly was the half that got missed.
          */}
          <Text style={styles.plot}>{wholeSentences(picks[active].overview ?? '')}</Text>

          {/*
            The AI's reason. On a surface of its own, because it is the only thing on the
            screen the APP is saying — everything above it is the catalog's own words
            about the movie, and this is about the person reading it. Flat grey text under
            flat grey text would read as more plot.
          */}
          <View style={styles.why}>
            <Text style={styles.whyHeading}>Why this one</Text>
            <Text style={styles.whyBody}>{picks[active].why}</Text>
          </View>

          {/*
            START OVER — back to the questions, which is the thing shuffle is NOT. Shuffle
            re-deals under the same answers; this is for when the answers themselves were
            wrong, and until now there was no way to say so short of closing the screen.

            Down here rather than in the header for two reasons. The header's three slots
            are measured — the shuffle and close boxes are 34pt with mirrored -5 margins,
            which is the only thing holding "Picks" on the screen's centre line — so a
            fourth control would knock the title off centre. And this is the rarer, more
            deliberate act of the two: shuffle is the one you reach for repeatedly, so it
            keeps the prominent spot.

            The quiet text link is the welcome screen's own pattern ("Log in"), not a new
            one. `replace` matches every other route back to the questions on this screen.
          */}
          <Pressable
            onPress={() => router.replace('/quiz')}
            accessibilityRole="button"
            accessibilityLabel="Start over with new answers"
            hitSlop={12}
            style={({ pressed }) => [styles.startOver, pressed && styles.closePressed]}
          >
            <Text style={styles.startOverLabel}>Start over</Text>
          </Pressable>
          </View>
        ) : null}
      </ScrollView>
      )}

      {/*
        Outside the ScrollView so it stays put while the body moves under it. No tab bar on
        this screen, so it sits closer to the bottom than the app shell's does.
      */}
      <Toast toast={toast} bottom={insets.bottom + 24} />

      <AccountPrompt
        reason={prompt}
        movie={
          picks[active]
            ? {
                id: picks[active].id,
                serviceId: picks[active].serviceId,
                serviceName: picks[active].service?.name ?? null,
              }
            : null
        }
        onClose={() => setPrompt(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: ground, overflow: 'hidden' },

  // The band runs edge to edge, so the header carries its own gutter rather than the
  // screen having one.
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 18,
  },
  // 34pt box around a 27pt icon. Pushed out by the 5pt of air the cross leaves inside its
  // own viewBox, so the stroke lands on the 20pt gutter rather than the box edge — the
  // mirror of the -5 onboarding uses on the left.
  close: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', marginRight: -5 },
  closePressed: { opacity: 0.6 },
  // The same box as the close button, mirrored. The margin is part of what each control
  // occupies in the row, so both sides have to carry it or the title lands 5pt off centre.
  refreshOff: { opacity: 0.35 },
  state: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40, gap: 20 },
  stateText: { color: '#9A9AA5', fontSize: 15, lineHeight: 22, textAlign: 'center' },
  stateBtn: { height: 52, paddingHorizontal: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: brand.primary },
  stateBtnLabel: { color: brand.onPrimary, fontSize: 16, fontWeight: '600' },
  refresh: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', marginLeft: -5 },
  // "Create account"'s type exactly, which is what every header in the app is set in.
  title: { color: '#fff', fontSize: 17, fontWeight: '600' },

  band: { overflow: 'hidden', justifyContent: 'center' },
  arrow: {
    position: 'absolute',
    top: '50%',
    marginTop: -24,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(18,18,18,0.72)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  arrowLeft: { left: 40 },
  arrowRight: { right: 40 },
  arrowFlip: { transform: [{ rotate: '180deg' }] },
  arrowOff: { opacity: 0.25 },
  strip: { flexDirection: 'row', alignItems: 'center' },
  // Desktop: one centred row that never moves. See the note on DESK_GAP.
  stripStill: { justifyContent: 'center', flexGrow: 1 },
  card: { borderRadius: 18, overflow: 'hidden', backgroundColor: '#1A1A1A' },

  // The title block sits where a poster's does: bottom-left, generous margin, nothing
  // above it competing. adjustsFontSizeToFit on the title keeps a long one inside the
  // card rather than letting it set the card's height.
  fallback: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end', padding: 22 },
  fallbackRule: { width: 34, height: 3, borderRadius: 2, backgroundColor: brand.primary, marginBottom: 14 },
  fallbackYear: { color: '#7A7A85', fontSize: 13, letterSpacing: 0.4, marginBottom: 6 },
  fallbackTitle: { color: '#F2F2F4', fontSize: 30, lineHeight: 32, fontWeight: '700', letterSpacing: -0.5 },

  // The same 20pt gutter the header uses, so the block, the title and the close button
  // all hang off one line down the left of the screen.
  details: { paddingHorizontal: 20, marginTop: 22 },

  // Fixed height, free width: the wordmarks run from roughly 1.2:1 to 3.7:1, so matching
  // their heights is the only thing that makes them look like one size. alignSelf is what
  // stops a contain-fitted image stretching the full width of the block.
  //
  // 30, not the 15 this started at, because the catalog's logos are not bare wordmarks —
  // Netflix's is a 309x160 asset at 1.93:1 against a true wordmark's ~3.7:1, so roughly
  // half its height is padding. Fitting the BOX to the reference left the glyphs at half
  // the size. The width is only a ceiling: enough for the widest mark at this height.
  serviceLogo: { height: 30, width: 130, alignSelf: 'flex-start' },
  serviceName: {
    color: '#fff',
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: 0.6,
  },

  // The largest type on the screen, because the movie is what the screen is for. Sized
  // between the quiz question (27) and the header (17): it has to beat the header without
  // competing with the poster it sits under.
  movie: {
    color: '#fff',
    fontSize: 26,
    lineHeight: 31,
    fontWeight: '700',
    letterSpacing: -0.4,
    marginTop: 8,
  },
  // Quiet by design. These are facts you check, not things you read.
  meta: { color: '#9A9A9A', fontSize: 14.5, fontWeight: '500', marginTop: 7 },

  // The quiz's Next button, not the Tonight screen's pill. This screen is the end of the
  // quiz and carries its chrome, and the reference's own button is a rounded rectangle
  // rather than a capsule.
  watch: {
    height: 52,
    borderRadius: 14,
    backgroundColor: brand.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 18,
  },
  watchPressed: { opacity: 0.75 },
  watchLabel: { color: brand.onPrimary, fontSize: 16, fontWeight: '700' },

  // Left anchored rather than spread across the width, matching the reference — its three
  // items sit on an even pitch from the gutter, not distributed edge to edge.
  actions: { flexDirection: 'row', marginTop: 22 },
  // A fixed column width is what puts the labels on an even pitch and centres each one
  // under its own icon, however different the two labels' lengths are.
  // Without the red button above it the row would sit 22pt under the meta line, which is
  // tighter than anything else on the screen. This puts it roughly where the button's own
  // top edge was, so the block does not collapse upward when a card is dismissed.
  actionsAlone: { marginTop: 30 },
  // Width is set per render — see actionPitch. Four controls no longer fit a fixed 92.
  action: { alignItems: 'center', gap: 7, paddingVertical: 4 },
  // The answer NOT given. Dim enough to read as unavailable, not so dim it disappears.
  actionOff: { opacity: 0.3 },
  actionPressed: { opacity: 0.6 },
  actionLabel: { color: '#fff', fontSize: 12.5, fontWeight: '600' },

  // Set to be read, unlike the meta line: longer measure, more line height, lighter than
  // the title so it does not compete with it.
  plot: { color: '#B4B4B4', fontSize: 14.5, lineHeight: 21, marginTop: 22 },

  // The first raised surface below the poster, and the only one. #1A1A1A is the card's
  // own ground, so it lifts off #121212 without introducing a new colour.
  why: { backgroundColor: '#1A1A1A', borderRadius: 14, padding: 16, marginTop: 22 },
  whyHeading: { color: '#fff', fontSize: 13, fontWeight: '700', letterSpacing: 0.2 },
  // A shade brighter than the plot: this is the part actually worth reading.
  whyBody: { color: '#C8C8C8', fontSize: 14.5, lineHeight: 21, marginTop: 8 },

  // The welcome screen's quiet text link, centred and set apart. Grey rather than white:
  // it is a way out, not the thing to do next.
  startOver: { alignSelf: 'center', paddingVertical: 14, paddingHorizontal: 20, marginTop: 10 },
  startOverLabel: { color: '#9A9AA5', fontSize: 15, fontWeight: '700' },

  // Not opaque: seeing WHICH movie you turned down is half the reason the card stays.
  scrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(18,18,18,0.78)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  scrimLabel: { color: DISMISSED_INK, fontSize: 14, fontWeight: '600' },

  dots: { flexDirection: 'row', justifyContent: 'center', gap: 7, marginTop: 20 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#3A3A3A' },
  dotOn: { backgroundColor: brand.primary, width: 18 },
});
