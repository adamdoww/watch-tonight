import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/lib/auth';
import { useDesktop } from '@/lib/desktop';
import { countTonight } from '@/lib/onboarding';
import { brand } from '@/theme/colors';
import { CouchMark } from '@/ui/CouchMark';

/**
 * Desktop: the whole composition is held to this frame, centred. Spread across a monitor,
 * the watermarks drifted to opposite corners of the window, the lockup was a small island
 * between them and Continue ran the full width of the screen.
 */
const DESKTOP_FRAME = { width: 1160, height: 760 };

/**
 * The payoff. Onboarding asked for five things; this is the one screen that answers with
 * what they got for it, as a number they can check rather than a promise.
 *
 * Brand ground with the mark oversized behind it, so arriving here feels like a different
 * kind of screen from the questions — those are all black and ask something, this one is
 * red and tells them something. Over that, the shape of a completion screen: hero mark,
 * a headline that lands, the detail beneath it, and one full-width way onward.
 */
export default function Ready() {
  const router = useRouter();
  const desktop = useDesktop();
  const { width, height } = useWindowDimensions();
  // Clamped to the window, and the watermarks sized off the frame, so they clear the
  // Continue button at 1024 as well as at 1920.
  const frameWidth = Math.min(DESKTOP_FRAME.width, width - 48);
  const frameHeight = Math.min(DESKTOP_FRAME.height, height - 32);
  const watermark = Math.min(360, frameWidth * 0.28);
  const insets = useSafeAreaInsets();
  const { refresh } = useAuth();
  const reduceMotion = useReducedMotion();

  const [count, setCount] = useState<number | null>(null);
  const [shown, setShown] = useState(0);

  useEffect(() => {
    countTonight().then(setCount).catch(() => setCount(null));
    // Onboarding is finished the moment this screen is reached; re-deriving here rather
    // than on the previous screen keeps the navigation and the stage change independent.
    void refresh();
  }, [refresh]);

  // The number counts up once it arrives. Driven in JS rather than on the UI thread
  // because the digits need toLocaleString, which is not available inside a worklet.
  const raf = useRef<number | null>(null);
  useEffect(() => {
    if (count === null) return;
    if (reduceMotion) {
      setShown(count);
      return;
    }
    const start = performance.now();
    const DURATION = 1100;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / DURATION);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(Math.round(count * eased));
      if (t < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
    };
  }, [count, reduceMotion]);

  // One orchestrated entrance, staggered: mark, number, line, then the way out. Each
  // element gets its own progress value, driven once on mount, and its style reads that
  // value on the UI thread — timings belong on the assignment, not inside the style.
  const markP = useSharedValue(reduceMotion ? 1 : 0);
  const countP = useSharedValue(reduceMotion ? 1 : 0);
  const questionP = useSharedValue(reduceMotion ? 1 : 0);
  const buttonP = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    if (reduceMotion) return;
    const rise = (v: typeof markP, delay: number) => {
      v.value = withDelay(delay, withTiming(1, { duration: 460 }));
    };
    rise(markP, 0);
    rise(countP, 220);
    rise(questionP, 520);
    rise(buttonP, 760);
  }, [markP, countP, questionP, buttonP, reduceMotion]);

  const markStyle = useAnimatedStyle(() => ({
    opacity: markP.value,
    transform: [{ scale: 0.88 + markP.value * 0.12 }],
  }));
  const countStyle = useAnimatedStyle(() => ({
    opacity: countP.value,
    transform: [{ translateY: (1 - countP.value) * 14 }],
  }));
  const questionStyle = useAnimatedStyle(() => ({
    opacity: questionP.value,
    transform: [{ translateY: (1 - questionP.value) * 14 }],
  }));
  const buttonStyle = useAnimatedStyle(() => ({
    opacity: buttonP.value,
    transform: [{ translateY: (1 - buttonP.value) * 14 }],
  }));

  const onward = (
    <Pressable
      onPress={() => router.replace('/')}
      accessibilityRole="button"
      accessibilityLabel="Continue"
      style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
    >
      <Text style={styles.pillLabel}>Continue</Text>
    </Pressable>
  );

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      {/*
        The mark at poster scale, bleeding off the edges — the ground, not decoration.

        ⚠ THE MARKS ARE WHOLE NOW, and the bleed is gone. This screen was built around the
        old square crescent, which could be cropped into a corner at poster scale and still
        read as a shape. The couch cannot: it is 1.72:1 AND it is drawn as two separate
        pieces — the back panel and the base — so any crop that takes one of them leaves
        the other floating as an unrelated white rectangle. Cropped versions were tried at
        both corner and side bleeds and both read as debris.

        This keeps the intent (large, quiet, behind everything) with the one change the new
        shape forces. It wants Adam's eye — the treatment was designed for a different mark.
      */}
      <View style={styles.watermark} pointerEvents="none">
        {desktop ? (
          <View
            style={[
              styles.wmItem,
              {
                width: frameWidth,
                height: frameHeight,
                left: (width - frameWidth) / 2,
                top: (height - frameHeight) / 2,
              },
            ]}
          >
            <View style={[styles.wmItem, { top: 0, left: 0 }]}>
              <CouchMark size={watermark} color="rgba(255,255,255,0.10)" />
            </View>
            <View style={[styles.wmItem, { bottom: 0, right: 0 }]}>
              <CouchMark size={watermark} color="rgba(255,255,255,0.08)" />
            </View>
          </View>
        ) : (
          <>
            <View style={[styles.wmItem, { top: 58, left: 10 }]}>
              <CouchMark size={300} color="rgba(255,255,255,0.10)" />
            </View>
            <View style={[styles.wmItem, { bottom: 96, right: 10 }]}>
              <CouchMark size={300} color="rgba(255,255,255,0.08)" />
            </View>
          </>
        )}
      </View>

      <View style={styles.centre}>
        <Animated.View style={markStyle}>
          <CouchMark size={desktop ? 120 : 84} color="#FFFFFF" />
        </Animated.View>

        {/*
          One lockup, not two lines: the number is the only loud thing on the screen and
          the unit sits tight beneath it, so "12,774 movies to pick from" reads as a
          single statement rather than a stack.
        */}
        <Animated.View style={[styles.countBlock, countStyle]}>
          {count === null ? null : (
            <Text style={[styles.count, desktop && desk.count]}>{shown.toLocaleString()}</Text>
          )}
          <Text style={[styles.unit, desktop && desk.unit]}>
            {count === null ? "You're ready to go" : 'movies to pick from'}
          </Text>
        </Animated.View>

        <Animated.Text style={[styles.question, desktop && desk.question, questionStyle]}>
          What are you watching tonight?
        </Animated.Text>

        {/* On desktop the way onward sits under the words, as Disney+'s welcome does,
            rather than pinned to the foot of a screen it would span. */}
        {desktop ? (
          <Animated.View style={[desk.action, buttonStyle]}>{onward}</Animated.View>
        ) : null}
      </View>

      {desktop ? null : (
        <Animated.View
          style={[styles.footer, { paddingBottom: insets.bottom + 28 }, buttonStyle]}
        >
          {onward}
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: brand.primary },
  watermark: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  wmItem: { position: 'absolute' },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  countBlock: { alignItems: 'center', marginTop: 38 },
  count: {
    color: '#fff',
    fontSize: 80,
    fontWeight: '800',
    letterSpacing: -3,
    lineHeight: 88,
    fontVariant: ['tabular-nums'],
  },
  unit: { color: '#fff', fontSize: 18, fontWeight: '600', marginTop: -2 },
  question: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '500',
    textAlign: 'center',
    opacity: 0.78,
    lineHeight: 24,
    marginTop: 44,
    maxWidth: 280,
  },
  footer: { paddingHorizontal: 24 },
  pill: {
    height: 54,
    borderRadius: 27,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillLabel: { color: brand.primary, fontSize: 16, fontWeight: '700' },
  pressed: { opacity: 0.8 },
});

const desk = StyleSheet.create({
  count: { fontSize: 128, lineHeight: 136, letterSpacing: -5 },
  unit: { fontSize: 24, marginTop: 0 },
  question: { fontSize: 20, lineHeight: 28, maxWidth: 360, marginTop: 40 },
  // The width of the previous screen's Done, so the button does not change size between
  // the last two steps.
  action: { width: 380, marginTop: 48 },
});
