import { Image } from 'expo-image';
import { useRouter } from 'expo-router';

import { setPendingAnswers } from '@/lib/pending-quiz';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDesktop } from '@/lib/desktop';
import { AVOID_NONE, CONTRADICTS, MAIN_QUIZ, type QuizAnswers } from '@/quiz/questions';
import { brand, ground } from '@/theme/colors';
import { ChevronLeftIcon, CloseIcon, TickIcon } from '@/ui/icons';
import { QuizIcon } from '@/ui/QuizIcon';

/**
 * The quiz. Discord's questionnaire, on this app's ground.
 *
 * From the reference: the question is the biggest thing on screen; rows are OUTLINED
 * when unselected and FILLED when selected, which is the opposite way round from most
 * dark UI and reads better; and the tick is a badge riding the row's top-right corner
 * rather than sitting inside it.
 *
 * Single-select commits on tap and moves on. Multi-select cannot — you are not finished
 * until you say you are — so only that question gets the Next button. A button on all
 * five would be dead weight on four of them.
 *
 * The top-left control does two jobs from one position: close on the first question,
 * back from the second on, so it never moves under the thumb.
 *
 * Layout varies BY QUESTION, which is Duolingo's own pattern — it mixes exercise types
 * rather than forcing one shape onto everything. Eight answers have to be a list; three
 * do not, and the three pace icons are a scale, so side by side as tiles they show what
 * they mean before the labels are read.
 */

/**
 * Questions that render as tiles, and how many across. Anything not listed is rows.
 *
 * The column count is per question because the answers are not interchangeable: three
 * play triangles want to sit in a row so they read as a scale, while two photographs
 * want to be big enough to actually look at.
 */
const TILE_COLUMNS: Record<string, number> = { pace: 3, attention: 2, approach: 2 };

/**
 * Answers whose tile carries a photograph instead of a drawn icon. Adam's images.
 * An answer with no entry falls back to its QuizIcon.
 */
const ART: Record<string, number> = {
  little: require('@/assets/images/attention-little.jpeg'),
  lot: require('@/assets/images/attention-lot.jpeg'),
};

const TILE_GAP = 12;

/**
 * Desktop: the same questionnaire in a centred column, never stretched across a monitor.
 *
 * Long answer lists run in TWO columns there. Nine rows stacked is a phone shape — on a
 * laptop it needs scrolling to see answers that should all be in front of you at once.
 */
const DESK_COLUMN = 720;
const DESK_TWO_COL_FROM = 6;
/** A photograph tile that grows to half a 720 column is a photograph nobody asked for. */
const DESK_TILE_MAX = 300;

export default function Quiz() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const desktop = useDesktop();
  const reduceMotion = useReducedMotion();

  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<QuizAnswers>({});

  // The bar animates in PIXELS off a measured track, not in percent. A percentage width
  // cannot be driven on the UI thread, so it animates on the JS thread and stutters
  // against the question change happening in the same frame.
  const [trackWidth, setTrackWidth] = useState(0);
  const fill = useSharedValue(0);

  const question = MAIN_QUIZ[step];
  const total = MAIN_QUIZ.length;
  const onFirst = step === 0;

  const columns = TILE_COLUMNS[question.id];
  const asTiles = columns !== undefined;
  const column = Math.min(DESK_COLUMN, width - 80);
  const tileWidth = !asTiles
    ? 0
    : desktop
      ? Math.min(DESK_TILE_MAX, (column - TILE_GAP * (columns - 1)) / columns)
      : (width - 40 - TILE_GAP * (columns - 1)) / columns;
  // Two across only where the list is long enough to want it; three answers stay a stack.
  const twoCol = desktop && !asTiles && question.options.length >= DESK_TWO_COL_FROM;
  const rowWidth = twoCol ? (column - TILE_GAP) / 2 : undefined;

  const chosen = answers[question.id];
  const selected = Array.isArray(chosen) ? chosen : chosen ? [chosen] : [];

  useEffect(() => {
    // step, not step + 1: the bar shows questions ANSWERED, so it is empty on the first
    // question and four fifths full on the last. The "x of 5" label above it counts the
    // question you are on, which is a different number on purpose.
    fill.value = withTiming(step / total, { duration: reduceMotion ? 0 : 300 });
  }, [step, total, fill, reduceMotion]);

  const fillStyle = useAnimatedStyle(() => ({ width: trackWidth * fill.value }));

  function back() {
    // POP, don't replace. The quiz was pushed, so it slid in from the right; `replace`
    // pushes ANOTHER screen, which slides the Tonight tab in from the right as well and
    // reads as going forwards to the place you just came from. Popping reverses the
    // animation the entry made, which is what leaving is supposed to look like.
    //
    // The fallback matters: opened directly — a deep link, or a web reload on /quiz —
    // there is nothing on the stack to pop to, and `back()` alone would do nothing.
    if (!onFirst) setStep(step - 1);
    else if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  function advance(final?: QuizAnswers) {
    // Past the last question there are picks, not a sixth question. The answers travel
    // with the user because the picks screen is what actually spends the AI call.
    if (step + 1 >= total) {
      setPendingAnswers(final ?? answers);
      // /loading, not /picks: the loading screen spends the AI call now, because the wait
      // is where the ad lives and the screen showing the ad has to own the wait.
      router.replace('/loading');
    } else setStep(step + 1);
  }

  function choose(optionId: string) {
    if (question.multi) {
      // "I'm up for anything" is the absence of hard no's, so it cannot sit alongside
      // one. Ticking it clears the rest; ticking anything else clears it.
      const next =
        optionId === AVOID_NONE
          ? selected.includes(AVOID_NONE)
            ? []
            : [AVOID_NONE]
          : selected.includes(optionId)
            ? selected.filter((id) => id !== optionId)
            : [...selected.filter((id) => id !== AVOID_NONE), optionId];
      setAnswers((a) => ({ ...a, [question.id]: next }));
      return;
    }
    // Built explicitly rather than read back from state: setAnswers has not applied yet
    // when advance() runs, so on the LAST question the answer just tapped would be
    // missing from the set that gets sent.
    const next = { ...answers, [question.id]: optionId };
    // Going BACK and changing what they want can contradict a hard no already ticked.
    // Dimming only stops new taps, so the stale one is dropped here as well.
    if (question.id === 'want' && Array.isArray(next.avoid)) {
      const blocked = CONTRADICTS[optionId] ?? [];
      next.avoid = next.avoid.filter((a) => !blocked.includes(a));
    }
    setAnswers(next);
    advance(next);
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar style="light" />

      {/* Desktop: the whole header belongs to the content column — the control on its left
          edge, the count on its right, the track spanning it — so nothing is stranded
          against a window edge while the answers sit in the middle. */}
      {desktop ? (
        <View style={desk.header}>
          <View style={{ width: column }}>
            <View style={desk.headerRow}>
              <Pressable
                onPress={back}
                accessibilityRole="button"
                accessibilityLabel={onFirst ? 'Close' : 'Previous question'}
                hitSlop={16}
                style={styles.headerButton}
              >
                {onFirst ? (
                  <CloseIcon size={27} color="#fff" />
                ) : (
                  <ChevronLeftIcon size={27} color="#fff" />
                )}
              </Pressable>

              <Text style={[styles.count, desk.count]}>
                Question {step + 1} of {total}
              </Text>
            </View>

            <View
              style={styles.track}
              onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
              accessibilityRole="progressbar"
              accessibilityValue={{ min: 0, max: total, now: step }}
            >
              <Animated.View style={[styles.fill, fillStyle]} />
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.header}>
          <Pressable
            onPress={back}
            accessibilityRole="button"
            accessibilityLabel={onFirst ? 'Close' : 'Previous question'}
            hitSlop={16}
            style={styles.headerButton}
          >
            {onFirst ? (
              <CloseIcon size={27} color="#fff" />
            ) : (
              <ChevronLeftIcon size={27} color="#fff" />
            )}
          </Pressable>

          <Text style={styles.count}>
            Question {step + 1} of {total}
          </Text>

          <View
            style={styles.track}
            onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: total, now: step }}
          >
            <Animated.View style={[styles.fill, fillStyle]} />
          </View>
        </View>
      )}

      <ScrollView
        contentContainerStyle={[styles.body, desktop && desk.body]}
        showsVerticalScrollIndicator={false}
      >
        <View style={desktop ? { width: column } : undefined}>
          <Text accessibilityRole="header" style={[styles.question, desktop && desk.question]}>
            {question.prompt}
          </Text>

          <View style={[asTiles ? styles.tiles : styles.rows, desktop && asTiles && desk.tiles, twoCol && desk.rows]}>
            {question.options.map((option) => {
              const on = selected.includes(option.id);
              // "I'm up for anything" is the absence of a hard no, so it cannot coexist
              // with one. Rather than silently clearing the others when it is ticked, the
              // others go dim and stop responding — the rule becomes visible instead of
              // being something you discover by watching your selections disappear.
              // A hard no that contradicts what they already asked for is locked the same
              // way, and for the same reason: asking to cry and then ruling out sad leaves
              // nothing coherent to return, so the rule is shown rather than discovered.
              const contradicted =
                question.multi &&
                typeof answers.want === 'string' &&
                (CONTRADICTS[answers.want] ?? []).includes(option.id);
              const lockedOut =
                (question.multi && selected.includes(AVOID_NONE) && option.id !== AVOID_NONE) ||
                contradicted;
              return (
                // The badge overhangs the corner, so it needs a wrapper that is not the
                // thing being clipped by the row's own border radius.
                <View key={option.id} style={asTiles ? { width: tileWidth } : { width: rowWidth }}>
                  <Pressable
                    onPress={() => choose(option.id)}
                    disabled={lockedOut}
                    accessibilityRole={question.multi ? 'checkbox' : 'radio'}
                    aria-checked={on}
                    aria-disabled={lockedOut}
                    accessibilityLabel={option.label}
                    style={({ pressed }) => [
                      asTiles ? styles.tile : styles.row,
                      asTiles && ART[option.id] ? styles.tileArtFrame : null,
                      on ? styles.selected : null,
                      lockedOut && styles.rowLocked,
                      pressed && !lockedOut && styles.rowPressed,
                    ]}
                  >
                    {asTiles && ART[option.id] ? (
                      <Image
                        source={ART[option.id]}
                        style={[styles.tileArt, { width: tileWidth, height: tileWidth }]}
                        contentFit="cover"
                        accessible={false}
                      />
                    ) : (
                      <QuizIcon
                        option={option.id}
                        size={asTiles ? (columns === 2 ? 60 : 40) : 22}
                        color={on ? '#fff' : '#9A9A9A'}
                      />
                    )}
                    <Text
                      style={[
                        asTiles ? styles.tileLabel : styles.rowLabel,
                        on && styles.rowLabelOn,
                      ]}
                    >
                      {option.label}
                    </Text>

                    {question.multi ? (
                      <View style={[styles.check, on && styles.checkOn]}>
                        {on ? <TickIcon size={13} color={brand.onPrimary} /> : null}
                      </View>
                    ) : null}
                  </Pressable>

                  {/*
                    Single-select gets a round badge on the corner, and only once chosen —
                    you never dwell in the unselected state because the tap advances you.

                    Multi-select gets a SQUARE control, inline, VISIBLE BEFORE IT IS TAPPED.
                    All three differences are deliberate: round means one, square means many
                    (the oldest convention in interface design), and an affordance you only
                    see after tapping teaches you the rule too late to use it.
                  */}
                  {!question.multi && on ? (
                    <View style={styles.badge} pointerEvents="none">
                      <TickIcon size={13} color={brand.onPrimary} />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        </View>
      </ScrollView>

      {question.multi ? (
        <View
          style={[
            styles.footer,
            desktop ? desk.footer : { paddingBottom: insets.bottom + 12 },
          ]}
        >
          <Pressable
            onPress={() => advance()}
            disabled={selected.length === 0}
            accessibilityRole="button"
            accessibilityState={{ disabled: selected.length === 0 }}
            style={({ pressed }) => [
              styles.next,
              desktop && desk.next,
              selected.length === 0 && styles.nextOff,
              pressed && selected.length > 0 && styles.rowPressed,
            ]}
          >
            <Text style={[styles.nextLabel, selected.length === 0 && styles.nextLabelOff]}>Next</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: ground },

  header: { paddingHorizontal: 20, paddingVertical: 12, gap: 10 },
  headerButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', marginLeft: -5 },
  count: { color: '#8A8A8A', fontSize: 13.5, fontWeight: '500', marginTop: 12 },
  track: { height: 8, borderRadius: 4, backgroundColor: '#2A2A2A', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: brand.primary },

  body: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 28 },
  question: {
    color: '#fff',
    fontSize: 27,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.4,
    marginBottom: 22,
  },

  rows: { gap: 12 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 58,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#333333',
    backgroundColor: 'transparent',
  },
  // Selected fills rather than outlines — the reference's way round, and on a dark
  // ground a filled row reads as chosen far faster than a coloured border does.
  selected: { backgroundColor: '#2B2B2B', borderColor: '#2B2B2B' },

  // Three across, so the waves sit in a row and read as one rising scale.
  tiles: { flexDirection: 'row', gap: TILE_GAP },
  tile: {
    flex: 1,
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 8,
    paddingTop: 20,
    paddingBottom: 16,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#333333',
    backgroundColor: 'transparent',
    minHeight: 132,
  },
  // Art runs to the tile's edges, so the tile loses its own padding and the label takes
  // it back. overflow hidden is what clips the image to the corner radius.
  tileArtFrame: { paddingTop: 0, paddingHorizontal: 0, paddingBottom: 0, gap: 0, overflow: 'hidden' },
  tileArt: { backgroundColor: '#181818' },
  tileLabel: {
    color: '#D8D8D8',
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    textAlign: 'center',
    paddingHorizontal: 10,
    paddingVertical: 13,
  },
  rowPressed: { opacity: 0.75 },
  rowLocked: { opacity: 0.3, borderColor: '#262626' },
  rowLabel: { flex: 1, color: '#D8D8D8', fontSize: 16, lineHeight: 21, fontWeight: '600' },
  rowLabelOn: { color: '#fff' },
  // Rounded square, not a circle. That is the whole signal.
  check: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: '#5A5A5A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: brand.primary, borderColor: brand.primary },
  badge: {
    position: 'absolute',
    top: -9,
    right: -7,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  footer: { paddingHorizontal: 20, paddingTop: 10 },
  next: {
    height: 52,
    borderRadius: 14,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextOff: { backgroundColor: '#333333' },
  nextLabel: { color: brand.onPrimary, fontSize: 16, fontWeight: '700' },
  nextLabelOff: { color: '#8A8A8A' },
});

const desk = StyleSheet.create({
  header: { alignItems: 'center', paddingTop: 24, paddingBottom: 18 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  count: { marginTop: 0 },
  // Centred in what is left under the header, rather than pinned to the top of a tall
  // window. Every question fits, so growing to fill can never push the first answer out
  // of reach: nine rows in two columns is the tallest, at ~420pt.
  body: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 40 },
  question: { fontSize: 32, lineHeight: 40, textAlign: 'center', marginBottom: 32 },
  // Two across, wrapping: nine answers are five and four rather than a column that scrolls.
  rows: { flexDirection: 'row', flexWrap: 'wrap', columnGap: TILE_GAP, rowGap: TILE_GAP },
  tiles: { justifyContent: 'center' },
  footer: { alignItems: 'center', paddingBottom: 40 },
  next: { width: 320 },
});
