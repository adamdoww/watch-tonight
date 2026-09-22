/**
 * The app's door to the quiz. Everything real happens in the `quiz` Edge Function,
 * because building a set needs the Anthropic key and a key in a mobile bundle is public.
 *
 * The session id is the only state the client keeps between a set and its refreshes;
 * the picks themselves live on `quiz_session`, which is what makes the first two
 * refreshes free.
 */
import type { Suggestion } from '@/quiz/session';
import type { QuizAnswers } from '@/quiz/questions';

import { functionErrorReason } from './edge';
import { supabase } from './supabase';

export type PickSet = {
  sessionId: string;
  suggestions: Suggestion[];
  eligibleCount: number;
  calledAi: boolean;
  costUsd: number;
};

async function call(body: Record<string, unknown>): Promise<PickSet> {
  const { data, error } = await supabase.functions.invoke('quiz', { body });
  if (error) {
    const why = await functionErrorReason(error);
    throw new Error(why ?? 'Could not reach the quiz. Check your connection.');
  }
  if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);
  return data as PickSet;
}

export const startQuiz = (answers: QuizAnswers) => call({ action: 'start', answers });
export const refreshPicks = (sessionId: string) => call({ action: 'refresh', sessionId });

/** "Was this a good suggestion?" One verdict per movie per quiz. */
export type PickVerdict = 'good' | 'bad';

/**
 * Records what the user thought of a pick.
 *
 * ⚠ IT CHANGES NOTHING ABOUT WHAT THEY ARE SERVED, and that is the whole design. The
 * scoring is tuned and measured; feeding an unvalidated signal into it would move every
 * number in CLAUDE.md's scoring section before anyone had read a single verdict. "Not for
 * me" already exists for "stop showing me this" and still does the suppressing.
 *
 * Written straight from the client rather than through the quiz Edge Function: there is no
 * secret involved, RLS already scopes it to the owner, and going through the function would
 * put a network round trip and a cold start between a tap and its own feedback.
 *
 * Upsert, because the primary key is (user, session, movie) — changing your mind rewrites
 * the verdict instead of leaving two.
 */
export async function ratePick(args: {
  userId: string;
  sessionId: string;
  movieId: string;
  verdict: PickVerdict;
}): Promise<void> {
  const { error } = await supabase.from('pick_feedback').upsert(
    {
      user_id: args.userId,
      quiz_session_id: args.sessionId,
      movie_id: args.movieId,
      verdict: args.verdict,
    },
    { onConflict: 'user_id,quiz_session_id,movie_id' },
  );
  if (error) throw new Error(error.message);
}

/** Taking it back. The row goes rather than being recorded as a third state. */
export async function clearPickRating(args: {
  userId: string;
  sessionId: string;
  movieId: string;
}): Promise<void> {
  const { error } = await supabase
    .from('pick_feedback')
    .delete()
    .eq('user_id', args.userId)
    .eq('quiz_session_id', args.sessionId)
    .eq('movie_id', args.movieId);
  if (error) throw new Error(error.message);
}
