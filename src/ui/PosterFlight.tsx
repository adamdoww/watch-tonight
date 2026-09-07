import { Image } from 'expo-image';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { brand } from '@/theme/colors';
import { PlusCircleIcon } from '@/ui/icons';

/**
 * The movie being put into the Library — the poster physically travelling into the tab.
 *
 * ⚠ THIS WAS A GENIE EFFECT AND IS NOT ANY MORE. The first version narrowed the poster
 * faster than it shortened, which is the macOS minimise gesture. Adam rejected it, and the
 * reason is worth keeping: *"I want it to look like the movie is being added to the library
 * by literally moving into it."* A genie says "this is being put away out of sight". This
 * has to say "this is being filed somewhere you can get it back". Same destination,
 * opposite meaning. **Do not reintroduce the width/height divergence.**
 *
 * So the poster keeps its shape the whole way — it is still recognisably that movie when it
 * arrives — lifts very slightly as if picked up, then carries down into the tab. The red
 * plus rides on its corner, which is what makes it read as an ADDITION rather than a
 * dismissal, and it is the app's only red so it reads as the app acting.
 *
 * It lives ABOVE the tab bar and OUTSIDE the sheet, because the sheet is a Modal and
 * nothing inside one can animate onto the screen behind it.
 */

export type PosterRect = { x: number; y: number; width: number; height: number };

/**
 * Slow enough to read as a deliberate act. The genie ran at 620ms and Adam's note was
 * *"too fast"* — at that speed it registered as a glitch rather than a movement.
 */
const DURATION = 950;

/** The lift before the descent: it is picked up, then put away. */
const LIFT = 1.05;

export function PosterFlight({
  posterUrl,
  from,
  to,
  onDone,
}: {
  posterUrl: string | null;
  /** Where the poster is right now, in window coordinates. */
  from: PosterRect;
  /** Where it should end up — the centre of the Library tab. */
  to: { x: number; y: number };
  onDone: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      // No flight, but the thing it announces still has to happen.
      onDone();
      return;
    }
    progress.value = withTiming(
      1,
      // Eases out of the lift, then settles into the tab rather than slamming into it.
      { duration: DURATION, easing: Easing.bezier(0.45, 0, 0.2, 1) },
      (finished) => {
        if (finished) runOnJS(onDone)();
      },
    );
  }, [progress, reduceMotion, onDone]);

  // Measured from the poster's CENTRE, because that is what a scale transform shrinks
  // toward — anchoring on the corner would send it off at an angle.
  const dx = to.x - (from.x + from.width / 2);
  const dy = to.y - (from.y + from.height / 2);

  // Big enough to read at full size, and it shrinks with the poster rather than floating
  // free of it — the plus belongs to the movie, not to the screen.
  const badge = Math.max(26, Math.round(from.width * 0.19));

  const style = useAnimatedStyle(() => {
    const p = progress.value;
    // Held at full opacity almost the whole way. It should arrive, not evaporate en route.
    const opacity = interpolate(p, [0, 0.88, 1], [1, 1, 0]);
    // One scale, both axes — see the header.
    const scale = interpolate(p, [0, 0.14, 1], [1, LIFT, 0.09]);
    return {
      opacity,
      transform: [
        { translateX: interpolate(p, [0, 1], [0, dx]) },
        // Lifts a little before it drops, so the descent has somewhere to come from.
        { translateY: interpolate(p, [0, 0.14, 1], [0, -14, dy]) },
        { scale },
      ],
    };
  });

  if (reduceMotion) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.poster,
        { left: from.x, top: from.y, width: from.width, height: from.height },
        style,
      ]}
    >
      {posterUrl ? (
        <Image
          source={{ uri: posterUrl }}
          style={[StyleSheet.absoluteFill, styles.art]}
          contentFit="cover"
          accessible={false}
        />
      ) : null}

      {/* Sits proud of the corner rather than inside it, the way a badge does. */}
      <View style={[styles.badge, { top: -badge * 0.3, right: -badge * 0.3 }]}>
        <PlusCircleIcon size={badge} color={brand.primary} knockout={brand.onPrimary} filled />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // No overflow:hidden — the badge has to hang off the corner, so the art rounds itself.
  poster: { position: 'absolute', borderRadius: 14, backgroundColor: '#1A1A1A' },
  art: { borderRadius: 14 },
  badge: { position: 'absolute' },
});
