import Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';

import { pickMovies, pickSimilar, type Candidate, type Pick } from './pick.ts';
import type { QuizAnswers } from './questions.ts';
import { toSignals, toSimilarSignals } from './scoring.ts';

const SHOWN = 3; // suggestions per set, per spec
const PICKS_PER_CALL = 9; // one AI call covers the first set plus two refreshes
const POOL = 30;

export type Suggestion = Candidate & { why: string };

export type QuizSet = {
  sessionId: string;
  suggestions: Suggestion[];
  eligibleCount: number;
  /** false when this set came from picks already paid for. */
  calledAi: boolean;
  costUsd: number;
};

type StoredPick = Pick & { candidate: Candidate };

async function fetchCandidates(
  db: SupabaseClient,
  userId: string,
  answers: QuizAnswers,
  seed: string,
  exclude: string[],
): Promise<Candidate[]> {
  const { data, error } = await db.rpc('suggest_candidates', {
    p_user: userId,
    p_signals: toSignals(answers, seed),
    p_exclude: exclude,
    p_limit: POOL,
  });
  if (error) throw new Error(`suggest_candidates: ${error.message}`);
  return (data ?? []) as Candidate[];
}

async function logUsage(
  db: SupabaseClient,
  userId: string,
  sessionId: string,
  r: Awaited<ReturnType<typeof pickMovies>>,
) {
  await db.from('ai_usage').insert({
    user_id: userId,
    quiz_session_id: sessionId,
    model: r.model,
    input_tokens: r.inputTokens,
    cached_input_tokens: r.cachedInputTokens,
    output_tokens: r.outputTokens,
    cost_usd: r.costUsd,
  });
}

/** Starts a quiz: one AI call produces 9 ranked picks, of which 3 are shown. */
export async function startQuiz(args: {
  db: SupabaseClient;
  userId: string;
  answers: QuizAnswers;
  client?: Anthropic;
}): Promise<QuizSet> {
  const { db, userId, answers } = args;
  const seed = crypto.randomUUID().slice(0, 8);

  const { data: eligibleCount } = await db.rpc('count_eligible', { p_user: userId });
  const candidates = await fetchCandidates(db, userId, answers, seed, []);

  const { data: session, error } = await db
    .from('quiz_session')
    .insert({ user_id: userId, kind: 'main', answers, eligible_count: eligibleCount ?? 0 })
    .select('id')
    .single();
  if (error) throw new Error(`creating quiz_session: ${error.message}`);

  if (candidates.length === 0) {
    return { sessionId: session.id, suggestions: [], eligibleCount: eligibleCount ?? 0, calledAi: false, costUsd: 0 };
  }

  const result = await pickMovies({ answers, candidates, count: PICKS_PER_CALL, client: args.client });
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const stored: StoredPick[] = result.picks
    .filter((p) => byId.has(p.id))
    .map((p) => ({ ...p, candidate: byId.get(p.id)! }));

  await db
    .from('quiz_session')
    .update({ picks: stored, served_count: Math.min(SHOWN, stored.length) })
    .eq('id', session.id);
  await logUsage(db, userId, session.id, result);

  return {
    sessionId: session.id,
    suggestions: stored.slice(0, SHOWN).map((p) => ({ ...p.candidate, why: p.why })),
    eligibleCount: eligibleCount ?? 0,
    calledAi: true,
    costUsd: result.costUsd,
  };
}

/**
 * Serves the next set. Reads from the stored picks while any remain — that is what
 * makes the first two refreshes free — and only calls the AI once they run out.
 *
 * Per the spec, refreshing suppresses a movie for THIS quiz only; it stays eligible in
 * future quizzes. That is why the exclusion list lives on the session and not in
 * user_suppression.
 */
export async function refreshQuiz(args: {
  db: SupabaseClient;
  userId: string;
  sessionId: string;
  client?: Anthropic;
}): Promise<QuizSet> {
  const { db, userId, sessionId } = args;

  // Scoped to the owner, not just the id. RLS covers this for a user-scoped client, but
  // the Edge Function calls in with the service role and takes the session id from the
  // request body — without this, any signed-in user could refresh anyone else's session.
  const { data: session, error } = await db
    .from('quiz_session')
    .select('id, answers, picks, served_count, eligible_count')
    .eq('id', sessionId)
    .eq('user_id', userId)
    .single();
  if (error) throw new Error(`loading quiz_session: ${error.message}`);

  const picks = (session.picks ?? []) as StoredPick[];
  const served = session.served_count ?? 0;
  const answers = session.answers as QuizAnswers;

  // Still holding picks we already paid for.
  if (served < picks.length) {
    const next = picks.slice(served, served + SHOWN);
    await db
      .from('quiz_session')
      .update({ served_count: served + next.length })
      .eq('id', sessionId);
    return {
      sessionId,
      suggestions: next.map((p) => ({ ...p.candidate, why: p.why })),
      eligibleCount: session.eligible_count ?? 0,
      calledAi: false,
      costUsd: 0,
    };
  }

  // Exhausted: fetch the next slice of the pool, excluding everything already shown.
  const seen = picks.map((p) => p.id);
  const seed = crypto.randomUUID().slice(0, 8);
  const candidates = await fetchCandidates(db, userId, answers, seed, seen);
  if (candidates.length === 0) {
    return { sessionId, suggestions: [], eligibleCount: session.eligible_count ?? 0, calledAi: false, costUsd: 0 };
  }

  const result = await pickMovies({ answers, candidates, count: PICKS_PER_CALL, client: args.client });
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const fresh: StoredPick[] = result.picks
    .filter((p) => byId.has(p.id))
    .map((p) => ({ ...p, candidate: byId.get(p.id)! }));

  const all = [...picks, ...fresh];
  await db
    .from('quiz_session')
    .update({ picks: all, served_count: served + Math.min(SHOWN, fresh.length) })
    .eq('id', sessionId);
  await logUsage(db, userId, sessionId, result);

  return {
    sessionId,
    suggestions: fresh.slice(0, SHOWN).map((p) => ({ ...p.candidate, why: p.why })),
    eligibleCount: session.eligible_count ?? 0,
    calledAi: true,
    costUsd: result.costUsd,
  };
}

/**
 * Flow 2: "find me a movie like this one".
 *
 * Spec rule enforced here: this runs only on a movie in `watched` state. A pending movie
 * is one they haven't confirmed watching yet, so they can't say what they liked about it.
 */
export async function startMovieQuiz(args: {
  db: SupabaseClient;
  userId: string;
  movieId: string;
  answers: QuizAnswers;
  client?: Anthropic;
}): Promise<QuizSet & { source: { title: string } }> {
  const { db, userId, movieId, answers } = args;

  const { data: state } = await db
    .from('user_movie')
    .select('state')
    .eq('user_id', userId)
    .eq('movie_id', movieId)
    .maybeSingle();
  if (state?.state !== 'watched') {
    throw new Error(
      `"Find one like this" only works on movies you've watched (this one is ${state?.state ?? 'not in your library'}).`,
    );
  }

  const { data: source, error: mErr } = await db
    .from('movie')
    // synopsis first: this text is what the model is given to find something similar to,
    // so a movie whose overview is one thin line would otherwise be matched on nothing.
    .select('id, title, release_year, overview, synopsis')
    .eq('id', movieId)
    .single();
  if (mErr) throw new Error(`loading source movie: ${mErr.message}`);

  const { data: mg } = await db.from('movie_genre').select('genre_id').eq('movie_id', movieId);
  const sourceGenres = (mg ?? []).map((r) => r.genre_id as string);

  const seed = crypto.randomUUID().slice(0, 8);
  const { data: eligibleCount } = await db.rpc('count_eligible', { p_user: userId });

  const { data: cand, error: cErr } = await db.rpc('suggest_candidates', {
    p_user: userId,
    p_signals: toSimilarSignals(sourceGenres, seed),
    p_exclude: [movieId],
    p_limit: 40,
  });
  if (cErr) throw new Error(`suggest_candidates: ${cErr.message}`);
  const candidates = (cand ?? []) as Candidate[];

  const { data: session, error } = await db
    .from('quiz_session')
    .insert({
      user_id: userId,
      kind: 'movie_based',
      answers,
      source_movie_id: movieId,
      eligible_count: eligibleCount ?? 0,
    })
    .select('id')
    .single();
  if (error) throw new Error(`creating quiz_session: ${error.message}`);

  if (candidates.length === 0) {
    return {
      sessionId: session.id, suggestions: [], eligibleCount: eligibleCount ?? 0,
      calledAi: false, costUsd: 0, source: { title: source.title },
    };
  }

  const result = await pickSimilar({
    // The synopsis wins where there is one — see the select above. Spreading `source`
    // raw would hand the model the thin overview instead, since `pickSimilar` reads
    // `overview` and both columns are now present on the row.
    source: { ...source, overview: source.synopsis ?? source.overview, genres: sourceGenres },
    answers,
    candidates,
    count: PICKS_PER_CALL,
    client: args.client,
  });

  const byId = new Map(candidates.map((c) => [c.id, c]));
  const stored: StoredPick[] = result.picks
    .filter((p) => byId.has(p.id))
    .map((p) => ({ ...p, candidate: byId.get(p.id)! }));

  await db
    .from('quiz_session')
    .update({ picks: stored, served_count: Math.min(SHOWN, stored.length) })
    .eq('id', session.id);
  await logUsage(db, userId, session.id, result);

  return {
    sessionId: session.id,
    suggestions: stored.slice(0, SHOWN).map((p) => ({ ...p.candidate, why: p.why })),
    eligibleCount: eligibleCount ?? 0,
    calledAi: true,
    costUsd: result.costUsd,
    source: { title: source.title },
  };
}
