import Constants from 'expo-constants';
import { requestTrackingPermissionsAsync } from 'expo-tracking-transparency';
import { Platform } from 'react-native';
import mobileAds, {
  AdEventType,
  AdsConsent,
  AdsConsentPrivacyOptionsRequirementStatus,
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
 *
 * iOS carries Adam's real app id (`~3559947928`, AdMob account `pub-3961424000145461`).
 *
 * ⚠ `androidAppId` IS STILL GOOGLE'S PUBLIC SAMPLE ID (`ca-app-pub-3940256099942544`).
 * There is no Android app in the AdMob account, and the plugin must write SOME id or the
 * Google SDK crashes the app on launch. It is harmless while nothing ships for Android —
 * `UNIT_ID` below keeps Android on `TestIds` — but it must be replaced before any Play
 * Store build, together with the Android half of `UNIT_ID`.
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
 * Every failure in this file used to be swallowed in silence, and on 2026-09-13 that cost
 * an evening: the consent form would not open, no ad would serve, and there was nothing
 * anywhere — no message, no log — to say which of four steps had failed or why.
 *
 * ⚠ THIS IS NOT DEBUG CRUFT AND SHOULD NOT BE REMOVED. Ad setup is four sequential calls
 * into an SDK we do not control, every one of which is allowed to fail without stopping
 * the app, so a silent catch here means a permanently undiagnosable bug. The rest of this
 * codebase already holds the line that a failed write surfaces rather than vanishes; this
 * file was the exception.
 *
 * `console.warn` rather than a toast on purpose: none of these failures is the user's
 * problem, and every one of them is ours. Read it in Console.app with the device
 * connected, filtered by PROCESS `WatchTonight` — filtering by text drowns in system
 * noise. The `[ads]` prefix is there to be searched for.
 */
function adsLog(stage: string, e?: unknown): void {
  const detail = e instanceof Error ? e.message : e ? String(e) : '';
  console.warn(`[ads] ${stage}${detail ? `: ${detail}` : ''}`);
}

/**
 * The interstitial ad unit: test ads in development, Adam's real unit in a release build.
 *
 * ⚠ ONLY iOS HAS A REAL UNIT, and `Platform.select` is not decoration. An AdMob ad unit id
 * belongs to the app it was created under, so requesting the iOS unit from an Android build
 * asks for inventory that does not exist and fails SILENTLY — no ad, no error. Android
 * stays on `TestIds` until an Android app exists in the AdMob account; at that point this
 * is one line, and `androidAppId` in `app.json` is the other.
 *
 * ⚠ `__DEV__` IS FALSE IN A RELEASE BUILD, INCLUDING ON ADAM'S OWN PHONE — which is how
 * this app is tested. So the real unit is live during device testing, and `TEST_DEVICES`
 * below is what keeps that from being invalid traffic.
 */
const UNIT_ID = __DEV__
  ? TestIds.INTERSTITIAL
  : Platform.select({
      ios: 'ca-app-pub-3961424000145461/1280917292',
      default: TestIds.INTERSTITIAL,
    });

/**
 * Devices served TEST ads even from a release build.
 *
 * ⚠ NOT OPTIONAL NOW THAT `UNIT_ID` IS REAL. A Release build on a physical device is how
 * this app gets tested, and every such run would otherwise request genuine ads against our
 * own inventory. Google treats publisher-generated impressions as invalid traffic, and the
 * remedy is account suspension rather than a warning.
 *
 * To fill it, run the app and take the id out of the SDK's own console line:
 *   "To get test ads on this device, set ... testDeviceIdentifiers = @[ @\"<hex>\" ]"
 */
const TEST_DEVICES: string[] = [];

let started = false;

/**
 * Consent, ATT and SDK start-up, done ONCE and AHEAD OF TIME.
 *
 * ⚠ THIS EXISTS BECAUSE THE FIRST RUN HAD NO AD IN IT. Everything below used to happen
 * inside `showLoadingAd`'s four-second budget, so on a brand new install the GDPR consent
 * form and Apple's tracking prompt both appeared during the quiz wait, the user read and
 * answered two dialogs, the budget expired, and the loading screen moved on to the picks
 * having never requested an ad. Observed on the device, 2026-09-08 — not theorised.
 *
 * It is also simply the wrong moment to ask. Two system dialogs land at the point of
 * highest anticipation, between answering five questions and seeing the movies, which is
 * the one moment in the app that should not be interrupted by paperwork.
 *
 * So this is called from the app shell instead, and by the time a quiz runs the SDK is
 * already up and the four seconds are spent on the ad itself.
 *
 * Safe to call on every launch: `requestInfoUpdate` is a no-op while consent is current,
 * iOS shows its tracking prompt at most once ever, and `started` short-circuits the rest.
 */
export async function primeAds(): Promise<void> {
  if (!adsSupported) return;
  if (await start()) preload();
}

/**
 * Whether this user must be offered a way to CHANGE their consent, and the form that does
 * it. AdMob calls this pair "the revocation link" and its publish dialog will not let a
 * consent message go live without reminding you to add one.
 *
 * ⚠ IT IS A GDPR OBLIGATION, NOT A FEATURE. Consent that cannot be withdrawn is not
 * consent, so someone who agreed once has to be able to change their mind later, from
 * somewhere they can always reach. Google decides per user whether it applies, so outside
 * the EEA/UK this answers false and the Profile row simply never appears — which is why
 * the requirement is READ rather than hard-coded to a country list.
 *
 * Read it AFTER `primeAds()`: `requestInfoUpdate` is what populates the status, and asking
 * first returns UNKNOWN.
 */
export async function adPrivacyOptionsRequired(): Promise<boolean> {
  if (!adsSupported) return false;
  try {
    const info = await AdsConsent.getConsentInfo();
    return (
      info.privacyOptionsRequirementStatus ===
      AdsConsentPrivacyOptionsRequirementStatus.REQUIRED
    );
  } catch {
    // A failed read hides the row. A settings row that opens nothing is worse than one
    // that is absent, and this runs on every visit to the Profile tab.
    return false;
  }
}

/**
 * Presents Google's own consent-withdrawal form. The SDK owns and draws it, exactly as it
 * owns the ad — there is nothing for us to lay out, and the promise settles when it closes.
 */
export async function showAdPrivacyOptions(): Promise<void> {
  try {
    await AdsConsent.showPrivacyOptionsForm();
  } catch (e) {
    // Re-thrown so the Profile row still shows its message, but logged first — the screen
    // only ever says "could not open", which is true and useless.
    adsLog('privacy options form failed', e);
    throw e;
  }
}

/**
 * One interstitial, fetched ahead of time and parked until a quiz needs it.
 *
 * WHY PRELOAD AT ALL. `showLoadingAd` can only wait four seconds — it sits between the
 * last question and the picks — and a cold fetch does not reliably finish inside that. So
 * the ad was losing its own race: either it missed the window and nothing showed, or it
 * arrived late and had to be thrown away. Fetching it while the user is on the Tonight
 * screen costs them nothing and makes the ad ready the instant it is wanted.
 *
 * ⚠ INTERSTITIALS GO STALE. Google's own guidance is that a loaded ad is good for about
 * an hour, so a preloaded one is discarded past `MAX_AGE_MS` rather than shown — a stale
 * ad can fail to present and would spend the window doing it.
 */
const MAX_AGE_MS = 50 * 60 * 1000;
let parked: { ad: InterstitialAd; at: number } | null = null;
let parking = false;

function preload(): void {
  if (!adsSupported || parking || parked) return;
  parking = true;
  const ad = InterstitialAd.createForAdRequest(UNIT_ID);
  ad.addAdEventListener(AdEventType.LOADED, () => {
    parked = { ad, at: Date.now() };
    parking = false;
  });
  // A failed preload is silent and not retried here: the next quiz falls back to loading
  // one inline, which is the behaviour this whole mechanism is an optimisation over.
  ad.addAdEventListener(AdEventType.ERROR, (e) => {
    // The commonest real-world value here is "no-fill", which is ordinary. Anything else
    // — especially an invalid-request or app-not-linked error — is a configuration fault
    // and the only place it is ever visible.
    adsLog('preload error', e);
    parking = false;
  });
  ad.addAdEventListener(AdEventType.LOADED, () => adsLog('preload loaded'));
  try {
    ad.load();
    adsLog(`preload requested unit=${UNIT_ID}`);
  } catch (e) {
    adsLog('preload threw', e);
    parking = false;
  }
}

/** Hands over the parked ad if there is a fresh one, and always empties the slot. */
function takePreloaded(): InterstitialAd | null {
  const held = parked;
  parked = null;
  if (!held) return null;
  if (Date.now() - held.at > MAX_AGE_MS) {
    preload();
    return null;
  }
  return held.ad;
}

/**
 * ⚠ SHARED, NOT RE-ENTRANT. Two paths reach this now — `primeAds` on app-shell mount and
 * `showLoadingAd` as a fallback — and without the in-flight promise a quiz started while
 * priming was still showing the consent form would run the WHOLE sequence a second time,
 * including a duplicate consent prompt. Returning the same promise makes the second caller
 * wait for the first rather than race it.
 */
let starting: Promise<boolean> | null = null;

function start(): Promise<boolean> {
  if (started) return Promise.resolve(true);
  starting ??= run().finally(() => {
    starting = null;
  });
  return starting;
}

/**
 * Consent first, then the SDK. In that order and never the other way round: Adam is in
 * Italy and the first users are EU, so personalised ads need a consent form before any ad
 * is requested.
 *
 * A consent failure is deliberately NOT fatal. `canRequestAds` covers the case where the
 * user refused or the form could not load — the SDK then serves non-personalised ads,
 * which earn less and are still better than a loading screen that throws.
 */
async function run(): Promise<boolean> {
  try {
    await AdsConsent.requestInfoUpdate();
    const info = await AdsConsent.getConsentInfo();
    adsLog(
      `consent status=${info.status} canRequestAds=${info.canRequestAds} ` +
        `privacyOptions=${info.privacyOptionsRequirementStatus}`,
    );
    await AdsConsent.loadAndShowConsentFormIfRequired();
  } catch (e) {
    // Fall through: the SDK still serves non-personalised ads where it is allowed to.
    // But SAY SO — a failure here is why the privacy-options form later refuses to open,
    // since that form can only present what this call loaded.
    adsLog('consent failed', e);
  }

  /**
   * Apple's App Tracking Transparency prompt, and it has to come BEFORE the SDK starts:
   * touching the IDFA without having asked is a rejection, and the answer has to be on
   * record by the time Google's SDK looks for it.
   *
   * GDPR consent runs first, above, because that is Google's documented order — the UMP
   * form is the one that explains what is being asked before iOS shows its own one-line
   * dialog.
   *
   * Note where this sits: `showLoadingAd` returns early when `adsSupported` is false, so
   * nothing here runs at all until an AdMob app id is compiled into the build. That is
   * deliberate — an app that prompts about tracking while doing none is both a bad first
   * impression and a thing Apple can reasonably ask about.
   *
   * A refusal is NOT a failure. It means non-personalised ads, which earn less and are
   * still an ad; the only wrong move would be treating "no" as a reason not to continue.
   */
  try {
    const { status } = await requestTrackingPermissionsAsync();
    adsLog(`att status=${status}`);
  } catch (e) {
    // Not available on this platform, or already answered. Either way, carry on.
    adsLog('att failed', e);
  }

  try {
    // Before initialize(), per Google: the configuration has to be in place before the SDK
    // makes its first request, or the first ad of the session ignores it.
    await mobileAds().setRequestConfiguration({ testDeviceIdentifiers: TEST_DEVICES });
    await mobileAds().initialize();
    started = true;
    adsLog(`initialised, testDevices=${TEST_DEVICES.length}`);
    return true;
  } catch (e) {
    adsLog('initialize failed', e);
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

    /**
     * ⚠ THIS BOUNDS THE **LOAD**, NOT THE AD. Once an ad is on screen nothing here may
     * fire, or the loading screen leaves while Google's window is still up.
     */
    const timer = setTimeout(() => done('skipped'), timeoutMs);

    start().then((ok) => {
      if (!ok) {
        clearTimeout(timer);
        return done('skipped');
      }
      const ad = takePreloaded() ?? InterstitialAd.createForAdRequest(UNIT_ID);

      ad.addAdEventListener(AdEventType.LOADED, () => {
        /**
         * ⚠ THE GUARD THAT STOPS A USER BEING TRAPPED IN AN AD. Do not remove it.
         *
         * If the load overran `timeoutMs`, this promise has ALREADY resolved 'skipped' and
         * the loading screen has stopped waiting. Showing now puts a full-screen ad over a
         * screen that is on its way to /picks — and when the picks land the app navigates
         * out from underneath Google's window, which detaches the ad's presenting
         * controller. What the user sees is an ad whose close button draws but does
         * nothing, with no way out but killing the app. Adam hit exactly this on the
         * device, 2026-09-08.
         *
         * `settled` used to guard only `resolve`, so the ad still presented after the
         * window had closed. It has to guard the presentation too.
         */
        if (settled) return;
        clearTimeout(timer);
        try {
          ad.show();
        } catch {
          done('skipped');
        }
      });
      ad.addAdEventListener(AdEventType.CLOSED, () => {
        done('shown');
        // Line up the next one straight away, while the app is idle on the picks screen.
        preload();
      });
      ad.addAdEventListener(AdEventType.ERROR, () => {
        clearTimeout(timer);
        done('skipped');
      });

      // A preloaded ad has already fired LOADED, so it will never fire it again — show it
      // directly rather than waiting for an event that cannot arrive.
      if (ad.loaded) {
        clearTimeout(timer);
        try {
          ad.show();
        } catch {
          done('skipped');
        }
        return;
      }

      try {
        ad.load();
      } catch {
        clearTimeout(timer);
        done('skipped');
      }
    });
  });
}
