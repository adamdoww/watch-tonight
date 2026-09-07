/**
 * Answer sets for the question lab, keyed to the FINAL questions in src/quiz/questions.ts.
 *
 * This replaced scripts/lib/draft-quiz.ts, which held a draft copy of the questions while
 * they were being designed. Keeping a second copy of the question set was a trap: the lab
 * would have gone on measuring questions the app no longer asks.
 */
import type { QuizAnswers } from '../../src/quiz/questions';

export const LAB_PERSONAS: Record<string, QuizAnswers> = {
  wired:     { want: 'edge',      pace: 'relentless', attention: 'lot',    avoid: ['anything'],     approach: 'surprise' },
  laugh:     { want: 'laugh',     pace: 'relentless', attention: 'little', avoid: ['sad'],          approach: 'safe' },
  wrecked:   { want: 'cry',       pace: 'slow',       attention: 'lot',    avoid: ['gory'],         approach: 'safe' },
  blown:     { want: 'mindblown', pace: 'slow',       attention: 'lot',    avoid: ['anything'],     approach: 'surprise' },
  scared:    { want: 'scare',     pace: 'steady',     attention: 'lot',    avoid: ['anything'],     approach: 'surprise' },
  heist:     { want: 'getaway',   pace: 'steady',     attention: 'lot',    avoid: ['anything'],     approach: 'safe' },
  adventure: { want: 'adventure', pace: 'steady',     attention: 'little', avoid: ['anything'],     approach: 'safe' },
  smile:     { want: 'smile',     pace: 'steady',     attention: 'little', avoid: ['sad', 'scary'], approach: 'safe' },
};
