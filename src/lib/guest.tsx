import type { User } from '@supabase/supabase-js';
import { useEffect } from 'react';

import { isGuestUser, useAuth } from './auth';
import { env } from './env';
import { addService, createProfile, currentServices } from './onboarding';
import { supabase } from './supabase';

/**
 * Guests: using the app without an account, and turning into an account later.
 *
 * WHY THIS EXISTS. The App Store rejected build 1.0.0 (3) under guideline 5.1.1(v) on
 * 2026-09-22 — "the app requires users to register before accessing non-account based
 * features, such as the questions". The quiz and the picks are not account based, so they
 * cannot sit behind an email address.
 *
 * WHAT A GUEST IS. A Supabase ANONYMOUS user: a genuine `auth.users` row with a genuine
 * JWT, holding the ordinary `authenticated` role, created by one tap and carrying no
 * personal information whatsoever. Nothing downstream needed changing to accept one — RLS,
 * the quiz Edge Function's trust boundary and suggest_candidates() all key on a user id
 * and do not care how it was obtained.
 *
 * WHY NOT A DEVICE-LOCAL GUEST WITH NO SESSION AT ALL. The catalog tables are readable
 * `to authenticated`, so a guest with no session cannot even load the services picker.
 * Opening them to `anon` would hand the whole MOTN catalog to anyone holding the
 * publishable key — which ships in the bundle of a public repo, and which we are licensed
 * to display, not redistribute.
 *
 * WHAT A GUEST CANNOT DO. Write a library. That is Adam's boundary and the one the App
 * Store answer rests on: everything gated is saved state that changes future picks. It is
 * enforced by the policies in 20260922120000_guest_accounts.sql, not only by the UI.
 */

/** One tap. The session persists like any other, so this runs once per install. */
export async function continueAsGuest(): Promise<void> {
  const { error } = await supabase.auth.signInAnonymously();
  if (error) throw new Error(error.message);
}

/**
 * What a guest has that is worth keeping when they make an account: where they watch and
 * what they subscribe to. Nothing else exists — the library is the account boundary.
 *
 * Captured BEFORE the new sign-in, because signing in replaces the session and the guest's
 * token is the only thing that can authorise deleting the guest afterwards.
 */
type Carry = {
  userId: string;
  token: string;
  countryCode: string | null;
  serviceIds: string[];
  /**
   * The screen they set off from, so they can be put back on it.
   *
   * A guest who taps Watch tonight has three picks on screen that cost a real AI call to
   * produce, and the account screens are PUSHED on top of them rather than replacing them.
   * Sending them to the home tab afterwards would throw that set away and make them sit
   * through the quiz again to get back to the movie they were trying to save.
   */
  origin: string | null;
};

let carry: Carry | null = null;
let running = false;

/**
 * True from the moment a guest sets off to make an account until the account is finished.
 *
 * The routing gate reads this. Without it, the new account arrives with no profile row,
 * which is exactly the signal architecture rule 6 uses to mean "brand new account, send
 * them to the setup questions" — so a converting guest would be marched back through the
 * country and services screens they already answered.
 */
export const conversionPending = (): boolean => carry !== null;

/** Where they set off from. Read BEFORE anything async, since finishing clears the carry. */
export const conversionOrigin = (): string | null => carry?.origin ?? null;

/** Called when a guest sets off to make an account. Reads what they have while they still have it. */
export async function beginConversion(user: User, origin?: string): Promise<void> {
  const { data: session } = await supabase.auth.getSession();
  const token = session.session?.access_token;
  if (!token) return; // No session to carry anything from. Let them sign up as anyone would.

  const { data: profile } = await supabase
    .from('profile')
    .select('country_code')
    .eq('id', user.id)
    .maybeSingle();

  carry = {
    userId: user.id,
    token,
    countryCode: (profile?.country_code as string | undefined) ?? null,
    serviceIds: await currentServices(user.id).catch(() => []),
    origin: origin ?? null,
  };
}

/** They backed out. Drop it rather than leaving the gate suppressed. */
export function abandonConversion(): void {
  if (!running) carry = null;
}

/**
 * Finishes the job once a real account exists.
 *
 * ⚠ IT HANDLES BOTH SHAPES ON PURPOSE, and the id comparison is the whole reason.
 * `updateUser({ email, password })` — the documented way to make an anonymous user
 * permanent — converts the SAME user in place, so there is nothing to copy and nothing to
 * delete. Signing in with Google or Apple produces a DIFFERENT user, because Supabase has
 * no way to link a native id-token identity onto an existing one. Both arrive here, and
 * which happened is read off the id rather than assumed from the provider.
 *
 * The different-id path deliberately reuses `delete-account` rather than adding a second
 * function that can delete users: it already verifies the token it is handed, takes the id
 * from that token and never from a body, and it is the one path in this app proven to
 * clear every cascade.
 */
export async function completeConversion(user: User): Promise<void> {
  if (!carry || running) return;
  running = true;
  const c = carry;

  try {
    if (user.id === c.userId) {
      await fillIdentity(user);
      return;
    }

    // A different account. If it is brand new it inherits what the guest set up; if it
    // already existed, ITS OWN settings win — overwriting someone's real country and
    // services with a throwaway guest session's would be a bug they could not undo.
    const { data: existing } = await supabase
      .from('profile')
      .select('id')
      .eq('id', user.id)
      .maybeSingle();

    if (!existing && c.countryCode) {
      await createProfile({
        userId: user.id,
        name: displayName(user),
        email: user.email ?? '',
        countryCode: c.countryCode,
      });
      for (const id of c.serviceIds) await addService(user.id, id);
    }

    await deleteGuest(c.token);
  } finally {
    carry = null;
    running = false;
  }
}

/**
 * The in-place path leaves a profile row that still has no name and no email on it,
 * because it was written when there was nobody to name. Fill it in now.
 */
async function fillIdentity(user: User): Promise<void> {
  const { data: row } = await supabase
    .from('profile')
    .select('name, email')
    .eq('id', user.id)
    .maybeSingle();
  if (!row || (row.name && row.email)) return;

  await supabase
    .from('profile')
    .update({ name: row.name ?? displayName(user), email: row.email ?? user.email ?? null })
    .eq('id', user.id);
}

const displayName = (user: User): string => {
  const meta = user.user_metadata as { name?: string; full_name?: string };
  return meta.name ?? meta.full_name ?? (user.email ?? '').split('@')[0];
};

/**
 * Removes the guest they used to be.
 *
 * A plain fetch rather than `functions.invoke`, because invoke signs the request with the
 * CURRENT session — which by now is the new account, and this would delete that instead.
 * The guest's own token is what authorises removing the guest.
 *
 * A failure here is swallowed deliberately. The account exists and carries everything it
 * should; all that survives is an empty anonymous row, which the guest purge sweeps up
 * anyway. Throwing would fail a conversion that has already succeeded.
 */
async function deleteGuest(token: string): Promise<void> {
  try {
    await fetch(`${env.supabaseUrl}/functions/v1/delete-account`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: env.supabasePublishableKey,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
  } catch (e) {
    console.warn('guest conversion: could not remove the guest account —', e);
  }
}

/**
 * Makes a guest permanent with an email and password, in place.
 *
 * ⚠ `updateUser`, NOT `signUp`. This is what Supabase documents for the job, and it keeps
 * the SAME user id — so the country, the services and every quiz session they have already
 * run stay exactly where they are, with nothing to copy and no second account to clean up.
 * What `signUp` does when an anonymous session is already active is undocumented, and this
 * is not the place to find out.
 *
 * It relies on email confirmations being OFF for this project (`mailer_autoconfirm` is
 * true), which is what makes one call enough: with confirmations on, the address would not
 * attach until the user clicked a link, and the password would be set on an account that
 * still had no email.
 */
export async function upgradeGuestWithEmail(
  email: string,
  password: string,
  name: string,
): Promise<void> {
  const { error } = await supabase.auth.updateUser({ email, password, data: { name } });
  if (error) throw new Error(error.message);

  /*
   * ⚠ THE NEW TOKEN IS NOT OPTIONAL, and forgetting it produces a bug nobody would look
   * for. `updateUser` returns an updated USER — is_anonymous is false on it immediately —
   * but the access token in hand still carries `is_anonymous: true` until it is reissued,
   * and the access token is what the RLS policies read. So the app would believe the
   * account was made while the database still refused every library write, for up to an
   * hour, until the token happened to refresh on its own.
   */
  const { error: refreshError } = await supabase.auth.refreshSession();
  if (refreshError) throw new Error(refreshError.message);
}

/**
 * Watches for the account a converting guest just made, and finishes the job.
 *
 * Mounted beside the routing gate rather than inside any one screen, for the same reason
 * architecture rule 6 lives there: email, Google and Apple all land here, and an OAuth hop
 * returns to whatever screen it likes. A provider that had to remember to call this would
 * eventually be added without it.
 */
export function GuestConversion() {
  const { session, refresh, clearJustSignedIn } = useAuth();
  const user = session?.user ?? null;

  useEffect(() => {
    if (!conversionPending() || !user || isGuestUser(user)) return;
    void (async () => {
      await completeConversion(user);
      await refresh();
      clearJustSignedIn();
    })();
  }, [user, refresh, clearJustSignedIn]);

  return null;
}
