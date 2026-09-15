import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { showLoadingAd } from '@/lib/ads';
import { useAuth } from '@/lib/auth';
import { humanError } from '@/lib/errors';
import { setPendingSet, takePendingAnswers } from '@/lib/pending-quiz';
import { startQuiz } from '@/lib/quiz';
import { brand, ground } from '@/theme/colors';
import { CouchMark } from '@/ui/CouchMark';

/**
 * The wait between the last question and the three picks — around ten seconds, and the
 * moment of highest anticipation in the app.
 *
 * It is its own route because Adam's spec turns it into the app's first revenue feature:
 * an ad runs while the picks are built. That is why the AI call moved here from the picks
 * screen — the screen that owns the ad has to own the wait, or the ad has nothing to run
 * alongside.
 *
 * THE AD IS NOT DRAWN BY THIS SCREEN. Adam chose a real AdMob interstitial (2026-09-07)
 * over an ad we lay out ourselves, so Google's SDK presents it in its own window on top of
 * everything here, with its own close button. See `src/lib/ads.ts`.
 *
 * That has a consequence worth stating plainly, because it changes his written spec: there
 * is no "Continue to picks" button any more. It cannot exist — nothing can be drawn over
 * an SDK-presented ad — so DISMISSING THE AD IS THE CONTINUE, which is what his spec
 * actually wanted ("skip the ad as soon as the picks are ready"). When both the ad and the
 * picks are done, this screen leaves on its own.
 *
 * So what is drawn here is what shows BEFORE the ad appears, BEHIND it, and after it is
 * dismissed if the picks are still coming — plus every time no ad arrives at all, which is
 * an ordinary daily occurrence rather than an error. It therefore has to stand on its own
 * as a loading screen, which is what Adam asked for in the first place: the old one was
 * "a bare line of text for ~10 seconds at the moment of highest anticipation".
 */
export default function LoadingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const { width } = useWindowDimensions();
  const reduceMotion = useReducedMotion();

  const [error, setError] = useState<string | null>(null);
  /** Both have to finish. Neither waits for the other; they run side by side. */
  const [picksReady, setPicksReady] = useState(false);
  const [adDone, setAdDone] = useState(false);
  const held = useRef<Awaited<ReturnType<typeof startQuiz>> | null>(null);

  // The AI call. One per quiz, and the reason this screen has a duration at all.
  useEffect(() => {
    if (!userId) return;
    const answers = takePendingAnswers();
    if (!answers) {
      router.replace('/quiz');
      return;
    }

    let live = true;
    (async () => {
      try {
        const set = await startQuiz(answers);
        if (!live) return;
        held.current = set;
        setPicksReady(true);
      } catch (e) {
        if (!live) return;
        setError(humanError(e, 'Could not build your picks.'));
      }
    })();

    return () => {
      live = false;
    };
  }, [userId, router]);

  /**
   * The ad, started at the same moment as the quiz rather than after it. Waiting for the
   * picks first would put the ad AFTER the wait it is supposed to fill, which is both
   * worse for the user and worthless as inventory.
   *
   * It resolves either way — shown, or skipped because nothing filled — and the screen
   * treats the two identically.
   */
  useEffect(() => {
    let live = true;
    showLoadingAd().then(() => {
      if (live) setAdDone(true);
    });
    return () => {
      live = false;
    };
  }, []);

  /**
   * Leave when both are done. No button: with an SDK-presented ad the close control is
   * Google's, so asking for a second tap afterwards would be the app charging a toll on
   * the way out of its own loading screen.
   */
  useEffect(() => {
    if (!picksReady || !adDone || error || !held.current) return;
    setPendingSet(held.current);
    router.replace('/picks');
  }, [picksReady, adDone, error, router]);

  /**
   * A travelling segment, not a filling bar. A bar that fills promises how long is left,
   * and nothing here knows that — the call runs 9 to 13 seconds and an ad may sit on top
   * of it for some of them.
   */
  const slide = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion || error) return;
    slide.value = 0;
    slide.value = withRepeat(
      withTiming(1, { duration: 1600, easing: Easing.inOut(Easing.quad) }),
      -1,
      false,
    );
  }, [slide, reduceMotion, error]);

  const TRACK = 132;
  const SEG = 46;
  const heartbeat = useAnimatedStyle(() => ({
    transform: [{ translateX: -SEG + slide.value * (TRACK + SEG) }],
  }));

  if (error) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + 24 }]}>
        <StatusBar style="light" />
        <View style={styles.centre}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable
            onPress={() => router.replace('/quiz')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          >
            <Text style={styles.actionLabel}>Start again</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <View style={styles.centre}>
        {/*
          The mark, not a spinner. It is the one piece of the app that is purely the app —
          no catalog, no advertiser — which is the right thing to be looking at in the
          seconds before the app tells you what to watch. It also already contains a play
          triangle, so it reads as "something is about to start" rather than as a logo
          parked on a screen.
        */}
        <CouchMark size={70} color="#FFFFFF" />

        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          style={[styles.status, { maxWidth: Math.min(width - 80, 320) }]}
        >
          Finding three movies
        </Text>

        <View style={[styles.track, { width: TRACK }]}>
          {!reduceMotion ? (
            <Animated.View style={[styles.spark, { width: SEG }, heartbeat]} />
          ) : (
            <View style={[styles.spark, styles.sparkStatic]} />
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ground },
  centre: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 40,
    gap: 22,
  },

  // 19, quieter than a quiz question and louder than a caption: the app is talking, but
  // this is not the thing anyone came for.
  status: { color: '#fff', fontSize: 19, fontWeight: '600', textAlign: 'center' },

  track: { height: 2, borderRadius: 1, backgroundColor: '#232329', overflow: 'hidden' },
  spark: { height: 2, borderRadius: 1, backgroundColor: brand.primary },
  sparkStatic: { width: '40%', opacity: 0.6 },

  errorText: { color: '#9A9AA5', fontSize: 15, lineHeight: 22, textAlign: 'center' },
  action: {
    height: 52,
    paddingHorizontal: 28,
    borderRadius: 14,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: { color: brand.onPrimary, fontSize: 16, fontWeight: '600' },
  pressed: { opacity: 0.85 },
});
