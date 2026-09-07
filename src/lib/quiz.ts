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

async function call(body: Record<string, unknown>): Promise<PickSet> {
  const { data, error } = await supabase.functions.invoke('quiz', { body });
  if (error) {
    // invoke() reports the transport failure; the readable reason is in the body.
    const detail = (data as { error?: string } | null)?.error;
    throw new Error(detail ?? 'Could not reach the quiz. Check your connection.');
  }
  if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);
  return data as PickSet;
}

export const startQuiz = (answers: QuizAnswers) => call({ action: 'start', answers });
export const refreshPicks = (sessionId: string) => call({ action: 'refresh', sessionId });
