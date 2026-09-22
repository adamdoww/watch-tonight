/**
 * Guests, end to end against the LIVE project.
 *
 *   npm run verify:guest            # free — no AI call, no Movie of the Night request
 *   npm run verify:guest -- --quiz  # also runs one real quiz as a guest (~$0.0065)
 *
 * This exists because of App Store rejection 5.1.1(v) on 2026-09-22: the quiz is not an
 * account feature and cannot sit behind an email address. A guest is a Supabase anonymous
 * user, and the whole claim this rests on is that such a user can do everything the quiz
 * needs and nothing the library needs. That is not a claim to make by reading code.
 *
 * It proves, with the app's own publishable key and never the service role:
 *
 *   1. an anonymous sign-in produces a session, and the JWT carries is_anonymous
 *   2. a guest can read the catalog — without which the services picker is a dead screen
 *   3. a guest can write a profile with NO name and NO email, and so can a SECOND guest
 *      (the case a unique index on profile.email would reject if '' were stored)
 *   4. a guest can choose services and reach real candidates through suggest_candidates
 *   5. a guest CANNOT write the library, by either route into it
 *   6. converting to an email account keeps the same user id, keeps the setup, and —
 *      only once the token has been reissued — opens the library
 *
 * Check 6 is the one worth the script. `updateUser` returns a user with is_anonymous
 * false while the access token in hand still says true, and the token is what RLS reads.
 * Without the refresh the app would believe the account was made while the database went
 * on refusing every library write.
 *
 * Self-cleaning even on failure.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { db } from './lib/db';
import { serverEnv } from './lib/env';

if (!process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
  console.error('Missing EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY — needed to act as a guest.');
  process.exit(1);
}
const PUBLISHABLE = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const WITH_QUIZ = process.argv.slice(2).includes('--quiz');
const EMAIL = `guest-conv-${Date.now()}@watchtonight.local`;
const PASSWORD = `wt-guest-${Math.random().toString(36).slice(2)}`;

let failures = 0;
function check(label: string, ok: boolean, detail = '') {
  console.log(`${ok ? '  ok  ' : '  FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`);
  if (!ok) failures++;
}

/** A client with the app's own key. The service role bypasses RLS and would prove nothing. */
const asGuest = () =>
  createClient(serverEnv.supabaseUrl, PUBLISHABLE, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

/** The is_anonymous CLAIM, read off the token itself rather than off the user object. */
function claimsAnonymous(accessToken: string): boolean {
  const payload = accessToken.split('.')[1] ?? '';
  const json = Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString();
  return (JSON.parse(json) as { is_anonymous?: boolean }).is_anonymous === true;
}

/** Whether this client may write the library. Used before and after conversion. */
async function canWriteLibrary(client: SupabaseClient, userId: string, movieId: string) {
  const { error } = await client
    .from('user_movie')
    .upsert({ user_id: userId, movie_id: movieId, state: 'watched' });
  return { ok: !error, message: error?.message ?? '' };
}

const created: string[] = [];

async function main() {
  console.log(`\nGuests — live project${WITH_QUIZ ? ', including one real quiz' : ''}\n`);

  // 1. Signing in as nobody.
  const guest = asGuest();
  const { data: anon, error: anonError } = await guest.auth.signInAnonymously();
  if (anonError || !anon.session) {
    check('anonymous sign-in', false, anonError?.message ?? 'no session');
    console.log('\n  Anonymous sign-ins may be switched off for this project.\n');
    process.exit(1);
  }
  const guestId = anon.user!.id;
  created.push(guestId);
  check('anonymous sign-in returns a session', true, guestId);
  check('the user is marked anonymous', anon.user!.is_anonymous === true);
  check('the JWT carries is_anonymous — the claim RLS reads', claimsAnonymous(anon.session.access_token));
  check('the guest has no email', !anon.user!.email);

  // 2. The catalog. Without this the country and services screens are dead.
  const { data: catalog, error: catalogError } = await guest
    .from('country_service')
    .select('country_code, service_id')
    .limit(50);
  check('a guest can read the catalog', !catalogError && (catalog ?? []).length > 0, catalogError?.message);
  const country = (catalog ?? [])[0]?.country_code as string;
  const services = (catalog ?? [])
    .filter((r) => r.country_code === country)
    .map((r) => r.service_id as string);

  // 3. A profile with nobody's name on it — twice over.
  const { error: profileError } = await guest
    .from('profile')
    .upsert({ id: guestId, country_code: country });
  check('a guest can write a profile with no name and no email', !profileError, profileError?.message);

  const second = asGuest();
  const { data: anon2 } = await second.auth.signInAnonymously();
  if (anon2?.user) created.push(anon2.user.id);
  const { error: secondError } = await second
    .from('profile')
    .upsert({ id: anon2!.user!.id, country_code: country });
  check(
    'a SECOND guest can too — no collision on the empty email',
    !secondError,
    secondError?.message,
  );

  /*
   * 4. NO SERVICES CHOSEN MEANS ALL OF THEM.
   *
   * The services screen lets someone past it with nothing selected, and before
   * 20260922140000 that produced an app that could not work: the ctx CTE inner joined
   * user_service, so the ring read 0 and a quiz would have come back empty. Asserted
   * BEFORE any service is chosen below, which is the only moment this state exists.
   */
  const { data: wideCount } = await guest.rpc('count_eligible');
  check(
    'no services chosen still has a catalog',
    Number(wideCount ?? 0) > 0,
    `${wideCount} movies across every ${country} service`,
  );

  const { data: wideCandidates, error: wideError } = await guest.rpc('suggest_candidates', {
    p_signals: {},
    p_limit: 5,
  });
  check(
    'suggest_candidates works with no services chosen',
    !wideError && (wideCandidates ?? []).length > 0,
    wideError?.message ?? `top: ${(wideCandidates ?? [])[0]?.title ?? '—'}`,
  );

  // 5. Services, and real candidates behind them.
  const { error: serviceError } = await guest
    .from('user_service')
    .upsert(services.slice(0, 3).map((id) => ({ user_id: guestId, service_id: id })));
  check('a guest can choose services', !serviceError, serviceError?.message);

  const { data: eligible } = await guest.rpc('count_eligible');
  check('a guest has an eligible catalog', Number(eligible ?? 0) > 0, `${eligible} movies`);

  // Choosing narrows. If it did not, the fallback is firing for someone who HAS services —
  // which would hand every existing user the whole country.
  check(
    'choosing services narrows the pool rather than widening it',
    Number(eligible ?? 0) <= Number(wideCount ?? 0),
    `${eligible} chosen vs ${wideCount} across all`,
  );

  const { data: candidates, error: candidateError } = await guest.rpc('suggest_candidates', {
    p_signals: {},
    p_limit: 5,
  });
  const movieId = (candidates ?? [])[0]?.id as string | undefined;
  check(
    'suggest_candidates returns movies for a guest',
    !candidateError && !!movieId,
    candidateError?.message ?? `top: ${(candidates ?? [])[0]?.title ?? '—'}`,
  );

  // 6. The library is shut, by both routes in.
  const blocked = await canWriteLibrary(guest, guestId, movieId!);
  check(
    'a guest CANNOT write user_movie',
    !blocked.ok && /row-level security/i.test(blocked.message),
    blocked.ok ? 'the write succeeded' : blocked.message,
  );

  const { error: suppressError } = await guest
    .from('user_suppression')
    .upsert({ user_id: guestId, movie_id: movieId!, source: 'disliked' });
  check(
    'a guest CANNOT write user_suppression',
    !!suppressError && /row-level security/i.test(suppressError.message),
    suppressError?.message ?? 'the write succeeded',
  );

  const { error: rpcError } = await guest.rpc('suppress_with_series', {
    p_movie: movieId!,
    p_source: 'disliked',
  });
  check('suppress_with_series is shut to a guest too', !!rpcError, rpcError?.message ?? 'it ran');

  /*
   * 7. A GUEST MAY RATE A PICK, and this is the one write they are allowed.
   *
   * Rule 12 closes the library to anonymous users because it is saved state that changes
   * future picks. A verdict is not — it changes nothing they are served — so the policy on
   * pick_feedback deliberately carries no is_guest() test. If that ever gains one, this
   * check fails rather than the data quietly drying up.
   */
  const { data: ratedSession } = await guest
    .from('quiz_session')
    .insert({ user_id: guestId, kind: 'main', answers: { want: 'laugh' } })
    .select('id')
    .single();

  const rate = async (verdict: string) =>
    guest.from('pick_feedback').upsert(
      {
        user_id: guestId,
        quiz_session_id: ratedSession!.id,
        movie_id: movieId!,
        verdict,
      },
      { onConflict: 'user_id,quiz_session_id,movie_id' },
    );

  const { error: badError } = await rate('bad');
  check('a guest can rate a pick', !badError, badError?.message);

  const { error: goodError } = await rate('good');
  const { data: verdicts } = await guest
    .from('pick_feedback')
    .select('verdict')
    .eq('user_id', guestId);
  check(
    'changing the verdict rewrites it rather than adding a second',
    !goodError && (verdicts ?? []).length === 1 && verdicts![0].verdict === 'good',
    `${(verdicts ?? []).length} row(s), verdict ${(verdicts ?? [])[0]?.verdict}`,
  );

  // 8. The quiz itself, which is the whole point of the exercise.
  if (WITH_QUIZ) {
    const { data: quiz, error: quizError } = await guest.functions.invoke('quiz', {
      body: {
        answers: { want: 'laugh', pace: 'steady', attention: 'little', avoid: [], approach: 'safe' },
      },
    });
    const suggestions = (quiz as { suggestions?: unknown[] } | null)?.suggestions ?? [];
    check(
      'a guest can run a real quiz end to end',
      !quizError && suggestions.length > 0,
      quizError ? quizError.message : `${suggestions.length} suggestions`,
    );
  }

  // 9. Becoming an account, in place.
  const { data: upgraded, error: upgradeError } = await guest.auth.updateUser({
    email: EMAIL,
    password: PASSWORD,
  });
  check('a guest can attach an email and password', !upgradeError, upgradeError?.message);
  check('the user id did not change', upgraded?.user?.id === guestId, upgraded?.user?.id);

  // Informational, not a pass/fail: whichever way Supabase behaves here, the refresh below
  // is what the app relies on. If this says "already open", the refresh is belt and braces.
  const beforeRefresh = await canWriteLibrary(guest, guestId, movieId!);
  console.log(
    `        (before refreshing the token, the library was ${beforeRefresh.ok ? 'already open' : 'still shut'})`,
  );

  const { data: refreshed, error: refreshError } = await guest.auth.refreshSession();
  check('the session can be reissued', !refreshError && !!refreshed.session, refreshError?.message);
  check(
    'the new JWT no longer claims is_anonymous',
    !!refreshed.session && !claimsAnonymous(refreshed.session.access_token),
  );

  const opened = await canWriteLibrary(guest, guestId, movieId!);
  check('the library is now open to them', opened.ok, opened.message);

  // 10. What they set up as a guest is still theirs.
  const { data: kept } = await guest
    .from('profile')
    .select('country_code, email')
    .eq('id', guestId)
    .maybeSingle();
  check('the country survived the conversion', kept?.country_code === country, kept?.country_code);
  check('the email is now on the profile-owning account', !!upgraded?.user?.email, upgraded?.user?.email);

  const { count } = await guest
    .from('user_service')
    .select('service_id', { count: 'exact', head: true })
    .eq('user_id', guestId);
  check('the services survived the conversion', (count ?? 0) === services.slice(0, 3).length, `${count}`);
}

async function cleanup() {
  for (const id of created) {
    /*
     * ⚠ THE VERDICT FIRST, AND WHILE IT STILL KNOWS WHOSE IT IS. `pick_feedback.user_id`
     * is `on delete set null`, so deleting the user does not take the row — it orphans it,
     * and an orphan cannot be found by user again. `npm run feedback` would then count a
     * test rating as a real person calling a real suggestion bad.
     */
    const { error: fErr } = await db.from('pick_feedback').delete().eq('user_id', id);
    if (fErr) console.error(`  could not remove verdicts for ${id}: ${fErr.message}`);

    const { error } = await db.auth.admin.deleteUser(id);
    if (error) console.error(`  could not remove ${id}: ${error.message}`);
  }
}

main()
  .catch((e: unknown) => {
    console.error(`\n  ${e instanceof Error ? e.message : String(e)}`);
    failures++;
  })
  .finally(async () => {
    await cleanup();
    console.log(
      failures === 0
        ? '\n  all checks passed — cleaned up\n'
        : `\n  ${failures} CHECK(S) FAILED — cleaned up\n`,
    );
    process.exit(failures === 0 ? 0 : 1);
  });
