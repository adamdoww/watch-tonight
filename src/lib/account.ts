/**
 * The account itself: deleting it, changing its password, and moving it to another
 * country. Everything the Profile screen does that is not simply reading the profile row.
 *
 * These are deliberately plain functions rather than a hook or a context. Each one is a
 * single user action with a single outcome, and the screen already has `useAuth()` for
 * the state.
 */
import * as Linking from 'expo-linking';

import { functionErrorReason } from './edge';
import { servicesFor } from './onboarding';
import { supabase } from './supabase';

/**
 * Deletes the account and everything hanging off it, then clears the local session.
 *
 * The clearing is not tidiness — it is required, and skipping it produces the exact bug
 * that has already bitten this project once. Supabase keeps the session in storage and a
 * token for a DELETED user still looks valid locally: it has not expired, so the app
 * believes it is signed in and the routing gate lets it through. Every call then 401s at
 * getUser() and the app looks broken rather than signed out.
 *
 * `scope: 'local'` because the server-side session is already gone with the user — asking
 * the auth server to revoke it would 401 and throw on the way out, after the account has
 * genuinely been deleted. There is nothing left to revoke; only storage to empty.
 */
export async function deleteAccount(): Promise<void> {
  const { error } = await supabase.functions.invoke('delete-account', { body: {} });
  if (error) {
    const why = await functionErrorReason(error);
    throw new Error(why ?? 'Could not delete your account. Check your connection.');
  }
  await supabase.auth.signOut({ scope: 'local' });
}

/**
 * Sends the "set a new password" email.
 *
 * Only meaningful for a password account. A Google user has no password to reset, and
 * Supabase answers this call identically either way — it never reveals whether an address
 * exists, which is correct for a signed-out screen and misleading on a signed-in one. The
 * Profile screen should therefore ask `lookupAuthMethod` and not offer this to a Google
 * account at all, rather than offering it and sending an email that leads nowhere.
 */
export async function sendPasswordReset(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: Linking.createURL('/reset-password'),
  });
  if (error) throw new Error(error.message);
}

/** Sets a new password for the signed-in user. */
export async function updatePassword(password: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new Error(error.message);
}

/**
 * Moves the account to another country, and prunes any service that country does not
 * carry.
 *
 * WHY THE PRUNE. `user_service` rows are just ids with no country on them, and
 * availability is queried per country — so a service the new country does not carry stops
 * matching anything at all. Left in place it would show on the Tonight screen with a count
 * of zero, which reads as the app being broken rather than as a service that moved out of
 * range. Adam's call: keep what exists in the new country, drop what does not, and say
 * which went.
 *
 * The library is deliberately left alone. `user_movie` and `user_suppression` are records
 * of what this person has watched and turned down, which travel with them; availability is
 * re-derived per country on every query, so nothing there goes stale.
 *
 * Returns the names of the services that were dropped, so the screen can name them. An
 * empty array means nothing was lost — which is the common case, since the catalog carries
 * the six global services.
 */
export async function changeCountry(userId: string, countryCode: string): Promise<string[]> {
  const { error } = await supabase
    .from('profile')
    .update({ country_code: countryCode })
    .eq('id', userId);
  if (error) throw new Error(error.message);

  const offered = await servicesFor(countryCode);
  const allowed = new Set(offered.map((s) => s.id));

  const { data: mine, error: readError } = await supabase
    .from('user_service')
    .select('service_id, service:service_id(name)')
    .eq('user_id', userId);
  if (readError) throw new Error(readError.message);

  const doomed = (mine ?? [])
    .map((r) => ({
      id: r.service_id as string,
      name: (r.service as unknown as { name: string } | null)?.name ?? (r.service_id as string),
    }))
    .filter((s) => !allowed.has(s.id));

  if (doomed.length === 0) return [];

  const { error: deleteError } = await supabase
    .from('user_service')
    .delete()
    .eq('user_id', userId)
    .in(
      'service_id',
      doomed.map((s) => s.id),
    );
  if (deleteError) throw new Error(deleteError.message);

  return doomed.map((s) => s.name);
}
