import Svg, { Path } from 'react-native-svg';

/**
 * The Watch Tonight mark: a couch with a play triangle knocked out of the cushion.
 *
 * Traced from Adam's app icon artwork rather than rebuilt from rounded rectangles — the
 * artwork is not made of those. The arms carry a red separator stroke that bites a curve
 * out of the back panel's lower corners, and a reconstruction from primitives loses it.
 * The trace measures **IoU 0.993** against the source mask.
 *
 * The viewBox is the artwork's own pixel grid (1332x774), left unscaled for the same
 * reason ShuffleIcon keeps Phosphor's 256 box: rescaling every coordinate by hand puts
 * rounding into the shape for nothing, since the component takes a pixel `size` anyway.
 *
 * THE TRIANGLE IS A HOLE, not a shape drawn in a second colour — hence `fillRule`
 * evenodd. That is what lets the mark sit on any ground and take any single colour: on the
 * red Watch-tonight button the triangle reads red, on the tab bar it reads near-black.
 *
 * `size` is the WIDTH. The mark is 1.72:1, so unlike the square moon it replaced, height
 * follows from the width rather than matching it.
 */
export const COUCH_RATIO = 1332 / 774;

export function CouchMark({ size = 40, color = '#FFFFFF' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size / COUCH_RATIO} viewBox="0 0 1332 774">
      <Path fill={color} fillRule="evenodd" d="M239 0L1100 1L1122 8L1146 23L1160 38L1174 63L1180 88L1180 217L1136 221L1098 235L1066 257L1039 289L1024 319L1015 355L1013 484L319 484L317 354L309 321L294 290L280 271L264 255L240 238L197 221L152 217L152 89L160 59L173 37L191 19L217 5ZM70 258L164 258L188 261L220 274L250 299L268 329L277 363L278 524L1055 524L1055 366L1063 332L1075 309L1098 284L1126 267L1155 259L1262 258L1285 263L1306 275L1322 294L1332 323L1332 421L1328 437L1318 455L1295 475L1274 483L1222 483L1221 485L1221 750L1215 763L1207 770L1197 774L1081 774L1071 771L1060 761L1055 747L1055 690L278 690L277 750L271 763L261 771L253 774L136 774L120 766L111 749L111 484L59 483L37 475L21 463L12 452L5 439L0 420L0 325L4 307L13 290L29 273L47 263ZM584 97L594 98L605 103L800 218L808 226L812 235L811 251L801 264L603 382L591 386L579 385L571 381L563 372L560 363L560 122L566 107L572 101Z" />
    </Svg>
  );
}
