/**
 * Flow 5 end to end, against the LIVE database, as a real signed-in user.
 *
 *   npx tsx scripts/verify-flow5.ts
 *
 * Runs the whole write path the app runs: commit a movie, get asked about it six hours
 * later, defer, get asked again, and every ending — watched, didn't watch, disliked.
 *
 * WHY THIS EXISTS ALONGSIDE THE SQL TESTS. Those run against a throwaway container with a
 * stubbed auth schema and `set role postgres`, which bypasses RLS entirely. So they prove
 * the RULES and prove nothing about whether the app can actually perform them. This signs
 * in with the publishable key and does every write through RLS, which is the only way to
 * find a policy that forbids something the app needs.
 *
 * It creates its own throwaway account and DELETES IT at the end, including on failure —
 * per CLAUDE.md, never run a flow against one of the named test accounts.
 *
 * Costs nothing: no AI call, no Movie of the Night request. Pure Postgres.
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

const EMAIL = `flow5-${Date.now()}@watchtonight.local`;
const PASSWORD = `wt-flow5-${Math.random().toString(36).slice(2)}`;

let failures = 0;
function check(label: string, ok: boolean, detail = '') {
  console.log(`${ok ? '  ok  ' : '  FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`);
  if (!ok) failures++;
}

/** Backdates a pending row so the six-hour prompt can be tested without waiting six hours. */
async function backdate(userId: string, movieId: string, column: 'pending_since' | 'deferred_at', hours: number) {
  const { error } = await db
    .from('user_movie')
    .update({ [column]: new Date(Date.now() - hours * 3600_000).toISOString() })
    .eq('user_id', userId)
    .eq('movie_id', movieId);
  if (error) throw new Error(`backdate ${column}: ${error.message}`);
}

async function main() {
  // ---- A movie in a real series, and one in none. Chosen from the live catalog rather
  // ---- than hardcoded, so this keeps working after a re-resolve changes the memberships.
  const { data: seriesRows, error: sErr } = await db
    .from('movie_series')
    .select('movie_id, series_qid, series_label, movie:movie_id(title, release_year)')
    .eq('chosen', true)
    .limit(4000);
  if (sErr) throw new Error(sErr.message);

  const byQid = new Map<string, { ids: string[]; label: string }>();
  for (const r of seriesRows ?? []) {
    const qid = r.series_qid as string;
    const entry = byQid.get(qid) ?? { ids: [], label: r.series_label as string };
    entry.ids.push(r.movie_id as string);
    byQid.set(qid, entry);
  }
  // The biggest franchise in the catalog: the loudest possible demonstration of rule 4.
  const biggest = [...byQid.entries()].sort((a, b) => b[1].ids.length - a[1].ids.length)[0];
  if (!biggest) throw new Error('No resolved series in the catalog — run `npm run catalog:series`.');
  const [, series] = biggest;

  const { data: standalone } = await db
    .from('movie')
    .select('id, title')
    .not('id', 'in', `(${(seriesRows ?? []).map((r) => r.movie_id).slice(0, 300).join(',')})`)
    .limit(1)
    .single();
  if (!standalone) throw new Error('No standalone movie found.');

  console.log(`\nseries under test : ${series.label} (${series.ids.length} movies)`);
  console.log(`standalone        : ${standalone.title}\n`);

  // ---- A throwaway account, set up the way onboarding would leave it -----------------
  const { data: created, error: cErr } = await db.auth.admin.createUser({
    email: EMAIL,
    password: PASSWORD,
    email_confirm: true,
  });
  if (cErr || !created.user) throw new Error(`creating user: ${cErr?.message}`);
  const userId = created.user.id;

  try {
    await db.from('profile').insert({ id: userId, name: 'Flow 5', email: EMAIL, country_code: SUPPORTED_COUNTRIES[0] });
    await db.from('user_service').insert([
      { user_id: userId, service_id: 'netflix' },
      { user_id: userId, service_id: 'prime' },
    ]);

    // Everything from here runs THROUGH RLS, as the app does.
    const as = createClient(serverEnv.supabaseUrl, PUBLISHABLE, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: signInError } = await as.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
    if (signInError) throw new Error(`signing in: ${signInError.message}`);

    const pending = () => as.rpc('pending_confirmation').then((r) => {
      if (r.error) throw new Error(`pending_confirmation: ${r.error.message}`);
      return (r.data ?? [])[0] as { movie_id: string; title: string } | undefined;
    });

    const commit = async (movieId: string) => {
      const now = new Date().toISOString();
      const { error } = await as.from('user_movie').upsert({
        user_id: userId, movie_id: movieId, state: 'pending',
        state_changed_at: now, pending_since: now, deferred_at: null,
      });
      if (error) throw new Error(`markPending: ${error.message}`);
    };

    const target = series.ids[0];

    console.log('Watch tonight, and the six-hour prompt');
    await commit(target);
    check('committing writes a pending row through RLS',
      (await as.from('user_movie').select('state').eq('movie_id', target).single()).data?.state === 'pending');
    check('a movie committed just now is not asked about', (await pending()) === undefined);

    await backdate(userId, target, 'pending_since', 7);
    check('six hours later the app asks about it', (await pending())?.movie_id === target);

    console.log('\nThe X: defer, and come back');
    const { error: dErr } = await as
      .from('user_movie').update({ deferred_at: new Date().toISOString() })
      .eq('user_id', userId).eq('movie_id', target).eq('state', 'pending');
    check('deferring is a write the user is allowed to make', !dErr, dErr?.message);
    check('once deferred it stops asking', (await pending()) === undefined);
    await backdate(userId, target, 'deferred_at', 7);
    check('six hours after that it asks again', (await pending())?.movie_id === target);

    console.log('\nDidn\'t watch it, and didn\'t like it — rule 4');
    const { error: nErr } = await as.from('user_movie').upsert({
      user_id: userId, movie_id: target, state: 'not_watched',
      state_changed_at: new Date().toISOString(), pending_since: null, deferred_at: null,
    });
    check('"didn\'t watch" is recorded before the follow-up is answered', !nErr, nErr?.message);
    check('and it stops being an open question', (await pending()) === undefined);

    const { data: sup, error: supErr } = await as.rpc('suppress_with_series', {
      p_movie: target, p_source: 'disliked',
    });
    const row = (sup ?? [])[0] as { suppressed: number; series_label: string | null } | undefined;
    check('suppress_with_series runs as the signed-in user', !supErr, supErr?.message);
    check(`it reports the franchise by name, not the movie`,
      row?.series_label === series.label, `got ${row?.series_label}`);
    check(`saying no to one entry removes all ${series.ids.length}`,
      row?.suppressed === series.ids.length, `got ${row?.suppressed}`);

    const { count } = await as
      .from('user_suppression').select('movie_id', { count: 'exact', head: true })
      .eq('source', 'disliked');
    check('and the rows are really there', count === series.ids.length, `got ${count}`);

    // The point of all of it: the suppressed franchise must not come back in a shortlist.
    const { data: cand, error: candErr } = await as.rpc('suggest_candidates', {
      p_user: userId, p_signals: { effect: { column: 'fx_adventure', weight: 25 } },
      p_exclude: [], p_limit: 60,
    });
    check('a shortlist still builds afterwards', !candErr && (cand ?? []).length > 0,
      candErr?.message ?? `${(cand ?? []).length} candidates`);
    const leaked = (cand ?? []).filter((c: { id: string }) => series.ids.includes(c.id));
    check('and not one of the suppressed franchise is in it',
      leaked.length === 0, leaked.map((c: { title: string }) => c.title).join(', '));

    console.log('\nA movie in no series suppresses only itself — what makes rule 4 safe');
    const { data: solo } = await as.rpc('suppress_with_series', {
      p_movie: standalone.id, p_source: 'disliked',
    });
    const soloRow = (solo ?? [])[0] as { suppressed: number; series_label: string | null } | undefined;
    check('one movie, and no franchise named', soloRow?.suppressed === 1 && soloRow?.series_label === null,
      `${soloRow?.suppressed} of ${soloRow?.series_label}`);

    console.log('\nWatched it');
    const other = series.ids[1] ?? standalone.id;
    await commit(other);
    await backdate(userId, other, 'pending_since', 7);
    check('a second commitment is asked about in its turn', (await pending())?.movie_id === other);
    const { error: wErr } = await as.from('user_movie').upsert({
      user_id: userId, movie_id: other, state: 'watched',
      state_changed_at: new Date().toISOString(), pending_since: null, deferred_at: null,
    });
    check('marking it watched is allowed', !wErr, wErr?.message);
    check('and closes the question', (await pending()) === undefined);

    console.log('\nDisliking a movie you had already committed to');
    // Watch tonight, back out of the watching screen, then "Not for me" on the same card.
    // The bug this guards: the row stayed PENDING while also being suppressed, so six
    // hours later the app asked "did you watch this?" about a movie just rejected.
    const third = series.ids[2] ?? standalone.id;
    await commit(third);
    await backdate(userId, third, 'pending_since', 7);
    check('it is pending and due', (await pending())?.movie_id === third);

    const { error: clrErr } = await as
      .from('user_movie').delete()
      .eq('user_id', userId).eq('movie_id', third).eq('state', 'pending');
    await as.rpc('suppress_with_series', { p_movie: third, p_source: 'disliked' });
    check('the commitment is cleared by the dislike', !clrErr, clrErr?.message);
    check('so the app never asks about a movie just rejected', (await pending()) === undefined);
    const { data: leftover } = await as
      .from('user_movie').select('state').eq('movie_id', third).maybeSingle();
    check('and no lifecycle row is left behind', leftover === null, `state ${leftover?.state}`);

    console.log('\nRLS');
    const { data: other_, error: rlsErr } = await as
      .from('user_movie').select('movie_id').neq('user_id', userId);
    check('the user cannot read anyone else\'s lifecycle rows',
      !rlsErr && (other_ ?? []).length === 0, `${(other_ ?? []).length} rows`);
  } finally {
    await db.auth.admin.deleteUser(userId);
    console.log(`\nthrowaway account deleted (${EMAIL})`);
  }

  console.log(failures === 0 ? '\nall green\n' : `\n${failures} FAILED\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('\n', e);
  process.exit(1);
});
