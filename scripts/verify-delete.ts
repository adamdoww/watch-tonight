/**
 * Account deletion end to end, against the LIVE project, as a real signed-in user.
 *
 *   npm run verify:delete
 *
 * Proves the two things Apple's requirement actually turns on, neither of which can be
 * read off the schema:
 *
 *   1. Deleting the AUTH user really does take every row of personal data with it. The
 *      cascades are declared in a migration, but a table added later without one would
 *      leave that person's rows behind and nothing would say so.
 *   2. `ai_usage` SURVIVES with its attribution stripped. That is deliberate — it is the
 *      only measurement of what the app costs to run — and it is one `on delete cascade`
 *      away from being silently destroyed.
 *
 * It creates its own throwaway account, fills every user-owned table, and deletes it
 * through the deployed Edge Function using a REAL JWT — not the service role. That is the
 * point: it exercises the same path the app's button will, including the auth check.
 *
 * Self-cleaning even on failure. Costs nothing: no AI call, no Movie of the Night request.
 *
 * NEEDS THE FUNCTION DEPLOYED:  supabase functions deploy delete-account
 */
import { createClient } from '@supabase/supabase-js';

import { SUPPORTED_COUNTRIES } from './lib/config';
import { db } from './lib/db';
import { serverEnv } from './lib/env';

if (!process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
  console.error('Missing EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY — needed to sign in as a user.');
  process.exit(1);
}
const PUBLISHABLE = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const EMAIL = `delete-${Date.now()}@watchtonight.local`;
const PASSWORD = `wt-delete-${Math.random().toString(36).slice(2)}`;

let failures = 0;
function check(label: string, ok: boolean, detail = '') {
  console.log(`${ok ? '  ok  ' : '  FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`);
  if (!ok) failures++;
}

/** How many rows this user owns in a table. Service role, so RLS cannot hide a survivor. */
async function countFor(table: string, userId: string): Promise<number> {
  const { count, error } = await db
    .from(table)
    .select('*', { count: 'exact', head: true })
    .eq('user_id', userId);
  if (error) throw new Error(`counting ${table}: ${error.message}`);
  return count ?? 0;
}

async function main() {
  const { data: movies, error: mErr } = await db.from('movie').select('id').limit(2);
  if (mErr) throw new Error(mErr.message);
  if (!movies || movies.length < 2) throw new Error('Need at least 2 movies in the catalog.');
  const [watchedMovie, dislikedMovie] = movies;

  const { data: created, error: cErr } = await db.auth.admin.createUser({
    email: EMAIL,
    password: PASSWORD,
    email_confirm: true,
  });
  if (cErr || !created.user) throw new Error(`creating user: ${cErr?.message}`);
  const userId = created.user.id;
  console.log(`\nthrowaway account : ${EMAIL}\n`);

  let deleted = false;
  try {
    // ---- Fill every table that hangs off the account ---------------------------------
    await db.from('profile').insert({
      id: userId, name: 'Delete Me', email: EMAIL, country_code: SUPPORTED_COUNTRIES[0],
    });
    await db.from('user_service').insert([
      { user_id: userId, service_id: 'netflix' },
      { user_id: userId, service_id: 'prime' },
    ]);
    await db.from('user_movie').insert({
      user_id: userId, movie_id: watchedMovie.id, state: 'watched',
    });
    await db.from('user_suppression').insert({
      user_id: userId, movie_id: dislikedMovie.id, source: 'disliked',
    });
    const { data: quizRow, error: qErr } = await db
      .from('quiz_session')
      .insert({ user_id: userId, kind: 'main', answers: { want: 'cry' }, picks: [] })
      .select('id')
      .single();
    if (qErr || !quizRow) throw new Error(`quiz_session: ${qErr?.message}`);

    // The row that must OUTLIVE the account, tied to it both ways.
    const { data: usageRow, error: uErr } = await db
      .from('ai_usage')
      .insert({
        user_id: userId,
        quiz_session_id: quizRow.id,
        model: 'verify-delete',
        input_tokens: 1, output_tokens: 1, cost_usd: 0,
      })
      .select('id')
      .single();
    if (uErr || !usageRow) throw new Error(`ai_usage: ${uErr?.message}`);

    /*
     * The SECOND row that must outlive the account, and it is tied to it through two
     * separate references. Adam, 2026-09-22: "i do NOT want feedback to delete with the
     * account." Both must null rather than cascade — and the answers, which are the whole
     * analytical value, have to survive the quiz session going with the profile.
     */
    const { data: feedbackRow, error: fErr } = await db
      .from('pick_feedback')
      .insert({
        user_id: userId,
        quiz_session_id: quizRow.id,
        movie_id: watchedMovie.id,
        verdict: 'bad',
      })
      .select('id')
      .single();
    if (fErr || !feedbackRow) throw new Error(`pick_feedback: ${fErr?.message}`);

    console.log(
      '  set up  profile, 2 services, 1 watched, 1 suppression, 1 quiz, 1 ai_usage, 1 verdict\n',
    );

    // ---- Delete through the FUNCTION, as a real signed-in user -----------------------
    const as = createClient(serverEnv.supabaseUrl, PUBLISHABLE, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: signInError } = await as.auth.signInWithPassword({
      email: EMAIL, password: PASSWORD,
    });
    if (signInError) throw new Error(`signing in: ${signInError.message}`);

    const { error: invokeError } = await as.functions.invoke('delete-account', { body: {} });
    if (invokeError) {
      const ctx = (invokeError as { context?: unknown }).context;
      const body = ctx instanceof Response ? await ctx.clone().text() : '';
      throw new Error(
        `delete-account failed: ${invokeError.message} ${body}\n` +
          '  Is it deployed?  supabase functions deploy delete-account',
      );
    }
    deleted = true;

    // ---- What must be gone ----------------------------------------------------------
    const { data: gone } = await db.auth.admin.getUserById(userId);
    check('auth user is gone', !gone?.user);

    const { count: profiles } = await db
      .from('profile').select('*', { count: 'exact', head: true }).eq('id', userId);
    check('profile cascaded', (profiles ?? 0) === 0, `${profiles} rows`);

    for (const table of ['user_service', 'user_movie', 'user_suppression', 'quiz_session']) {
      const n = await countFor(table, userId);
      check(`${table} cascaded`, n === 0, `${n} rows`);
    }

    // ---- What must SURVIVE ----------------------------------------------------------
    const { data: usage, error: readErr } = await db
      .from('ai_usage')
      .select('id, user_id, quiz_session_id, cost_usd')
      .eq('id', usageRow.id)
      .maybeSingle();
    if (readErr) throw new Error(`re-reading ai_usage: ${readErr.message}`);

    check('ai_usage row survived', !!usage);
    check('ai_usage.user_id nulled', usage?.user_id === null, String(usage?.user_id));
    check('ai_usage.quiz_session_id nulled', usage?.quiz_session_id === null);
    check('ai_usage cost intact', usage?.cost_usd !== undefined && usage?.cost_usd !== null);

    const { data: verdict, error: vErr } = await db
      .from('pick_feedback')
      .select('user_id, quiz_session_id, verdict, answers')
      .eq('id', feedbackRow.id)
      .maybeSingle();
    if (vErr) throw new Error(`re-reading pick_feedback: ${vErr.message}`);

    check('pick_feedback row survived', !!verdict);
    check('pick_feedback.user_id nulled', verdict?.user_id === null, String(verdict?.user_id));
    check('pick_feedback.quiz_session_id nulled', verdict?.quiz_session_id === null);
    check('the verdict itself is intact', verdict?.verdict === 'bad', String(verdict?.verdict));
    // The point of denormalising them: the session they came from no longer exists.
    check(
      'the answers survived the quiz session',
      (verdict?.answers as { want?: string } | null)?.want === 'cry',
      JSON.stringify(verdict?.answers),
    );

    /*
     * ⚠ AND NOW REMOVE IT, WHICH NO OTHER SURVIVING ROW HERE NEEDS.
     *
     * The survival just asserted is exactly what makes this row dangerous: nothing else
     * will ever delete it, and `npm run feedback` counts it as a real person calling a real
     * suggestion bad. One run of this script put a fake complaint about Inglourious
     * Basterds into the analysis. `ai_usage` is left alone because a cost row of $0 for
     * model 'verify-delete' distorts nothing; a verdict distorts the only dataset the
     * feature exists to build.
     */
    await db.from('pick_feedback').delete().eq('id', feedbackRow.id);

    // ---- The dead token must no longer work -----------------------------------------
    const { error: afterError } = await as.functions.invoke('delete-account', { body: {} });
    check('a deleted user cannot call it again', !!afterError);
  } finally {
    // The delete IS the test, so this only fires when the test never got that far.
    if (!deleted) {
      await db.auth.admin.deleteUser(userId).catch(() => {});
      console.log('\n  cleaned up the throwaway account');
    }
  }

  console.log(failures === 0 ? '\nAll checks passed.\n' : `\n${failures} check(s) FAILED.\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e: unknown) => {
  console.error(`\n${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
