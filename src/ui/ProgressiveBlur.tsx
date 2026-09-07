import MaskedView from '@react-native-masked-view/masked-view';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Platform, StyleSheet, type ViewStyle } from 'react-native';

/**
 * A blur that fades in from nothing instead of switching on at a hard edge.
 *
 * Stacking bands of blur does not work: every band has a hard top edge of its own, so
 * the first one is a visible line across the image. The only way to ramp it is an alpha
 * mask over a single blur.
 *
 * The two platforms need different machinery for that. react-native-web ships a
 * MaskedView that renders the mask and does no masking, so on web the gradient goes on
 * as a CSS mask over the backdrop-filter; on iOS and Android a real MaskedView clips the
 * blur to a LinearGradient.
 */

/** Transparent at the top, solid by the lower third: where the blur ramps in. */
const RAMP = 'linear-gradient(to bottom, transparent 32%, rgba(0,0,0,0.35) 54%, #000 78%)';

// CSS-only properties react-native-web forwards but React Native's types do not know.
const webMask = {
  maskImage: RAMP,
  WebkitMaskImage: RAMP,
} as unknown as ViewStyle;

export function ProgressiveBlur({ intensity = 26 }: { intensity?: number }) {
  if (Platform.OS === 'web') {
    return (
      <BlurView
        intensity={intensity}
        tint="dark"
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, webMask]}
      />
    );
  }

  return (
    <MaskedView
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      maskElement={
        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.35)', '#000']}
          locations={[0.32, 0.54, 0.78]}
          style={styles.fill}
        />
      }
    >
      <BlurView intensity={intensity} tint="dark" style={styles.fill} />
    </MaskedView>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
