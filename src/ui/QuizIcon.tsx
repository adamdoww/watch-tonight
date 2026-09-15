import { Text } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

/**
 * One icon per quiz answer, drawn rather than shipped and never an emoji — rule 5.
 *
 * Deliberately one component with a switch rather than 22 exports: they are only ever
 * looked up by answer id, and a map keeps the quiz screen from importing two dozen names.
 *
 * The style matches src/ui/icons.tsx — 24pt box, stroke paths, round caps, no fill — so
 * the quiz does not introduce a second icon language into the app.
 *
 * Some answers deliberately have NO icon. "I'm up for anything" is the absence of a hard
 * no, so it gets the absence of a mark; Discord's reference does the same on rows that
 * have nothing to say. Any id not listed here simply renders nothing.
 */
/**
 * TEMPORARY. Rule 5 — no emoji, ever — is NOT repealed. Adam asked to see an emoji
 * version purely to judge the design, and said so explicitly. Empty this map, or set
 * USE_EMOJI to false, and the drawn icons below come straight back; nothing was deleted
 * to make room for it.
 *
 * If this is still true when anything ships, it is a bug.
 */
const USE_EMOJI = true;

/**
 * Questions one and four. Anything not listed falls through to the drawn icon below,
 * which is how pace keeps its play triangles and attention keeps its photographs.
 *
 * Pairs share a glyph on purpose: 'scare' and 'scary' are the same idea pointing
 * opposite ways, as are 'cry' and 'sad'. Same for the drawn set underneath.
 */
const EMOJI: Record<string, string> = {
  edge: '\u{1F62C}',
  adventure: '\u{1F5FA}\u{FE0F}',
  laugh: '\u{1F602}',
  smile: '\u{1F60A}',
  cry: '\u{1F62D}',
  scare: '\u{1F47B}',
  mindblown: '\u{1F92F}',
  getaway: '\u{1F978}',
  love: '\u{1F970}',

  scary: '\u{1F47B}',
  sad: '\u{1F62D}',
  gory: '\u{1FA78}',
  long: '\u{23F3}',
  // A videocassette rather than a clock face: the hourglass above already means "long",
  // and two time-shaped glyphs side by side in the same question read as the same answer.
  old: '\u{1F4FC}',
  animated: '\u{1F984}',
  musical: '\u{1F3A4}',
  anything: '\u{1F937}',

  safe: '\u{2615}\u{FE0F}',
  surprise: '\u{2728}',
};

/**
 * The pace scale: one, two, three play triangles.
 *
 * Everybody already reads them as speed, and it is the app's own glyph — the same
 * triangle sits inside CouchMark — so the quiz is drawn from the logo rather than
 * introducing a new shape. Stroked as well as filled with a round join, which is what
 * gives the corners the same softness the mark has.
 */
function PlayRun({ count, size, color }: { count: number; size: number; color: string }) {
  const w = 12;
  const gap = 2.5;
  const span = count * w + (count - 1) * gap;
  const startX = (48 - span) / 2;
  return (
    <Svg width={size * 2} height={size} viewBox="0 0 48 24">
      {Array.from({ length: count }).map((_, i) => {
        const x = startX + i * (w + gap);
        return (
          <Path
            key={i}
            d={`M${x} 4.5L${x + w} 12L${x} 19.5Z`}
            fill={color}
            stroke={color}
            strokeWidth={2.6}
            strokeLinejoin="round"
          />
        );
      })}
    </Svg>
  );
}

/** A four-point sparkle. Solid, because outlined stars read as asterisks. */
function Sparkle({ cx, cy, r, color }: { cx: number; cy: number; r: number; color: string }) {
  const k = r * 0.18;
  return (
    <Path
      d={`M${cx} ${cy - r}Q${cx + k} ${cy - k} ${cx + r} ${cy}Q${cx + k} ${cy + k} ${cx} ${cy + r}Q${cx - k} ${cy + k} ${cx - r} ${cy}Q${cx - k} ${cy - k} ${cx} ${cy - r}Z`}
      fill={color}
    />
  );
}

export function QuizIcon({
  option,
  size = 22,
  color = '#fff',
}: {
  option: string;
  size?: number;
  color?: string;
}) {
  // Falls THROUGH to the drawn icon when there is no emoji for this answer, rather than
  // rendering nothing — that is what keeps emoji on question one and drawings everywhere else.
  if (USE_EMOJI && EMOJI[option]) {
    // lineHeight above fontSize because emoji overshoot their box and clip otherwise.
    return <Text style={{ fontSize: size, lineHeight: size * 1.25 }}>{EMOJI[option]}</Text>;
  }

  const stroke = { stroke: color, strokeWidth: 1.9, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  const box = { width: size, height: size, viewBox: '0 0 24 24' };

  switch (option) {
    // ---- what do you want ----

    /** A spiking pulse: tension, not a chair. */
    case 'edge':
      return (
        <Svg {...box}>
          <Path d="M2 12h3.5l2.5-7 4 14 2.5-7H22" {...stroke} />
        </Svg>
      );

    /** A ridge line. */
    case 'adventure':
      return (
        <Svg {...box}>
          <Path d="M2 19l6.5-10.5 4 6 2.5-4L21 19z" {...stroke} />
          <Path d="M6.5 13.2l2.6-1.4 2 1.4" {...stroke} />
        </Svg>
      );

    /**
     * A face, mouth wide open. Built on the same circle as 'smile' below, because the two
     * are neighbouring feelings and should read as the same face doing different things —
     * the first version was a bare mouth and looked like a cup next to a face.
     */
    case 'laugh':
      return (
        <Svg {...box}>
          <Circle cx={12} cy={12} r={9} {...stroke} />
          <Path d="M7.2 12.6h9.6a4.8 4.8 0 01-9.6 0z" {...stroke} />
          <Path d="M7.6 8.9l2.4 1.2M16.4 8.9l-2.4 1.2" {...stroke} />
        </Svg>
      );

    /** A small curve. The quiet cousin of the one above. */
    case 'smile':
      return (
        <Svg {...box}>
          <Circle cx={12} cy={12} r={9} {...stroke} />
          <Path d="M8 13.5a4.6 4.6 0 008 0" {...stroke} />
        </Svg>
      );

    // 'sad' is the hard-no's mirror of 'cry' — same idea, opposite sign — so it gets the
    // same mark, exactly as 'scary' shares the ghost with 'scare'.
    case 'cry':
    case 'sad':
      return (
        <Svg {...box}>
          <Path d="M12 3s-6.5 8-6.5 12a6.5 6.5 0 0013 0C18.5 11 12 3 12 3z" {...stroke} />
        </Svg>
      );

    /** A ghost: rounded head, scalloped hem. */
    case 'scare':
    case 'scary':
      return (
        <Svg {...box}>
          <Path d="M5 20.5V11a7 7 0 0114 0v9.5l-2.3-1.9-2.3 1.9-2.4-1.9-2.3 1.9L5 20.5z" {...stroke} />
          <Path d="M9.6 10.5v1.6M14.4 10.5v1.6" {...stroke} />
        </Svg>
      );

    /** Radiating: the top of your head coming off. */
    case 'mindblown':
      return (
        <Svg {...box}>
          <Circle cx={12} cy={13} r={4.2} {...stroke} />
          <Path d="M12 5.4V2.6M18.4 8.6l2-2M5.6 8.6l-2-2M20.6 14.4h2.4M1 14.4h2.4M17.4 18.6l1.8 1.8M6.6 18.6l-1.8 1.8" {...stroke} />
        </Svg>
      );

    /** A bandit mask. The heist, not the crime. */
    case 'getaway':
      return (
        <Svg {...box}>
          <Path d="M2.5 9.5h19v3.2c0 2.4-2 4.3-4.4 4.3-1.9 0-3.5-1.2-4.1-2.9h-1c-.6 1.7-2.2 2.9-4.1 2.9-2.4 0-4.4-1.9-4.4-4.3z" {...stroke} />
        </Svg>
      );

    // ---- pace: one, two, three ----

    case 'slow':
      return <PlayRun count={1} size={size} color={color} />;

    case 'steady':
      return <PlayRun count={2} size={size} color={color} />;

    case 'relentless':
      return <PlayRun count={3} size={size} color={color} />;

    // ---- attention: one eye, two openings ----

    /** Half-lidded. */
    case 'little':
      return (
        <Svg {...box}>
          <Path d="M2.5 13.5S6.6 8.5 12 8.5s9.5 5 9.5 5" {...stroke} />
          <Path d="M5 16l-1.4 1.7M12 17.2V19M19 16l1.4 1.7" {...stroke} />
        </Svg>
      );

    /** Wide open. */
    case 'lot':
      return (
        <Svg {...box}>
          <Path d="M2 12s3.9-6 10-6 10 6 10 6-3.9 6-10 6S2 12 2 12z" {...stroke} />
          <Circle cx={12} cy={12} r={2.9} {...stroke} />
        </Svg>
      );

    // ---- hard no's ----

    /** A drop with spatter. Distinct from the tear above on purpose. */
    case 'gory':
      return (
        <Svg {...box}>
          <Path d="M10 3s-4.8 6-4.8 9a4.8 4.8 0 009.6 0C14.8 9 10 3 10 3z" {...stroke} />
          <Path d="M18 6.5v.01M20.5 11v.01M17.5 14.5v.01" {...stroke} />
        </Svg>
      );

    case 'long':
      return (
        <Svg {...box}>
          <Circle cx={12} cy={12} r={9} {...stroke} />
          <Path d="M12 6.8V12l3.6 2.2" {...stroke} />
        </Svg>
      );

    /** A four-point sparkle. */
    case 'animated':
      return (
        <Svg {...box}>
          <Path d="M12 2.8c0 4.6 1.8 6.4 6.4 6.4-4.6 0-6.4 1.8-6.4 6.4 0-4.6-1.8-6.4-6.4-6.4 4.6 0 6.4-1.8 6.4-6.4z" {...stroke} />
          <Path d="M18.6 15.4c0 2.3.9 3.2 3.2 3.2-2.3 0-3.2.9-3.2 3.2 0-2.3-.9-3.2-3.2-3.2 2.3 0 3.2-.9 3.2-3.2z" {...stroke} />
        </Svg>
      );

    case 'musical':
      return (
        <Svg {...box}>
          <Circle cx={7} cy={17.5} r={3} {...stroke} />
          <Circle cx={18} cy={15.5} r={3} {...stroke} />
          <Path d="M10 17.5V5.5l11-2v12" {...stroke} />
        </Svg>
      );

    // 'anything' has no icon on purpose — see the note at the top.

    // ---- what kind of pick ----

    /**
     * Comfort, not defence. A shield says "protected from something", which is a colder
     * idea than a safe pick actually is — this is the cup-of-tea option, not the bunker.
     */
    case 'safe':
      return (
        <Svg {...box}>
          <Path d="M4 9.5h11.5v6a5.75 5.75 0 01-5.75 5.75h0A5.75 5.75 0 014 15.5z" {...stroke} />
          <Path d="M15.5 11.5h1.2a2.9 2.9 0 010 5.8h-1.2" {...stroke} />
          <Path d="M7.3 7.4c1.5-1.2-1.5-2.3 0-4.6M11.9 7.4c1.5-1.2-1.5-2.3 0-4.6" {...stroke} />
        </Svg>
      );

    /** Magic without a wand: one big sparkle and two smaller ones scattered around it. */
    case 'surprise':
      return (
        <Svg {...box}>
          <Sparkle cx={9.5} cy={12.5} r={8} color={color} />
          <Sparkle cx={18.6} cy={5.8} r={4} color={color} />
          <Sparkle cx={18} cy={18.4} r={3} color={color} />
        </Svg>
      );

    default:
      return null;
  }
}
