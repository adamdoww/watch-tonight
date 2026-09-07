import Svg, { Circle, Path, Rect } from 'react-native-svg';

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
 * Inlined as path data rather than loaded from the .svg, for the same reason MoonMark is:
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
