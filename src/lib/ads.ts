import Constants from 'expo-constants';
import mobileAds, {
  AdEventType,
  AdsConsent,
  InterstitialAd,
  TestIds,
} from 'react-native-google-mobile-ads';

/**
 * The interstitial that runs while a quiz is being built. The app's only advertising.
 *
 * WHY A REAL INTERSTITIAL RATHER THAN AN AD DRAWN INTO OUR OWN SCREEN. Adam picked the
 * full-screen look, and AdMob has no full-screen INLINE unit — its banner sizes stop at
 * 300x250 and 160x600. The alternatives were a native ad we assemble from parts, or this:
 * the real product, presented by Google's SDK in its own window. It pays best and it is
 * exactly what his NYT Games reference is.
 *
 * The consequence, and it is the whole reason this file looks the way it does: **the SDK
 * owns the ad and its close button.** We cannot draw "Continue to picks" on top of one, so
 * dismissing the ad IS the continue. That is why this exposes a promise that resolves when
 * the ad closes rather than a component to render.
 *
 * NOTHING HERE RUNS ON WEB. `ads.web.ts` is a no-op stub and Metro resolves it first, the
 * same fork DateField and ProgressiveBlur already use. Do not import this file directly.
 */

/**
 * Whether an AdMob app id was compiled into the native build.
 *
 * DERIVED, never a hand-set flag: the Google SDK is initialised from an id baked into
 * Info.plist / AndroidManifest at build time by the config plugin, and initialising it
 * WITHOUT one crashes the app on launch. Reading the same plugin config the build read is
 * the only version of this check that cannot go stale.
 */
function configured(): boolean {
  const plugins = Constants.expoConfig?.plugins ?? [];
  for (const p of plugins) {
    if (!Array.isArray(p) || p[0] !== 'react-native-google-mobile-ads') continue;
    const opts = p[1] as { androidAppId?: string; iosAppId?: string } | undefined;
    return Boolean(opts?.androidAppId || opts?.iosAppId);
  }
  return false;
}

export const adsSupported = configured();

/**
 * TEST UNITS UNTIL ADAM'S OWN ARE IN. `TestIds` is the library's own platform-aware
 * constant, so nothing here hardcodes a Google id that could be transcribed wrong. Test
 * units always fill, which makes them the only way to see this working before an account
 * exists — and the only safe thing to point at, because requesting a REAL unit from a
 * development build is what gets an AdMob account suspended for invalid traffic.
 */
const UNIT_ID = __DEV__ ? TestIds.INTERSTITIAL : TestIds.INTERSTITIAL;

let started = false;

/**
 * Consent first, then the SDK. In that order and never the other way round: Adam is in
 * Italy and the first users are EU, so personalised ads need a consent form before any ad
 * is requested.
 *
 * A consent failure is deliberately NOT fatal. `canRequestAds` covers the case where the
 * user refused or the form could not load — the SDK then serves non-personalised ads,
 * which earn less and are still better than a loading screen that throws.
 */
async function start(): Promise<boolean> {
  if (started) return true;
  try {
    await AdsConsent.requestInfoUpdate();
    await AdsConsent.loadAndShowConsentFormIfRequired();
  } catch {
    // Fall through: the SDK still serves non-personalised ads where it is allowed to.
  }
  try {
    await mobileAds().initialize();
    started = true;
    return true;
  } catch {
    return false;
  }
}

/**
 * Load an interstitial and show it. Resolves when the ad is CLOSED, or immediately when
 * there is nothing to show.
 *
 * `'skipped'` is the ordinary case, not the error case — ad fill is never 100%, so a
 * screen that only works when an ad arrives is a screen that is broken most mornings. The
 * caller treats both outcomes the same way and simply carries on.
 *
 * The whole thing is bounded by `timeoutMs` because this sits between someone answering
 * five questions and seeing their movies. An ad that has not loaded by the time the picks
 * are ready has missed its window, and waiting longer for it would be spending the user's
 * evening to serve an impression.
 */
export function showLoadingAd(timeoutMs = 4000): Promise<'shown' | 'skipped'> {
  if (!adsSupported) return Promise.resolve('skipped');

  return new Promise<'shown' | 'skipped'>((resolve) => {
    let settled = false;
    const done = (r: 'shown' | 'skipped') => {
      if (settled) return;
      settled = true;
      resolve(r);
    };

    const timer = setTimeout(() => done('skipped'), timeoutMs);

    start().then((ok) => {
      if (!ok) {
        clearTimeout(timer);
        return done('skipped');
      }
      const ad = InterstitialAd.createForAdRequest(UNIT_ID);

      ad.addAdEventListener(AdEventType.LOADED, () => {
        // Past this point the ad owns the screen, so the load timeout must stop running —
        // otherwise it fires mid-ad and the app navigates out from under it.
        clearTimeout(timer);
        try {
          ad.show();
        } catch {
          done('skipped');
        }
      });
      ad.addAdEventListener(AdEventType.CLOSED, () => done('shown'));
      ad.addAdEventListener(AdEventType.ERROR, () => {
        clearTimeout(timer);
        done('skipped');
      });

      try {
        ad.load();
      } catch {
        clearTimeout(timer);
        done('skipped');
      }
    });
  });
}
