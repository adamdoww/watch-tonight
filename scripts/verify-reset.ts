/**
 * The signed-out password reset, end to end against the LIVE project.
 *
 *   npm run verify:reset
 *
 * Proves the exact sequence `src/app/reset-password.tsx` performs, in the same order and
 * with the same client keys, without needing an inbox:
 *
 *   1. the recovery link Supabase mints actually redirects to `watchtonight://`, rather
 *      than silently falling back to SITE_URL because the allow-list is wrong
 *   2. the tokens really do arrive in the URL FRAGMENT, which is the shape the screen
 *      parses — a change to the query string instead would break it silently
 *   3. `setSession` on those tokens produces a usable session for the right user
 *   4. `updateUser({ password })` on that session actually changes the password
 *   5. the NEW password signs in and the OLD one is refused — the half that proves the
 *      reset did something rather than appearing to
 *   6. the link cannot be replayed once used
 *
 * WHAT THIS DOES NOT COVER: the email itself. `admin.generateLink` mints the same link the
 * mailer would send but does not send it, which is deliberate — the addresses here are not
 * real, and Supabase's built-in SMTP is rate limited to a handful an hour. Seeing the mail
 * arrive is a manual check on a real address.
 *
 * Self-cleaning even on failure. Costs nothing: no AI call, no Movie of the Night request.
 */
import { createClient } from '@supabase/supabase-js';

import { db } from './lib/db';
import { serverEnv } from './lib/env';

if (!process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
  console.error('Missing EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY — needed to act as a user.');
  process.exit(1);
}
const PUBLISHABLE = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** What `Linking.createURL('/reset-password')` produces in the app. */
const REDIRECT = 'watchtonight://reset-password';

const EMAIL = `reset-${Date.now()}@watchtonight.local`;
const OLD_PASSWORD = `wt-old-${Math.random().toString(36).slice(2)}`;
const NEW_PASSWORD = `wt-new-${Math.random().toString(36).slice(2)}`;

/**
 * A SECOND account, signed in on the same client before the recovery link is read.
 *
 * This exists because of a real bug found on a device on 2026-09-15: the screen asked
 * `getSession()` first and treated any session it found as proof the link had been read,
 * so a reset link opened on a phone that was already signed in set the WRONG account's
 * password — silently, and with the screen reporting success.
 */
const BYSTANDER = `bystander-${Date.now()}@watchtonight.local`;
const BYSTANDER_PASSWORD = `wt-by-${Math.random().toString(36).slice(2)}`;
const RESET_AGAIN = `wt-again-${Math.random().toString(36).slice(2)}`;

let failures = 0;
function check(label: string, ok: boolean, detail = '') {
  console.log(`${ok ? '  ok  ' : '  FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`);
  if (!ok) failures++;
}

/** A client with the app's own key. Never the service role — that would prove nothing. */
const asUser = () =>
  createClient(serverEnv.supabaseUrl, PUBLISHABLE, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

async function signsIn(password: string, email = EMAIL): Promise<boolean> {
  const { error } = await asUser().auth.signInWithPassword({ email, password });
  return !error;
}

async function main() {
  const { data: created, error: createError } = await db.auth.admin.createUser({
    email: EMAIL,
    password: OLD_PASSWORD,
    email_confirm: true,
  });
  if (createError || !created.user) throw new Error(`creating user: ${createError?.message}`);
  const userId = created.user.id;

  const { data: other, error: otherError } = await db.auth.admin.createUser({
    email: BYSTANDER,
    password: BYSTANDER_PASSWORD,
    email_confirm: true,
  });
  if (otherError || !other.user) throw new Error(`creating bystander: ${otherError?.message}`);
  const bystanderId = other.user.id;

  console.log(`\nthrowaway account : ${EMAIL}`);
  console.log(`bystander account : ${BYSTANDER}\n`);

  try {
    check('the old password signs in to begin with', await signsIn(OLD_PASSWORD));

    // ---- 1. The link, and where it actually goes ------------------------------------
    const { data: link, error: linkError } = await db.auth.admin.generateLink({
      type: 'recovery',
      email: EMAIL,
      options: { redirectTo: REDIRECT },
    });
    if (linkError || !link) throw new Error(`generateLink: ${linkError?.message}`);

    const followed = await fetch(link.properties.action_link, { redirect: 'manual' });
    const location = followed.headers.get('location') ?? '';
    check(
      'the recovery link redirects into the app',
      location.startsWith(REDIRECT),
      location.split('#')[0] || '(no redirect)',
    );

    // ---- 2. Tokens in the FRAGMENT, which is what the screen parses -----------------
    const [base, fragment = ''] = location.split('#');
    const params = new URLSearchParams(fragment);
    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');
    check('tokens arrive in the fragment, not the query string', !!accessToken && !!refreshToken);
    check(
      'nothing sensitive is in the query string',
      !base.includes('access_token'),
      base.split('?')[1] ?? 'no query string',
    );
    check('it is flagged as a recovery', params.get('type') === 'recovery', String(params.get('type')));
    if (!accessToken || !refreshToken) throw new Error('no tokens to continue with');

    // ---- 3. setSession, exactly as reset-password.tsx does --------------------------
    const client = asUser();
    const { data: session, error: sessionError } = await client.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    check('setSession accepts them', !sessionError, sessionError?.message ?? '');
    check('the session belongs to the right account', session?.user?.id === userId);

    // ---- 4/5. The password really changes ------------------------------------------
    const { error: updateError } = await client.auth.updateUser({ password: NEW_PASSWORD });
    check('updateUser sets the new password', !updateError, updateError?.message ?? '');

    check('the NEW password signs in', await signsIn(NEW_PASSWORD));
    check('the OLD password is refused', !(await signsIn(OLD_PASSWORD)));

    // ---- 6. One use only ------------------------------------------------------------
    const replayed = await fetch(link.properties.action_link, { redirect: 'manual' });
    const replayLocation = replayed.headers.get('location') ?? '';
    const replayParams = new URLSearchParams(replayLocation.split('#')[1] ?? '');
    check(
      'the link cannot be used twice',
      !replayParams.get('access_token'),
      replayParams.get('error_description') ?? 'no error given',
    );
    // ---- 7. A SESSION ALREADY ON THE DEVICE MUST NOT ABSORB THE RESET --------------
    // The regression guard for the 09-15 device bug. A client signed in as the bystander
    // reads a recovery link belonging to someone else; the link must win, and the
    // bystander must come out untouched.
    //
    // ⚠ WHAT THIS DOES AND DOES NOT COVER. It asserts the contract at the API level —
    // that a recovery token replaces a live session and that `updateUser` then lands on
    // the account the link was for. It cannot see the ORDER the screen does its checks
    // in, which is what actually broke; that is guarded by the comment in
    // `reset-password.tsx`. If this ever fails, the fix is not this file.
    const occupied = asUser();
    const { error: bystanderError } = await occupied.auth.signInWithPassword({
      email: BYSTANDER,
      password: BYSTANDER_PASSWORD,
    });
    check('a bystander is signed in on the client', !bystanderError, bystanderError?.message ?? '');

    const { data: link2, error: link2Error } = await db.auth.admin.generateLink({
      type: 'recovery',
      email: EMAIL,
      options: { redirectTo: REDIRECT },
    });
    if (link2Error || !link2) throw new Error(`generateLink (second): ${link2Error?.message}`);
    const followed2 = await fetch(link2.properties.action_link, { redirect: 'manual' });
    const frag2 = new URLSearchParams((followed2.headers.get('location') ?? '').split('#')[1] ?? '');

    await occupied.auth.setSession({
      access_token: frag2.get('access_token') ?? '',
      refresh_token: frag2.get('refresh_token') ?? '',
    });
    const { data: who } = await occupied.auth.getUser();
    check(
      'the recovery token takes over the live session',
      who?.user?.id === userId,
      who?.user?.email ?? 'nobody',
    );

    const { error: reError } = await occupied.auth.updateUser({ password: RESET_AGAIN });
    check('updateUser writes to the link owner', !reError, reError?.message ?? '');
    check('the link owner has the new password', await signsIn(RESET_AGAIN));
    check(
      'THE BYSTANDER IS UNTOUCHED',
      await signsIn(BYSTANDER_PASSWORD, BYSTANDER),
      'its password still works',
    );
  } finally {
    await db.auth.admin.deleteUser(bystanderId).catch(() => {});
    await db.auth.admin.deleteUser(userId).catch(() => {});
    console.log('\n  cleaned up both throwaway accounts');
  }

  console.log(failures === 0 ? '\nAll checks passed.\n' : `\n${failures} check(s) FAILED.\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e: unknown) => {
  console.error(`\n${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
