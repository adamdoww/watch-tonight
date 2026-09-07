import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { PendingMovie } from '@/lib/watching';
import { ChevronLeftIcon, CloseIcon } from '@/ui/icons';
import type { PosterRect } from '@/ui/PosterFlight';

/**
 * Flow 5's confirmation, six hours after someone said they were going to watch something.
 *
 * ⚠ THIS IS NOT THE LIBRARY'S SHEET, and the first version's mistake was making it one.
 * Built at that sheet's proportions — a 44pt poster thumbnail beside a 17pt title — it read
 * as a minor housekeeping prompt. Adam, 2026-09-07: *"the screen needs to be far more
 * prominent than this… I want the panel to reach like 66% screen height."*
 *
 * So it is poster-led and takes two thirds of the screen. That is the right weight: it is
 * the app asking about the one decision the user actually made, and it interrupts them on
 * open to do it. A prompt that small looked like a cookie banner.
 *
 * BOTH BUTTONS ARE OUTLINED, and this is not a style preference. In the quiz, an answer
 * row is outlined when unselected and FILLS when selected (quiz.tsx `selected`) — so a
 * solid button on a question screen speaks the app's own language for "already chosen".
 * Adam spotted exactly that: *"the 'watched' button looks like it is already selected."*
 * There is no primary here, and there should not be — the app must not lean on anyone to
 * say they watched something.
 */

export type PromptStep = 'ask' | 'reason';

export type Reason = 'disliked' | 'circumstantial';

export function PendingPrompt({
  movie,
  step,
  onWatched,
  onDidntWatch,
  onReason,
  onBack,
  onDismiss,
}: {
  /** Null closes the sheet. The panel still has to animate out, hence `shown` below. */
  movie: PendingMovie | null;
  step: PromptStep;
  /**
   * Carries where the poster was sitting, so the caller can fly a copy of it into the
   * Library tab. Null if the measurement failed, which just means no animation.
   */
  onWatched: (from: PosterRect | null) => void;
  onDidntWatch: () => void;
  onReason: (reason: Reason) => void;
  /** Back out of the follow-up. The caller has to unwind the not_watched write. */
  onBack: () => void;
  /**
   * The X and the backdrop. What it MEANS differs by step — a deferral on the question, a
   * neutral non-answer on the follow-up — and that belongs to the caller, which owns the
   * writes. This component only reports that they left.
   */
  onDismiss: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();

  // Lags `movie` by one exit animation: the caller clears its state the moment the sheet
  // is dismissed, and the panel still has to draw itself on the way out.
  const [shown, setShown] = useState<PendingMovie | null>(movie);
  // Set the instant "Watched" is tapped, so the panel's own poster disappears and only the
  // flying copy is visible. Without it there are two posters for the length of the exit.
  const [flying, setFlying] = useState(false);
  const poster = useRef<View>(null);

  const open = useSharedValue(0);
  // Any value at least the panel's own height puts it off screen. Replaced on first
  // layout, after which every open travels exactly its own height.
  const panelHeight = useSharedValue(700);

  useEffect(() => {
    if (movie) {
      setShown(movie);
      setFlying(false);
      open.value = reduceMotion
        ? 1
        : withTiming(1, { duration: 300, easing: Easing.out(Easing.cubic) });
      return;
    }
    if (reduceMotion) {
      open.value = 0;
      setShown(null);
      return;
    }
    open.value = withTiming(0, { duration: 200, easing: Easing.in(Easing.cubic) }, (done) => {
      if (done) runOnJS(setShown)(null);
    });
  }, [movie, reduceMotion, open]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: open.value }));
  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - open.value) * panelHeight.value }],
  }));

  /**
   * Two thirds of the screen, Adam's number. A minimum rather than a fixed height, so the
   * follow-up — which stacks its two answers instead of setting them side by side — can be
   * a little taller without either step being padded out to match the other.
   */
  const minHeight = height * 0.66;
  // Sized against the WINDOW rather than the panel, so it keeps the same relationship to
  // the screen on any device. 0.34 fills the panel's free space without crowding the title
  // — measured at 402x874, where it leaves the poster a little over half the panel. Capped
  // so it does not become a billboard on a tablet.
  const posterHeight = Math.min(height * 0.34, 340);

  /** Hands the poster's window position to the caller before the panel starts leaving. */
  function watched() {
    setFlying(true);
    if (!poster.current) {
      onWatched(null);
      return;
    }
    poster.current.measureInWindow((x, y, width, w_height) => {
      onWatched(width > 0 ? { x, y, width, height: w_height } : null);
    });
  }

  return (
    <Modal
      visible={shown !== null}
      transparent
      animationType="none"
      onRequestClose={onDismiss}
      statusBarTranslucent
    >
      <Animated.View style={[StyleSheet.absoluteFill, backdropStyle]}>
        <Pressable style={styles.backdrop} onPress={onDismiss} accessibilityLabel="Close" />
      </Animated.View>

      {shown ? (
        <Animated.View
          onLayout={(e) => {
            panelHeight.value = e.nativeEvent.layout.height;
          }}
          style={[
            styles.sheet,
            { minHeight, paddingBottom: insets.bottom + 28 },
            panelStyle,
          ]}
        >
          {/*
            The quiz's chrome, and deliberately the same: an X on the first question, a back
            chevron from the second on. Someone who taps "Didn't watch" and then wants to
            change their mind had no way back at all before — the only exits were an answer
            or the X, and the X on that panel means "no answer", not "undo".

            Both controls are absolute so the poster stays on the panel's centre line rather
            than being pushed off it by a control sharing its row.
          */}
          {step === 'reason' ? (
            <Pressable
              onPress={onBack}
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={12}
              style={({ pressed }) => [styles.chrome, styles.back, pressed && styles.pressed]}
            >
              <ChevronLeftIcon size={19} color="#fff" />
            </Pressable>
          ) : null}

          <Pressable
            onPress={onDismiss}
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={12}
            style={({ pressed }) => [styles.chrome, styles.close, pressed && styles.pressed]}
          >
            <CloseIcon size={19} color="#fff" />
          </Pressable>

          <View style={styles.stack}>
            <View
              ref={poster}
              style={[
                styles.poster,
                { width: posterHeight / POSTER_RATIO, height: posterHeight },
                flying && styles.hidden,
              ]}
            >
              {shown.posterUrl ? (
                <Image
                  source={{ uri: shown.posterUrl }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  accessible={false}
                />
              ) : null}
            </View>

            <Text style={styles.title} numberOfLines={2}>
              {shown.title}
            </Text>
            {shown.releaseYear ? <Text style={styles.meta}>{shown.releaseYear}</Text> : null}
          </View>

          {/* The stack above names the movie, so neither question repeats the title. */}
          {step === 'ask' ? (
            <>
              <Text style={styles.question}>Did you watch this?</Text>
              {/* A yes/no question gets yes/no answers. "Didn't watch" / "Watched" restated
                  the question in the buttons, which is what made them read as labels for a
                  state rather than as answers. */}
              <View style={styles.row}>
                <Pressable
                  onPress={onDidntWatch}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.answer, styles.answerHalf, pressed && styles.pressed]}
                >
                  <Text style={styles.answerLabel}>No</Text>
                </Pressable>
                <Pressable
                  onPress={watched}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.answer, styles.answerHalf, pressed && styles.pressed]}
                >
                  <Text style={styles.answerLabel}>Yes</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <Text style={styles.question}>How come?</Text>
              {/* Stacked rather than side by side because these are sentences. */}
              <View style={styles.stackedAnswers}>
                <Pressable
                  onPress={() => onReason('disliked')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.answer, pressed && styles.pressed]}
                >
                  <Text style={styles.answerLabel}>I started it and didn&apos;t like it</Text>
                </Pressable>
                <Pressable
                  onPress={() => onReason('circumstantial')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.answer, pressed && styles.pressed]}
                >
                  <Text style={styles.answerLabel}>Something else came up</Text>
                </Pressable>
              </View>
            </>
          )}
        </Animated.View>
      ) : null}
    </Modal>
  );
}

const POSTER_RATIO = 1.4;

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#1A1A1A',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 20,
    paddingTop: 22,
  },
  chrome: {
    position: 'absolute',
    top: 18,
    zIndex: 1,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  back: { left: 18 },
  close: { right: 18 },
  pressed: { opacity: 0.6 },

  // Takes the free space and centres in it, so the question and the answers stay pinned
  // low whatever the length of the title.
  stack: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 8 },
  poster: { borderRadius: 14, overflow: 'hidden', backgroundColor: '#262626' },
  hidden: { opacity: 0 },

  title: {
    color: '#fff',
    fontSize: 26,
    lineHeight: 31,
    fontWeight: '700',
    letterSpacing: -0.4,
    textAlign: 'center',
    marginTop: 24,
  },
  meta: { color: 'rgba(255,255,255,0.5)', fontSize: 15.5, marginTop: 6 },

  question: {
    color: '#fff',
    fontSize: 21,
    fontWeight: '600',
    letterSpacing: -0.2,
    textAlign: 'center',
    marginTop: 28,
    marginBottom: 18,
  },

  row: { flexDirection: 'row', gap: 12 },
  stackedAnswers: { gap: 12 },
  // Outlined, both of them. See the header: a filled button means "selected" everywhere
  // else in this app, and there is no right answer to lead with here.
  answer: {
    height: 56,
    borderRadius: 28,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.24)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  answerHalf: { flex: 1 },
  answerLabel: { color: '#fff', fontSize: 17, fontWeight: '600' },
});
