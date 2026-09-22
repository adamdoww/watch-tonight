import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useDesktop } from '@/lib/desktop';
import { brand } from '@/theme/colors';
import { PlusCircleIcon } from '@/ui/icons';

/**
 * Spotify's confirmation strip: white, low, and gone on its own. It says what happened
 * rather than asking anything, so it never takes a tap and never blocks one — the poster
 * is what identifies the movie, exactly as the album art does there.
 *
 * Lifted out of the Library screen when Flow 5 needed the same thing. Two call sites, not
 * an abstraction built ahead of one: the confirmation prompt has to tell the user that
 * saying "didn't like it" removed a whole franchise, and a second copy of this would have
 * been a second set of timings to keep in step.
 */

/**
 * A mark shown in place of the poster. Named variants rather than an arbitrary node slot:
 * the toast has one shape and a fixed vocabulary, and a generic children prop would invite
 * a different-looking confirmation on every screen.
 */
export type ToastMark = 'added';

export type ToastState = { text: string; posterUrl: string | null; mark?: ToastMark } | null;

/** Long enough to read a short line, short enough not to sit over the screen. */
const TOAST_MS = 2600;

const POSTER_RATIO = 1.4;
const TOAST_DESKTOP_WIDTH = 440;

/**
 * Owns the timer as well as the text, because the two are the same fact: a toast that is
 * showing and a toast that is about to stop showing must never disagree. Clears itself on
 * unmount, so a screen dismissed mid-toast does not set state on a gone component.
 */
export function useToast(): {
  toast: ToastState;
  announce: (text: string, posterUrl?: string | null, mark?: ToastMark) => void;
} {
  const [toast, setToast] = useState<ToastState>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function announce(text: string, posterUrl: string | null = null, mark?: ToastMark) {
    if (timer.current) clearTimeout(timer.current);
    setToast({ text, posterUrl, mark });
    timer.current = setTimeout(() => setToast(null), TOAST_MS);
  }

  return { toast, announce };
}

export function Toast({
  toast,
  bottom,
  gutter = 20,
}: {
  toast: ToastState;
  bottom: number;
  /** Matches the host screen's own page margin. */
  gutter?: number;
}) {
  const reduceMotion = useReducedMotion();
  const desktop = useDesktop();
  const [shown, setShown] = useState<ToastState>(toast);
  const open = useSharedValue(0);

  useEffect(() => {
    if (toast) {
      setShown(toast);
      open.value = reduceMotion
        ? 1
        : withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) });
      return;
    }
    if (reduceMotion) {
      open.value = 0;
      setShown(null);
      return;
    }
    open.value = withTiming(0, { duration: 180, easing: Easing.in(Easing.quad) }, (done) => {
      if (done) runOnJS(setShown)(null);
    });
  }, [toast, reduceMotion, open]);

  const style = useAnimatedStyle(() => ({
    opacity: open.value,
    transform: [{ translateY: (1 - open.value) * 14 }],
  }));

  if (!shown) return null;

  return (
    <Animated.View
      style={[
        styles.toast,
        // Desktop ignores the host's phone offsets — those clear a tab pill and a thumb-height
        // button that are not there — and sits as a fixed-width strip at the foot of the window.
        desktop ? styles.desktop : { bottom, left: gutter, right: gutter },
        style,
      ]}
      // Nothing to tap, and it must never swallow a tap meant for whatever is under it.
      pointerEvents="none"
      accessibilityLiveRegion="polite"
    >
      {/*
        A mark, a poster, or neither — in that order.

        "Added to your library" deliberately carries no poster: the one that just flew into
        the Library tab is what identified the movie, and repeating it a beat later would
        undo the animation. It gets the red plus instead — THE SAME MARK that rode the
        poster's corner on the way down, so the badge that meant "adding" arrives as the
        badge that means "added". It is also the only colour on an otherwise white strip.

        And no art, no slot: an earlier version always drew the box so the strip kept one
        shape, but an empty grey square is worse than a narrower strip.
      */}
      {shown.mark === 'added' ? (
        <PlusCircleIcon size={26} color={brand.primary} knockout={brand.onPrimary} filled />
      ) : shown.posterUrl ? (
        <View style={styles.poster}>
          <Image
            source={{ uri: shown.posterUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            accessible={false}
          />
        </View>
      ) : null}
      <Text style={styles.text} numberOfLines={2}>
        {shown.text}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  poster: {
    width: 30,
    height: 30 * POSTER_RATIO,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: '#DDD',
  },
  text: { flex: 1, color: '#000', fontSize: 14.5, fontWeight: '600' },
  desktop: { bottom: 32, left: '50%', width: TOAST_DESKTOP_WIDTH, marginLeft: -TOAST_DESKTOP_WIDTH / 2 },
});
