import { useSyncExternalStore } from 'react';
import { Platform, useWindowDimensions } from 'react-native';

/**
 * Whether a screen should draw its desktop layout: web AND at least this wide.
 *
 * Web alone is not the test — a phone's browser is web too, and it gets the app exactly
 * as it looks on a phone. 1024 is an iPad in landscape and the narrowest laptop.
 */
export const DESKTOP_MIN_WIDTH = 1024;

export function useDesktop(): boolean {
  const { width } = useWindowDimensions();
  const hydrated = useHydrated();
  return Platform.OS === 'web' && hydrated && width >= DESKTOP_MIN_WIDTH;
}

const noSubscribe = () => () => {};

/**
 * False while React is hydrating the pre-rendered page, true from then on.
 *
 * ⚠ WITHOUT THIS, EVERY DESKTOP LOAD OF A SIGNED-IN PAGE THREW REACT ERROR #418. The static
 * export renders each route's HTML at build time, where there is no window, so it renders
 * the phone layout. The browser's first render then drew the desktop one — a different
 * tree — and React discarded the page and logged a hydration mismatch. Answering "not
 * desktop" for exactly the hydration pass makes the two agree; the very next render
 * switches. A screen mounted later in the session never sees the false.
 */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}

/** The widest the signed-in app's content runs. Wider windows get more margin, not wider rows. */
export const DESKTOP_CONTENT_MAX = 1200;

/** The top navigation that replaces the tab bar on desktop. */
export const DESKTOP_NAV_HEIGHT = 72;

/**
 * Side padding that centres a DESKTOP_CONTENT_MAX column, never less than 40.
 *
 * Returned as padding rather than applied as a max-width on a wrapper so that scrollers
 * can stay full width and carry it in their content — a ScrollView clips to its frame.
 */
export function desktopGutter(width: number): number {
  return Math.round(Math.max(40, (width - DESKTOP_CONTENT_MAX) / 2));
}
