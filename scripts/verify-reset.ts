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

async function signsIn(password: string): Promise<boolean> {
  const { error } = await asUser().auth.signInWithPassword({ email: EMAIL, password });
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
  console.log(`\nthrowaway account : ${EMAIL}\n`);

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
  } finally {
    await db.auth.admin.deleteUser(userId).catch(() => {});
    console.log('\n  cleaned up the throwaway account');
  }

  console.log(failures === 0 ? '\nAll checks passed.\n' : `\n${failures} check(s) FAILED.\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e: unknown) => {
  console.error(`\n${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
