/**
 * Ads on web: there are none, and there cannot be.
 *
 * `react-native-google-mobile-ads` is a native module. Importing it under
 * react-native-web does not degrade gracefully — it throws — so this stub stands in and
 * Metro resolves it first, the same `.web` fork DateField and ProgressiveBlur already use.
 *
 * This is not a temporary gap. Web is where the app is developed and the loading screen
 * was designed; ads only ever appear in a native build on a device. A loading screen that
 * looked right only when an ad loaded would therefore be untestable in the place it is
 * actually worked on — which is the main reason the screen underneath is designed to stand
 * on its own rather than to frame an advertisement.
 */
export const adsSupported = false;

export function showLoadingAd(): Promise<'shown' | 'skipped'> {
  return Promise.resolve('skipped');
}

/** No consent form and no tracking prompt on web, because there is nothing to consent to. */
export function primeAds(): Promise<void> {
  return Promise.resolve();
}

/**
 * No consent was ever collected here, so there is nothing to withdraw and no row to draw.
 * Both halves are stubbed so `profile.tsx` can import them unconditionally.
 */
export function adPrivacyOptionsRequired(): Promise<boolean> {
  return Promise.resolve(false);
}

export function showAdPrivacyOptions(): Promise<void> {
  return Promise.resolve();
}
