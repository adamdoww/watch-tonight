import * as AppleAuthentication from 'expo-apple-authentication';

import { supabase } from './supabase';

/**
 * Sign in with Apple. Required, not optional: offering Google without it is a guaranteed
 * App Store rejection for an app that creates accounts.
 *
 * WHY THE NATIVE FLOW AND NOT AN OAUTH HOP LIKE GOOGLE'S. Apple's own sheet is what iOS
 * users are shown by every other app — Face ID, no browser, no redirect — and it needs no
 * Services ID, no signing key and no `watchtonight://` entry in the redirect allow-list.
 * The OAuth route needs all three and looks worse. The only cost is that this is iOS-only,
 * which is fine: Sign in with Apple is an iOS requirement, not a web one.
 *
 * NO `.web.ts` FORK IS NEEDED HERE, unlike `ads.ts`. The package resolves its native
 * module optionally and substitutes a stub whose `isAvailableAsync()` answers false, so
 * importing this on web is harmless and the button simply never appears.
 */

/**
 * Whether this device can do it at all. False on web, on Android, and on iOS below 13.
 * Asked at runtime rather than assumed from `Platform.OS`, because the answer is the
 * operating system's to give.
 */
export async function isAppleAvailable(): Promise<boolean> {
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

/** The user backed out of Apple's sheet. Not a failure — same as dismissing Google's. */
export class AppleSignInCancelled extends Error {}

/**
 * ⚠ THE NAME COMES BACK EXACTLY ONCE, ON THE FIRST AUTHORISATION, AND NEVER AGAIN.
 *
 * Apple returns `fullName` only the very first time a given Apple ID authorises this app.
 * Every later sign-in returns null for it, and the identity token never carries it at all
 * — so a name not captured here is lost for good and the account is nameless forever.
 * Re-installing the app does not reset this; the user would have to revoke the app in iOS
 * Settings first. There is no second chance to get it right.
 *
 * So it is written straight onto `user_metadata.name`, which is where `country.tsx`
 * already looks when it writes the profile row:
 *
 *     meta.name ?? meta.full_name ?? email-prefix
 *
 * That is deliberate and it is the whole trick — the profile write needs no Apple branch,
 * and this file does no routing. Architecture rule 6 says a brand new account goes to the
 * setup questions via the gate's `SIGNED_IN` handling, NOT inside a provider. Apple
 * inherits that for free by doing nothing.
 */
export async function signInWithApple(): Promise<void> {
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      // Deliberately no `nonce`. Passing one means Apple embeds its hash in the token and
      // the verifier then needs the raw value; omitting it leaves no nonce claim to check,
      // which is what Supabase's native Apple path expects.
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') {
      throw new AppleSignInCancelled();
    }
    throw e;
  }

  if (!credential.identityToken) {
    throw new Error('Apple sign-in returned no identity token.');
  }

  const { error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: credential.identityToken,
  });
  if (error) throw new Error(error.message);

  // Now, and only now — the session has to exist before the user can be updated. A
  // returning user gets null here and keeps the name captured on their first run.
  const name = [credential.fullName?.givenName, credential.fullName?.familyName]
    .filter(Boolean)
    .join(' ')
    .trim();
  if (!name) return;

  // Awaited rather than fired and forgotten: the gate is already navigating to the setup
  // questions, and the profile row is written a few screens later from this exact field.
  // A failure here is not worth throwing over — they are signed in, and the fallback is a
  // name derived from their email rather than a dead end.
  const { error: nameError } = await supabase.auth.updateUser({ data: { name } });
  if (nameError) console.warn('Apple sign-in: could not store the name —', nameError.message);
}
