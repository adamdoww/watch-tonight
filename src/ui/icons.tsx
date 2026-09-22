import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

/**
 * Tab icons, drawn — see the no-emoji rule in CLAUDE.md. Each is a 24-unit box so they
 * share an optical size, and each takes its colour from the caller so the active and
 * inactive states are one prop, not two assets.
 */

/** Stacked posters: the shape of a shelf of things already watched. */
export function LibraryIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="3" y="6" width="6.2" height="14" rx="1.6" fill={color} />
      <Rect x="10.6" y="3.6" width="6.2" height="16.4" rx="1.6" fill={color} opacity={0.72} />
      <Rect
        x="18.2"
        y="6.6"
        width="3.4"
        height="13.4"
        rx="1.4"
        fill={color}
        opacity={0.46}
      />
    </Svg>
  );
}

export function ProfileIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="12" cy="8" r="4" fill={color} />
      <Path
        d="M4.4 20.4c0-3.9 3.4-6.4 7.6-6.4s7.6 2.5 7.6 6.4c0 .6-.5 1.1-1.1 1.1H5.5c-.6 0-1.1-.5-1.1-1.1Z"
        fill={color}
      />
    </Svg>
  );
}

/** Header search affordance, and the leading glyph inside the search field. */
export function SearchIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="10.8" cy="10.8" r="6.4" stroke={color} strokeWidth={2} fill="none" />
      <Path
        d="M15.6 15.6 20.4 20.4"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}

/** The watched tag's glyph. Nothing else on a poster is a stroke, so it reads as a mark. */
export function TickIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M4.5 12.8 9.6 18 19.5 6.6"
        stroke={color}
        strokeWidth={2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

/**
 * Back. Deliberately the same 24 box and 2.2 stroke as CloseIcon, and sized to the same
 * ~11 units tall, because the two swap places in the quiz header — a rotated-border
 * chevron next to an SVG cross reads as two different weights however carefully the
 * numbers are matched.
 */
export function ChevronLeftIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M14.2 6.5 8.7 12l5.5 5.5"
        stroke={color}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

/** Forward, on the loading screen's continue control. The mirror of ChevronLeftIcon. */
export function ChevronRightIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M9.8 6.5 15.3 12l-5.5 5.5"
        stroke={color}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

/** Opens a closed row. Paired with MinusIcon, which closes it again. */
export function PlusIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M12 5v14M5 12h14"
        stroke={color}
        strokeWidth={2.2}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}

export function MinusIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M5 12h14" stroke={color} strokeWidth={2.2} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

/** Clears the search field. */
export function CloseIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M6.6 6.6 17.4 17.4M17.4 6.6 6.6 17.4"
        stroke={color}
        strokeWidth={2.2}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}

/** Opens a movie's menu of actions. The same (i) Netflix puts on its own cards. */
export function InfoIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="12" cy="12" r="9.5" stroke={color} strokeWidth={1.9} fill="none" />
      <Circle cx="12" cy="7.4" r="1.3" fill={color} />
      <Path d="M12 11v6.2" stroke={color} strokeWidth={1.9} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

/**
 * A four-pointed sparkle for "find a movie like this one". Stroked rather than filled,
 * to sit in the same family as the (i) and the minus beside it.
 */
export function SparkleIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M12 2.6c0 5.2 4.2 9.4 9.4 9.4-5.2 0-9.4 4.2-9.4 9.4 0-5.2-4.2-9.4-9.4-9.4 5.2 0 9.4-4.2 9.4-9.4Z"
        stroke={color}
        strokeWidth={1.7}
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

/** Minus in a circle: taking a movie back off the shelf. */
export function MinusCircleIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="12" cy="12" r="9.4" stroke={color} strokeWidth={1.8} fill="none" />
      <Path d="M7.7 12h8.6" stroke={color} strokeWidth={1.8} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

/** Puts a search result into the library. The search-side counterpart to the (i). */
export function PlusCircleIcon({
  size = 24,
  color = '#fff',
  filled = false,
  knockout = GROUND,
}: CircleIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle
        cx="12"
        cy="12"
        r="9.5"
        stroke={color}
        strokeWidth={1.9}
        fill={filled ? color : 'none'}
      />
      <Path
        d="M12 7.6v8.8M7.6 12h8.8"
        stroke={filled ? knockout : color}
        strokeWidth={1.9}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}

/**
 * The ground these icons are knocked out against when `filled` is set. Their own file
 * rather than an import from the theme: this is the colour of the screen BEHIND the mark,
 * not a brand value, and every screen that uses a filled icon so far sits on it.
 */
const GROUND = '#121212';

type CircleIconProps = {
  size?: number;
  color?: string;
  /**
   * Inverts the mark: the disc fills with `color` and the glyph is cut out of it in
   * `knockout`. Used for a state that has been CHOSEN rather than one being offered —
   * an outline says "you could", a solid says "you did".
   */
  filled?: boolean;
  knockout?: string;
};

/** Settles a pending movie: yes, it got watched. */
export function CheckCircleIcon({
  size = 24,
  color = '#fff',
  filled = false,
  knockout = GROUND,
}: CircleIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle
        cx="12"
        cy="12"
        r="9.4"
        stroke={color}
        strokeWidth={1.8}
        fill={filled ? color : 'none'}
      />
      <Path
        d="M7.7 12.4 10.6 15.3 16.3 9"
        stroke={filled ? knockout : color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

/**
 * "Never show me this one again." A circle with a bar through it, the ordinary sign for
 * something being disallowed rather than merely removed.
 *
 * Deliberately NOT MinusCircleIcon, which the library sheet already spends on "remove
 * from library". Taking a movie out of a list you built and telling the app never to
 * offer it again are different acts, and one glyph cannot mean both.
 *
 * Same circle as the rest of the family — r 9.4, stroke 1.8 — so it sits at the same
 * weight beside CheckCircleIcon. The bar runs corner to corner across the circle at 45
 * degrees, meeting it exactly on the curve at both ends.
 */
export function BanCircleIcon({
  size = 24,
  color = '#fff',
  filled = false,
  knockout = GROUND,
}: CircleIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle
        cx="12"
        cy="12"
        r="9.4"
        stroke={color}
        strokeWidth={1.8}
        fill={filled ? color : 'none'}
      />
      <Path
        d="M5.35 18.65 18.65 5.35"
        stroke={filled ? knockout : color}
        strokeWidth={1.8}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}

/**
 * Show three others. Phosphor's Shuffle, regular weight, MIT licensed — transcribed from
 * the file Adam downloaded to assets/images/shuffle.svg.
 *
 * Inlined as path data rather than loaded from the .svg, for the same reason CouchMark is:
 * react-native-svg cannot import an svg file without adding a Metro transformer, and an
 * inlined path takes `color` directly, so one component serves every place this is used
 * at whatever colour that screen needs.
 *
 * Note the viewBox is 256, not the 24 the rest of this file uses. It is left on Phosphor's
 * own grid deliberately — rescaling the numbers by 24/256 by hand would introduce rounding
 * into every curve for no benefit, since the component takes a pixel `size` regardless.
 */
export function ShuffleIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      <Path
        fill={color}
        d="M237.66,178.34a8,8,0,0,1,0,11.32l-24,24a8,8,0,0,1-11.32-11.32L212.69,192H200.94a72.12,72.12,0,0,1-58.59-30.15l-41.72-58.4A56.1,56.1,0,0,0,55.06,80H32a8,8,0,0,1,0-16H55.06a72.12,72.12,0,0,1,58.59,30.15l41.72,58.4A56.1,56.1,0,0,0,200.94,176h11.75l-10.35-10.34a8,8,0,0,1,11.32-11.32ZM143,107a8,8,0,0,0,11.16-1.86l1.2-1.67A56.1,56.1,0,0,1,200.94,80h11.75L202.34,90.34a8,8,0,0,0,11.32,11.32l24-24a8,8,0,0,0,0-11.32l-24-24a8,8,0,0,0-11.32,11.32L212.69,64H200.94a72.12,72.12,0,0,0-58.59,30.15l-1.2,1.67A8,8,0,0,0,143,107Zm-30,42a8,8,0,0,0-11.16,1.86l-1.2,1.67A56.1,56.1,0,0,1,55.06,176H32a8,8,0,0,0,0,16H55.06a72.12,72.12,0,0,0,58.59-30.15l1.2-1.67A8,8,0,0,0,113,149Z"
      />
    </Svg>
  );
}

/* ------------------------------------------------------------------------------------
 * The Profile screen's row glyphs — Phosphor Regular (MIT), supplied by Adam.
 *
 * These replaced five hand-drawn versions. Same treatment ShuffleIcon already gets: the
 * path data is transcribed verbatim and left on PHOSPHOR'S OWN 256 viewBox rather than
 * rescaled to the 24 the rest of this file uses, because rescaling by 24/256 by hand puts
 * rounding into every curve for nothing — the component takes a pixel `size` regardless.
 *
 * They are filled outlines, not strokes, so they sit at Phosphor's ~1.5-equivalent weight
 * rather than the 2.2 used above. On this screen that is not a mismatch: every glyph on
 * the Profile screen is now Phosphor, so the column is internally consistent, and the only
 * place the two families meet is the tab bar, which is a different surface.
 *
 * DO NOT redraw these by hand. The hand-drawn set was rejected.
 * ---------------------------------------------------------------------------------- */

/** Which country's catalog the app is looking at. Phosphor `globe-hemisphere-west`. */
export function GlobeIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      <Path
        fill={color}
        d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm88,104a87.62,87.62,0,0,1-6.4,32.94l-44.7-27.49a15.92,15.92,0,0,0-6.24-2.23l-22.82-3.08a16.11,16.11,0,0,0-16,7.86h-8.72l-3.8-7.86a15.91,15.91,0,0,0-11-8.67l-8-1.73L96.14,104h16.71a16.06,16.06,0,0,0,7.73-2l12.25-6.76a16.62,16.62,0,0,0,3-2.14l26.91-24.34A15.93,15.93,0,0,0,166,49.1l-.36-.65A88.11,88.11,0,0,1,216,128ZM143.31,41.34,152,56.9,125.09,81.24,112.85,88H96.14a16,16,0,0,0-13.88,8l-8.73,15.23L63.38,84.19,74.32,58.32a87.87,87.87,0,0,1,69-17ZM40,128a87.53,87.53,0,0,1,8.54-37.8l11.34,30.27a16,16,0,0,0,11.62,10l21.43,4.61L96.74,143a16.09,16.09,0,0,0,14.4,9h1.48l-7.23,16.23a16,16,0,0,0,2.86,17.37l.14.14L128,205.94l-1.94,10A88.11,88.11,0,0,1,40,128Zm102.58,86.78,1.13-5.81a16.09,16.09,0,0,0-4-13.9,1.85,1.85,0,0,1-.14-.14L120,174.74,133.7,144l22.82,3.08,45.72,28.12A88.18,88.18,0,0,1,142.58,214.78Z"
      />
    </Svg>
  );
}

/**
 * The services the user pays for. Phosphor `monitor-play`.
 *
 * The play triangle inside it is why this one is right and a bare monitor was not: the row
 * is about streaming, not about hardware.
 */
export function ScreenIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      <Path
        fill={color}
        d="M208,40H48A24,24,0,0,0,24,64V176a24,24,0,0,0,24,24H208a24,24,0,0,0,24-24V64A24,24,0,0,0,208,40Zm8,136a8,8,0,0,1-8,8H48a8,8,0,0,1-8-8V64a8,8,0,0,1,8-8H208a8,8,0,0,1,8,8Zm-48,48a8,8,0,0,1-8,8H96a8,8,0,0,1,0-16h64A8,8,0,0,1,168,224Zm-3.56-110.66-48-32A8,8,0,0,0,104,88v64a8,8,0,0,0,12.44,6.66l48-32a8,8,0,0,0,0-13.32ZM120,137.05V103l25.58,17Z"
      />
    </Svg>
  );
}

/** Changing the password. Phosphor `lock-key`. */
export function LockIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      <Path
        fill={color}
        d="M128,112a28,28,0,0,0-8,54.83V184a8,8,0,0,0,16,0V166.83A28,28,0,0,0,128,112Zm0,40a12,12,0,1,1,12-12A12,12,0,0,1,128,152Zm80-72H176V56a48,48,0,0,0-96,0V80H48A16,16,0,0,0,32,96V208a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V96A16,16,0,0,0,208,80ZM96,56a32,32,0,0,1,64,0V80H96ZM208,208H48V96H208V208Z"
      />
    </Svg>
  );
}

/** Signing out. Phosphor `sign-out`. */
export function SignOutIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      <Path
        fill={color}
        d="M120,216a8,8,0,0,1-8,8H48a8,8,0,0,1-8-8V40a8,8,0,0,1,8-8h64a8,8,0,0,1,0,16H56V208h56A8,8,0,0,1,120,216Zm109.66-93.66-40-40a8,8,0,0,0-11.32,11.32L204.69,120H112a8,8,0,0,0,0,16h92.69l-26.35,26.34a8,8,0,0,0,11.32,11.32l40-40A8,8,0,0,0,229.66,122.34Z"
      />
    </Svg>
  );
}

/** Deleting the account. Phosphor `trash-simple`. Only ever drawn in red. */
export function TrashIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      <Path
        fill={color}
        d="M216,48H40a8,8,0,0,0,0,16h8V208a16,16,0,0,0,16,16H192a16,16,0,0,0,16-16V64h8a8,8,0,0,0,0-16ZM192,208H64V64H192ZM80,24a8,8,0,0,1,8-8h80a8,8,0,0,1,0,16H88A8,8,0,0,1,80,24Z"
      />
    </Svg>
  );
}

/** The privacy policy. Phosphor `shield-check`. */
export function ShieldCheckIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      <Path
        fill={color}
        d="M208,40H48A16,16,0,0,0,32,56v56c0,52.72,25.52,84.67,46.93,102.19,23.06,18.86,46,25.26,47,25.53a8,8,0,0,0,4.2,0c1-.27,23.91-6.67,47-25.53C198.48,196.67,224,164.72,224,112V56A16,16,0,0,0,208,40Zm0,72c0,37.07-13.66,67.16-40.6,89.42A129.3,129.3,0,0,1,128,223.62a128.25,128.25,0,0,1-38.92-21.81C61.82,179.51,48,149.3,48,112l0-56,160,0ZM82.34,141.66a8,8,0,0,1,11.32-11.32L112,148.69l50.34-50.35a8,8,0,0,1,11.32,11.32l-56,56a8,8,0,0,1-11.32,0Z"
      />
    </Svg>
  );
}

/**
 * The support page. Phosphor `lifebuoy`.
 *
 * Chosen over `question` because a question mark is the generic default for any help row,
 * and this one has a detail budget: `GlobeIcon` above it carries more internal shape than
 * this at the same 25pt and holds up, so the arcs survive.
 */
export function LifebuoyIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      <Path
        fill={color}
        d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm39.1,131.79a47.84,47.84,0,0,0,0-55.58l28.5-28.49a87.83,87.83,0,0,1,0,112.56ZM96,128a32,32,0,1,1,32,32A32,32,0,0,1,96,128Zm88.28-67.6L155.79,88.9a47.84,47.84,0,0,0-55.58,0L71.72,60.4a87.83,87.83,0,0,1,112.56,0ZM60.4,71.72l28.5,28.49a47.84,47.84,0,0,0,0,55.58L60.4,184.28a87.83,87.83,0,0,1,0-112.56ZM71.72,195.6l28.49-28.5a47.84,47.84,0,0,0,55.58,0l28.49,28.5a87.83,87.83,0,0,1-112.56,0Z"
      />
    </Svg>
  );
}

/**
 * A row that LEAVES the app. Phosphor `arrow-up-right`.
 *
 * Deliberately not a chevron. Adam's Luma reference makes the distinction and it is the
 * only thing on a settings row that says what tapping it will do: `›` opens another screen
 * inside the app, `↗` hands you to the browser, and an action that happens in place — Sign
 * out, Delete account — carries neither.
 */
export function ArrowUpRightIcon({ size = 24, color = '#fff' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      <Path
        fill={color}
        d="M200,64V168a8,8,0,0,1-16,0V83.31L69.66,197.66a8,8,0,0,1-11.32-11.32L172.69,72H88a8,8,0,0,1,0-16H192A8,8,0,0,1,200,64Z"
      />
    </Svg>
  );
}

/**
 * "Good suggestion" and "bad suggestion" — Adam, 2026-09-22.
 *
 * ⚠ DRAWN, NOT 👍 👎. Architecture rule 5 permits emoji in exactly three quiz questions and
 * nowhere else, and these sit on the picks screen. They are also the one place the rule's
 * own reasoning cuts the other way: a thumb is a gesture, not an object, so it survives at
 * 26pt where the drawn compass and supervillain went to mud. Checked by rendering at 600px
 * before it was written, because a 27pt icon cannot be judged from a screenshot.
 *
 * STROKE 1.8, NOT THE FILE'S USUAL 2.2. They sit in the same row as CheckCircleIcon and
 * BanCircleIcon, which are 1.8 because they belong to the circle family — matching the
 * neighbours they are read beside matters more here than matching the file.
 *
 * The cuff is a separate rounded rect with a real gap to the hand, which is what keeps the
 * FILLED state legible: solid, the two shapes stay distinct instead of merging into a blob.
 *
 * The down is the up mirrored vertically rather than a second path, so the two can never
 * drift apart — and a thumbs-down IS the same hand upside down.
 */
const THUMB_CUFF = { x: 2.9, y: 10.6, width: 4.3, height: 9, rx: 1.2 } as const;
const THUMB_HAND =
  'M9.6 19.6 A1.2 1.2 0 0 1 8.4 18.4 V11.2 L11.8 5 A2.1 2.1 0 0 1 15.5 6.6 ' +
  'L14.7 10.6 H18.8 A1.7 1.7 0 0 1 20.45 12.7 L19.2 18 A1.9 1.9 0 0 1 17.35 19.6 Z';

function Thumb({
  size,
  color,
  filled,
  down,
}: {
  size: number;
  color: string;
  filled: boolean;
  down: boolean;
}) {
  const paint = { stroke: color, strokeWidth: 1.8, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <G transform={down ? 'scale(1,-1) translate(0,-24)' : undefined}>
        <Rect {...THUMB_CUFF} {...paint} fill={filled ? color : 'none'} />
        <Path d={THUMB_HAND} {...paint} fill={filled ? color : 'none'} />
      </G>
    </Svg>
  );
}

export function ThumbsUpIcon({ size = 24, color = '#fff', filled = false }: CircleIconProps) {
  return <Thumb size={size} color={color} filled={filled} down={false} />;
}

export function ThumbsDownIcon({ size = 24, color = '#fff', filled = false }: CircleIconProps) {
  return <Thumb size={size} color={color} filled={filled} down />;
}
