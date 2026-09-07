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

import { supabase } from './supabase';

export type PickSet = {
  sessionId: string;
  suggestions: Suggestion[];
  eligibleCount: number;
  calledAi: boolean;
  costUsd: number;
};

/**
 * What actually went wrong, dug out of the error rather than guessed at.
 *
 * THIS EXISTS BECAUSE THE OBVIOUS VERSION LIES. `functions.invoke` sets `error` and leaves
 * `data` NULL on any non-2xx, so reading the reason off `data` — which is what this file
 * used to do — always came up empty and every failure fell through to "Check your
 * connection". A 401 from an expired session, a 500 from the function, and the wifi being
 * off all produced the same sentence, and none of them could be told apart from it.
 *
 * The response is on `error.context`. On a genuine network failure that is not a Response
 * at all, which is exactly when the connection message IS the right answer — so the
 * instanceof guard doubles as the test for it.
 */
async function reason(error: unknown): Promise<string | null> {
  const context = (error as { context?: unknown }).context;
  if (!(context instanceof Response)) return null;

  // The one status worth naming ourselves. The function says "Not signed in", which is
  // true and useless — it reads as an accusation rather than something to do.
  //
  // Deliberately NOT "your session expired". A 401 here means the auth server rejected the
  // token, and expiry is only one of the ways that happens — the account being deleted,
  // the password changed, or the session revoked elsewhere all land here with a token that
  // has not expired at all. Naming expiry would be a guess presented as a fact. The action
  // is the same whichever it was, so the message states the action and not the cause.
  if (context.status === 401) return 'You are no longer signed in. Sign in again.';

  try {
    // clone(), because the body may already have been read once by invoke().
    const body = (await context.clone().json()) as { error?: unknown };
    return typeof body.error === 'string' ? body.error : null;
  } catch {
    return null;
  }
}

async function call(body: Record<string, unknown>): Promise<PickSet> {
  const { data, error } = await supabase.functions.invoke('quiz', { body });
  if (error) {
    throw new Error((await reason(error)) ?? 'Could not reach the quiz. Check your connection.');
  }
  if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);
  return data as PickSet;
}

export const startQuiz = (answers: QuizAnswers) => call({ action: 'start', answers });
export const refreshPicks = (sessionId: string) => call({ action: 'refresh', sessionId });
