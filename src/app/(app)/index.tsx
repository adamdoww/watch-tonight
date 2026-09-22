import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { useAuth } from '@/lib/auth';
import { DESKTOP_NAV_HEIGHT, useDesktop } from '@/lib/desktop';
import { countTonight, currentServices } from '@/lib/onboarding';
import { posterWall, serviceCounts, type ServiceCount } from '@/lib/tonight';
import { brand, ground } from '@/theme/colors';
import { ProgressiveBlur } from '@/ui/ProgressiveBlur';

/**
 * The home screen. Its whole job is to get the user to start a quiz, so it holds one
 * action and nothing that could send them anywhere else.
 *
 * The screen is in two bands, which is what the first attempt got wrong. Posters own the
 * top and are meant to be read there; everything that has to be legible — the ring, the
 * breakdown, the button — sits below them on clean ground. Laying the lockup over the
 * poster art put numbers on top of faces and left the bottom half empty.
 *
 * The lockup itself is Lifesum's ring, but the per-service numbers run in a row beneath
 * it rather than flanking it. Flanking works for Lifesum's two stats; with five services
 * it splits three-and-two, and the row stays even at any count from one to six.
 */

/**
 * Clearance for the floating tab bar. The bar is ~84pt tall including its own bottom
 * padding; the remaining 76 is air.
 *
 * This and RING_OVERLAP move together and by the same amount: raising one and lowering
 * the other slides the whole block — ring, row and button — up the screen without
 * changing the space it occupies or the size of the poster band.
 */
const TAB_CLEARANCE = 120;

/**
 * Half the screen belongs to the posters — Adam's call. Everything below is sized to fit
 * in the other half, which is what forced the helper line out and the ring down to 150:
 * the old stack needed 544pt of a 426pt half on an iPhone 15. A short screen (the SE)
 * gives the band less rather than letting the two halves collide.
 */
const WALL_FRACTION = 0.5;

/**
 * How far the ring rides up into the fade. Lifesum's ring sits on the gradient rather
 * than below it, and borrowing those 75pt is what stops the lower half being a pile:
 * without it the ring, the row, the button and the tab bar share 426pt that wants 545.
 *
 * By this point the ground is ~95% opaque, so what shows through behind the ring's top
 * is texture, not a poster you could name.
 */
const RING_OVERLAP = 212;

/**
 * One service: its number, and its wordmark under it.
 *
 * The wordmarks are limited by WIDTH, not height — `prime video` and `NETFLIX` are close
 * to 4:1, so five across a phone caps them near 17pt tall however big the height box is.
 * Hence the wrap to two rows: it is the only thing that actually makes them bigger.
 */
const SERVICE_ROW_HEIGHT = 63; // number + 7 + 34 logo
const SERVICE_ROW_GAP = 18;

/** How far the ring's scrim reaches past the ring before it is fully gone. */
const SCRIM_PAD = 46;
const FOOTER_HEIGHT = 54; // the pill, and nothing else
const BREATHING_ROOM = 24; // above and below the lockup, so it is not wedged

/**
 * Three columns of three, matching the poster wall's own grid, so the placeholder occupies
 * exactly the space the art will. Module-level rather than rebuilt per render: it never
 * changes, and the strings are only there to give `map` something to count.
 */
const PLACEHOLDER_COLUMNS = [0, 1, 2].map(() => ['', '', '']);

/**
 * Desktop: this screen's own two bands, laid out for a browser rather than stretched from a
 * phone. The posters run as a cinematic band across the full width — eight across at poster
 * size, not three blown up — and everything that must be legible sits centred beneath it,
 * with the ring straddling the fade exactly as it does on the phone.
 *
 * Eight columns of two rows, so the wall asks for sixteen posters.
 */
const DESK_COLS = 8;
const DESK_POSTERS = 16;
const DESK_PLACEHOLDER_COLUMNS = Array.from({ length: DESK_COLS }, () => ['', '']);
/** The share of the page below the nav that the band owns before it has faded out. */
const DESK_BAND = 0.56;

export default function Tonight() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const { profile, session } = useAuth();
  const desktop = useDesktop();

  const [count, setCount] = useState<number | null>(null);
  const [shown, setShown] = useState(0);
  const [services, setServices] = useState<ServiceCount[]>([]);
  const [posters, setPosters] = useState<string[]>([]);

  const userId = session?.user.id ?? null;
  const countryCode = profile?.country_code ?? null;

  /**
   * ⚠ THIS RUNS ON EVERY FOCUS, NOT ONLY ON MOUNT, AND THAT IS THE WHOLE POINT.
   *
   * A tab screen stays mounted while the user is on another tab, so the `useEffect` this
   * replaced — keyed on [userId, countryCode] — never re-ran when the SERVICES changed,
   * because neither of those moves. Adam hit it on the phone: he added Netflix in Profile,
   * came back here, and the ring still read 7,234 from Prime and HBO alone until the app
   * was restarted.
   *
   * Changing COUNTRY always worked, which is exactly why this went unnoticed for so long —
   * `countryCode` really is a dependency, so that one path re-read correctly.
   *
   * The cleanup runs on BLUR rather than on unmount, so leaving the tab abandons whatever
   * is still in flight instead of writing it into a screen nobody is looking at.
   */
  const wallKey = useRef<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!userId || !countryCode) return;
      let active = true;

      // Re-read every time: either can have changed while the user was away. Storing an
      // unchanged number costs nothing visible — React bails on an identical value, so the
      // count-up does not replay on an ordinary tab switch, only when the total moved.
      countTonight()
        .then((n) => active && setCount(n))
        .catch(() => active && setCount(null));

      serviceCounts()
        .then((rows) => active && setServices(rows))
        .catch(() => active && setServices([]));

      /*
       * The wall is the one thing that must NOT be re-drawn on every return. `posterWall`
       * shuffles, so refetching it unconditionally would re-deal the art every time this
       * tab is touched — a new annoyance in place of the old bug. It is re-dealt only when
       * the set it was built from actually changed, the COUNTRY included: the same services
       * in a new country are a different set of posters.
       *
       * `serviceCounts()` cannot stand in for this call. It inner-joins availability, so a
       * service the user pays for that has nothing eligible returns no row at all, and the
       * wall would then be built from an incomplete list.
       */
      currentServices(userId)
        .then(async (ids) => {
          const take = desktop ? DESK_POSTERS : 9;
          const key = `${countryCode}|${[...ids].sort().join(',')}|${take}`;
          if (key === wallKey.current) return;
          const urls = await posterWall(countryCode, ids, take);
          if (!active) return;
          // Recorded only on success, so a failed read is retried on the next focus rather
          // than being remembered as a wall we already have.
          wallKey.current = key;
          setPosters(urls);
        })
        // The wall is decoration. If it cannot be read the screen still works.
        .catch(() => active && setPosters([]));

      return () => {
        active = false;
      };
    }, [userId, countryCode, desktop]),
  );

  // The number counts up on arrival, as on the ready screen. Driven in JS rather than on
  // the UI thread because the digits need toLocaleString, which a worklet cannot call.
  const raf = useRef<number | null>(null);
  useEffect(() => {
    if (count === null) return;
    if (reduceMotion) {
      setShown(count);
      return;
    }
    const start = performance.now();
    const DURATION = 850;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / DURATION);
      setShown(Math.round(count * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
    };
  }, [count, reduceMotion]);

  // The one ambient thing on the screen: the band drifts and swells a little, slowly
  // enough to read as the screen being alive rather than as an animation.
  const drift = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    drift.value = withRepeat(
      withTiming(1, { duration: 18000, easing: Easing.inOut(Easing.quad) }),
      -1,
      true,
    );
  }, [drift, reduceMotion]);

  const wallStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: drift.value * -18 }, { scale: 1 + drift.value * 0.035 }],
  }));

  const press = useSharedValue(0);
  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - press.value * 0.02 }],
  }));

  const tileWidth = width / 3;
  const columns = [0, 1, 2].map((c) => posters.filter((_, i) => i % 3 === c));
  const ringSize = Math.min(170, width * 0.44);

  /*
   * The poster band takes whatever is left after everything that must be legible, not a
   * flat fraction of the screen. A fraction alone overflowed on a short viewport: the
   * lockup does not shrink, so the footer simply drew on top of the service names.
   */
  /*
   * Three across at most, then wrap — so five services read 3 + 2 and four read 2 + 2
   * rather than a lopsided 3 + 1. Fewer per row is what buys each wordmark its width.
   */
  const perRow = services.length <= 3 ? Math.max(services.length, 1) : Math.ceil(services.length / 2);
  const serviceRows = services.length > 1 ? Math.ceil(services.length / perRow) : 0;
  const servicesHeight =
    serviceRows === 0
      ? 0
      : 14 + serviceRows * SERVICE_ROW_HEIGHT + (serviceRows - 1) * SERVICE_ROW_GAP;

  const needed =
    ringSize +
    servicesHeight +
    FOOTER_HEIGHT +
    BREATHING_ROOM +
    insets.bottom +
    TAB_CLEARANCE -
    RING_OVERLAP;
  const wallHeight = Math.max(0, Math.min(Math.round(height * WALL_FRACTION), height - needed));

  /** Where the poster band stops, as a fraction of the screen, for the gradient to hit. */
  const fadeEnd = wallHeight / height;

  const service = (s: ServiceCount, style: StyleProp<ViewStyle>) => (
    <View
      key={s.serviceId}
      style={style}
      accessible
      // The wordmark carries no text, so the label restores it for a reader.
      accessibilityLabel={`${s.name}: ${s.eligible.toLocaleString()} movies`}
    >
      <Text style={styles.serviceCount}>{s.eligible.toLocaleString()}</Text>
      {s.logoUrl ? (
        <Image
          source={{ uri: s.logoUrl }}
          style={styles.serviceLogo}
          contentFit="contain"
          transition={160}
          accessible={false}
        />
      ) : (
        <Text style={styles.serviceName} numberOfLines={1}>
          {s.name}
        </Text>
      )}
    </View>
  );

  /*
   * ⚠ THE BUTTON CANNOT OFFER A QUIZ THAT CANNOT RETURN ANYTHING.
   *
   * With no COUNTRY there is no profile row, `suggest_candidates` has no ctx to join, and a
   * quiz would run its five questions, spend the wait and land on an empty picks screen.
   * This screen is already in that state: the focus effect bails on a missing country, so
   * the ring has no number, the band has no posters and there is no service row.
   *
   * ⚠ IT IS KEYED ON THE PROFILE, NOT ON `setupComplete`. Since
   * 20260922140000_all_services_fallback.sql, choosing NO services means every service the
   * country carries — so a skipped services screen is a working app and must still say
   * "Start quiz". Only a missing country is a dead end. Using setupComplete here would send
   * someone back to a screen they deliberately skipped, to fix something that is not broken.
   *
   * The wording is the Profile screen's, not a new one: the row that reports the problem is
   * the row that fixes it.
   */
  const needsSetup = !profile;

  const startQuiz = (style: StyleProp<ViewStyle>) => (
    <Animated.View style={pillStyle}>
      <Pressable
        // /quiz sits at the root rather than inside (app), so it covers the tab bar
        // instead of drawing under it.
        onPress={() => router.push(needsSetup ? '/country' : '/quiz')}
        onPressIn={() => {
          press.value = withTiming(1, { duration: 90 });
        }}
        onPressOut={() => {
          press.value = withTiming(0, { duration: 160 });
        }}
        accessibilityRole="button"
        accessibilityLabel={needsSetup ? 'Finish setting up' : 'Start quiz'}
        style={({ pressed }) => [styles.pill, style, pressed && styles.pressed]}
      >
        <Text style={[styles.pillLabel, desktop && desk.pillLabel]}>
          {needsSetup ? 'Finish setting up' : 'Start quiz'}
        </Text>
      </Pressable>
    </Animated.View>
  );

  if (desktop) {
    const pageHeight = height - DESKTOP_NAV_HEIGHT;
    const tile = width / DESK_COLS;
    // Sized off the page height, so a tall monitor is not a small ring in a lot of air.
    const ring = Math.round(Math.min(260, Math.max(200, pageHeight * 0.26)));
    // Everything under the fade: the lower half of the ring, the services row, the button,
    // and air beneath it. On a short window the band gives up height rather than pushing
    // the button to the bottom edge — at 1024x768 it had 18px left.
    const below = ring / 2 + (services.length > 1 ? 30 + SERVICE_ROW_HEIGHT : 0) + 36 + 60 + 48;
    const band = Math.round(Math.min(pageHeight * DESK_BAND, pageHeight - below));
    const ringScale = ring / 220;
    const fade = band / pageHeight;
    const deskColumns = Array.from({ length: DESK_COLS }, (_, c) =>
      posters.filter((_, i) => i % DESK_COLS === c),
    );
    return (
      <View style={styles.root}>
        <StatusBar style="light" />

        <Animated.View style={[styles.wall, wallStyle]} pointerEvents="none">
          {(posters.length > 0 ? deskColumns : DESK_PLACEHOLDER_COLUMNS).map((col, c) => (
            <View key={c} style={[styles.column, c % 2 === 1 && styles.columnDropped]}>
              {col.map((url, i) =>
                posters.length > 0 ? (
                  <Image
                    key={url}
                    source={{ uri: url }}
                    style={{ width: tile, height: tile * 1.5 }}
                    contentFit="cover"
                    transition={420}
                    accessible={false}
                  />
                ) : (
                  <View
                    key={`ph-${c}-${i}`}
                    style={[styles.placeholderTile, { width: tile, height: tile * 1.5 }]}
                  />
                ),
              )}
            </View>
          ))}
        </Animated.View>

        {/* The phone's ramp, tied to where the band ends on this page. */}
        <LinearGradient
          colors={[
            'rgba(18, 18, 18, 0.05)',
            'rgba(18, 18, 18, 0.12)',
            'rgba(18, 18, 18, 0.45)',
            'rgba(18, 18, 18, 0.88)',
            ground,
            ground,
          ]}
          locations={[0, fade * 0.45, fade * 0.7, fade * 0.88, fade, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        {/* The ring's centre sits on the end of the fade, as it straddles it on the phone. */}
        <View style={[desk.content, { paddingTop: Math.max(24, band - ring / 2) }]}>
          <View style={{ width: ring, height: ring }}>
            {/* The same local darkening the phone puts behind the ring, so the number reads
                whatever poster tonight's shuffle put behind it. */}
            <View
              style={[
                styles.scrim,
                { top: -SCRIM_PAD, left: -SCRIM_PAD, right: -SCRIM_PAD, bottom: -SCRIM_PAD },
              ]}
              pointerEvents="none"
            >
              <Svg width="100%" height="100%">
                <Defs>
                  <RadialGradient id="deskRingScrim" cx="50%" cy="50%" rx="50%" ry="50%">
                    <Stop offset="0" stopColor={ground} stopOpacity={0.92} />
                    <Stop offset="0.34" stopColor={ground} stopOpacity={0.86} />
                    <Stop offset="0.66" stopColor={ground} stopOpacity={0.46} />
                    <Stop offset="1" stopColor={ground} stopOpacity={0} />
                  </RadialGradient>
                </Defs>
                <Rect x="0" y="0" width="100%" height="100%" fill="url(#deskRingScrim)" />
              </Svg>
            </View>

            <View
              style={[
                styles.ring,
                { width: ring, height: ring, borderRadius: ring / 2 },
              ]}
            >
              {count === null ? (
                <Text style={[styles.ringLabel, desk.ringLabel]}>Ready when you are</Text>
              ) : (
                <>
                  <Text
                    style={[
                      styles.ringCount,
                      { fontSize: 54 * ringScale, lineHeight: 62 * ringScale, letterSpacing: -1.5 },
                    ]}
                  >
                    {shown.toLocaleString()}
                  </Text>
                  <Text style={[styles.ringLabel, desk.ringLabel]}>movies tonight</Text>
                </>
              )}
            </View>
          </View>

          {services.length > 1 ? (
            <View style={desk.services}>{services.map((s) => service(s, desk.service))}</View>
          ) : null}

          {startQuiz(desk.pill)}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      {/*
        Deliberately not clipped. Cutting the band at a height ends it on a hard line no
        matter where the gradient finishes; the welcome screen has no clip either. The
        art simply runs on underneath and the gradient extinguishes it.
      */}
      {/*
        THE BAND IS NEVER EMPTY, and that is the point of the placeholder branch.

        The count, the services and the posters are three separate round trips, so for the
        first moment after this tab mounts there was nothing here at all: a black slab
        where the art goes, no service row, and "Ready when you are" in the ring. Then all
        of it arrived at once. What made it read as a glitch rather than as loading is that
        `wallHeight` is derived from the service count — so the band RESIZED when the
        services landed and the ring jumped with it.

        Drawing the same grid in flat panels keeps the shape on screen from the first
        frame, so what follows is the art filling in rather than the screen assembling
        itself. The tiles carry no shimmer: this is one beat of a wait, and a moving
        skeleton would draw more attention to it than the thing it is covering.
      */}
      <Animated.View style={[styles.wall, wallStyle]} pointerEvents="none">
        {(posters.length > 0 ? columns : PLACEHOLDER_COLUMNS).map((col, c) => (
          <View key={c} style={[styles.column, c === 1 && styles.columnDropped]}>
            {col.map((url, i) =>
              posters.length > 0 ? (
                <Image
                  key={url}
                  source={{ uri: url }}
                  style={{ width: tileWidth, height: tileWidth * 1.5 }}
                  contentFit="cover"
                  transition={420}
                  accessibilityIgnoresInvertColors
                  accessible={false}
                />
              ) : (
                <View
                  key={`ph-${c}-${i}`}
                  style={[styles.placeholderTile, { width: tileWidth, height: tileWidth * 1.5 }]}
                />
              ),
            )}
          </View>
        ))}
      </Animated.View>

      <ProgressiveBlur intensity={30} />

      {/*
        Tied to where the band actually stops, not to a fixed fraction of the screen.
        The band's height is computed, so a fixed ramp went solid below the clip and left
        a hard line across the posters. Solid by fadeEnd means the cut is never visible.
      */}
      <LinearGradient
        colors={[
          'rgba(18, 18, 18, 0.03)',
          'rgba(18, 18, 18, 0.10)',
          'rgba(18, 18, 18, 0.40)',
          'rgba(18, 18, 18, 0.86)',
          ground,
          ground,
        ]}
        // Pushed late and shallow on purpose. Earlier versions darkened from a third of
        // the way down to keep the ring on near-black, which threw away most of the band
        // the posters were given. Now the art stays bright to nearly three quarters of
        // the fade and the ring sits over real poster rather than over ground.
        locations={[0, fadeEnd * 0.45, fadeEnd * 0.7, fadeEnd * 0.88, fadeEnd, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      {/* Placeholder copy throughout — Adam writes the real wording. Plain and literal. */}
      <View
        style={[
          styles.content,
          {
            // Starts above where the band ends, so the ring straddles the fade.
            paddingTop: Math.max(0, wallHeight - RING_OVERLAP),
            paddingBottom: insets.bottom + TAB_CLEARANCE,
          },
        ]}
      >
        <View style={styles.lockup}>
          <View style={{ width: ringSize, height: ringSize }}>
            {/*
              A local darkening behind the ring only, so the band stays as bright as it
              is everywhere else. The wall reshuffles on every open, so without this the
              number's legibility depends on whether tonight's draw put a dark poster or
              a white one behind it.
            */}
            <View
              style={[
                styles.scrim,
                { top: -SCRIM_PAD, left: -SCRIM_PAD, right: -SCRIM_PAD, bottom: -SCRIM_PAD },
              ]}
              pointerEvents="none"
            >
              <Svg width="100%" height="100%">
                <Defs>
                  <RadialGradient id="ringScrim" cx="50%" cy="50%" rx="50%" ry="50%">
                    <Stop offset="0" stopColor={ground} stopOpacity={0.9} />
                    <Stop offset="0.34" stopColor={ground} stopOpacity={0.84} />
                    {/* ~the ring's own edge: past here it has to be gone quickly, or the
                        scrim reads as a dark disc sitting on the posters. */}
                    <Stop offset="0.66" stopColor={ground} stopOpacity={0.46} />
                    <Stop offset="1" stopColor={ground} stopOpacity={0} />
                  </RadialGradient>
                </Defs>
                <Rect x="0" y="0" width="100%" height="100%" fill="url(#ringScrim)" />
              </Svg>
            </View>

            <View
              style={[
                styles.ring,
                { width: ringSize, height: ringSize, borderRadius: ringSize / 2 },
              ]}
            >
              {count === null ? (
                <Text style={styles.ringLabel}>Ready when you are</Text>
              ) : (
                <>
                  <Text style={styles.ringCount}>{shown.toLocaleString()}</Text>
                  <Text style={styles.ringLabel}>movies tonight</Text>
                </>
              )}
            </View>
          </View>

          {services.length > 1 ? (
            <View style={styles.services}>
              {services.map((s) => service(s, [styles.service, { width: `${100 / perRow}%` }]))}
            </View>
          ) : null}
        </View>

        <View style={styles.footer}>{startQuiz(null)}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Clipped: the wall is taller than the screen by design, and on web an unclipped overflow
  // made the whole document scrollable — down past the app into bare page background.
  root: { flex: 1, backgroundColor: ground, overflow: 'hidden' },
  wall: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    opacity: 0.9,
  },
  column: { flex: 1 },
  columnDropped: { marginTop: -46 },

  content: { flex: 1, paddingHorizontal: 24 },
  lockup: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scrim: { position: 'absolute' },
  ring: {
    borderWidth: 2.5,
    borderColor: 'rgba(255,255,255,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCount: {
    color: '#fff',
    fontSize: 38,
    lineHeight: 44,
    fontWeight: '700',
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  ringLabel: {
    color: '#fff',
    fontSize: 11.5,
    fontWeight: '500',
    opacity: 0.75,
    marginTop: 1,
    textAlign: 'center',
  },

  // An even row rather than flanks: five services split three-and-two either side of the
  // ring, which never balances.
  services: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignSelf: 'stretch',
    marginTop: 14,
    rowGap: 18,
  },
  // Flat, not shimmering: this covers about one beat, and a moving skeleton would draw
  // more attention to the wait than the wait deserves.
  placeholderTile: { backgroundColor: '#1C1C1F' },
  service: { alignItems: 'center' },
  serviceCount: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  // Fixed height, free width: the wordmarks run from 1.2:1 to 3.7:1, so matching their
  // heights is what makes the row read as one line rather than five different sizes.
  serviceLogo: { width: '100%', height: 34, marginTop: 7, opacity: 1 },
  serviceName: { color: '#fff', fontSize: 10, fontWeight: '500', opacity: 0.55, marginTop: 4 },

  footer: {},
  pill: {
    height: 54,
    borderRadius: 27,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillLabel: { color: brand.onPrimary, fontSize: 16, fontWeight: '700' },
  pressed: { opacity: 0.85 },
});

const desk = StyleSheet.create({
  content: { flex: 1, alignItems: 'center' },
  ringLabel: { fontSize: 14, marginTop: 2 },
  // One centred line: a desktop has the width for every service a country offers.
  services: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    maxWidth: 960,
    marginTop: 30,
    columnGap: 36,
    rowGap: 20,
  },
  service: { width: 104, alignItems: 'center' },
  pill: { width: 320, height: 60, borderRadius: 30, marginTop: 36 },
  pillLabel: { fontSize: 17 },
});
