import Svg, { Path } from 'react-native-svg';

/**
 * The Watch Tonight mark: crescent and play triangle, drawn rather than shipped as an
 * image, so it takes any colour and stays sharp at every size.
 *
 * Traced from Adam's artwork (assets/images/moon-icon-v2.png) by following the outline
 * of the shape and simplifying it to within one pixel of the 2048px original — 99.4%
 * overlap with the source. It is not a reconstruction from circles and triangles: the
 * artwork is not made of those, and approximating it that way lost the crescent's
 * lower sweep.
 */
export function MoonMark({ size = 40, color = '#FFFFFF' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Path fill={color} d="M51.51 19.87 L53.86 19.92 L54.20 20.02 L54.49 20.26 L54.59 20.46 L54.49 20.95 L54.05 21.24 L52.39 21.68 L50.78 22.22 L48.00 23.49 L45.56 25.00 L44.43 25.83 L43.36 26.76 L41.06 29.15 L40.33 30.08 L39.11 31.88 L37.84 34.23 L36.67 37.30 L35.99 40.14 L35.69 42.29 L35.60 45.41 L35.79 47.85 L36.18 50.05 L36.96 52.78 L38.04 55.37 L39.21 57.52 L40.82 59.86 L42.29 61.57 L44.38 63.57 L45.75 64.65 L46.83 65.38 L48.54 66.41 L49.71 66.99 L51.46 67.72 L52.73 68.16 L54.20 68.55 L56.88 69.04 L59.18 69.19 L62.06 69.04 L63.87 68.75 L66.06 68.16 L68.21 67.38 L70.21 66.41 L71.48 65.67 L74.37 63.57 L76.12 61.87 L76.46 61.72 L76.90 61.82 L77.20 62.11 L77.29 62.55 L76.71 63.96 L75.29 66.50 L73.68 68.80 L72.90 69.78 L71.48 71.34 L69.78 73.00 L68.16 74.32 L66.46 75.54 L64.55 76.71 L63.23 77.39 L61.04 78.37 L59.03 79.05 L57.62 79.44 L55.13 79.93 L53.32 80.13 L50.83 80.18 L48.54 80.03 L45.70 79.54 L43.16 78.86 L40.14 77.69 L37.89 76.51 L35.30 74.85 L33.20 73.19 L31.93 72.02 L30.76 70.80 L28.81 68.46 L27.15 66.02 L25.39 62.70 L24.61 60.79 L23.73 58.06 L23.24 55.96 L23.05 54.44 L22.95 54.15 L22.75 52.29 L22.66 49.46 L22.95 46.09 L23.34 43.80 L24.02 41.06 L25.10 38.04 L26.37 35.40 L27.78 33.06 L29.20 31.10 L30.86 29.15 L32.71 27.34 L35.01 25.49 L37.79 23.68 L40.19 22.46 L42.58 21.48 L45.61 20.61 L48.44 20.12 L50.34 19.92 Z" />
      <Path fill={color} d="M50.98 35.11 L51.66 35.16 L52.20 35.35 L68.31 44.82 L68.75 45.12 L69.34 45.80 L69.58 46.44 L69.63 46.88 L69.58 47.66 L69.38 48.19 L69.04 48.73 L68.60 49.12 L52.29 58.74 L51.81 58.94 L51.17 59.03 L50.39 58.94 L49.61 58.54 L48.97 57.86 L48.73 57.32 L48.58 56.49 L48.58 37.74 L48.83 36.62 L49.17 36.04 L49.90 35.40 L50.54 35.16 Z" />
    </Svg>
  );
}
