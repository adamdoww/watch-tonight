import type { QuizAnswers } from './questions';

/**
 * Turns quiz answers into scoring signals for suggest_candidates().
 *
 * Everything here only reorders results. Nothing produced by this file can remove a
 * movie from the pool — that is what keeps the app from ever running out.
 */
export type Signals = {
  genre: Record<string, number>;
  runtimeTarget?: number;
  minYear?: number;
  seed: string;
};

/**
 * Genre weights per answer option, keyed `questionId:optionId`.
 * A plain lookup table on purpose — this is tuning data, not logic.
 * Negative weights push a genre down; they never exclude it.
 */
const GENRE_WEIGHTS: Record<string, Record<string, number>> = {
  // 'light' means an easy watch, NOT a children's film. family/animation get only a
  // small nudge here; 'company' decides whether kids' content is actually wanted.
  'mood:light':    { comedy: 3, romance: 2, adventure: 1, animation: 1, family: 1 },
  'mood:gripping': { thriller: 3, mystery: 3, crime: 2, horror: 2, action: 1 },
  'mood:moving':   { drama: 3, romance: 2, history: 1, music: 1 },
  'mood:big':      { action: 3, adventure: 3, scifi: 2, fantasy: 2 },
  'mood:curious':  { documentary: 3, history: 2, war: 1 },

  'energy:low':    { comedy: 2, action: 1, documentary: -2, history: -2, war: -2 },
  'energy:medium': {},
  'energy:high':   { drama: 2, mystery: 2, scifi: 1, history: 1, war: 1, crime: 1 },

  // Who is in the room is what decides kids' content. Without these, "light and easy"
  // for someone watching alone returns children's animation.
  'company:alone':   { family: -3, animation: -2 },
  'company:partner': { romance: 2, drama: 1, comedy: 1, family: -3, animation: -2 },
  'company:friends': { comedy: 2, action: 2, horror: 1, family: -3, animation: -2 },
  'company:family':  { family: 3, animation: 3, adventure: 2, horror: -5, war: -2, crime: -2 },

  'avoid:scary':   { horror: -6, thriller: -2 },
  'avoid:heavy':   { drama: -3, war: -3, history: -1 },
  'avoid:slow':    { documentary: -2, history: -2, drama: -1 },
  'avoid:nothing': {},
};

const RUNTIME_TARGET: Record<string, number> = { short: 88, standard: 115 };

function minYearFor(option: string): number | undefined {
  if (option === 'recent') return new Date().getFullYear() - 5;
  if (option === 'modern') return 2000;
  return undefined;
}

export function toSignals(answers: QuizAnswers, seed: string): Signals {
  const genre: Record<string, number> = {};

  for (const [questionId, answer] of Object.entries(answers)) {
    for (const optionId of Array.isArray(answer) ? answer : [answer]) {
      const weights = GENRE_WEIGHTS[`${questionId}:${optionId}`];
      if (!weights) continue;
      for (const [g, w] of Object.entries(weights)) genre[g] = (genre[g] ?? 0) + w;
    }
  }

  const time = answers.time;
  const era = answers.era;

  return {
    genre,
    runtimeTarget: typeof time === 'string' ? RUNTIME_TARGET[time] : undefined,
    minYear: typeof era === 'string' ? minYearFor(era) : undefined,
    seed,
  };
}

/**
 * Signals for the movie-based quiz (Flow 2).
 *
 * The spec requires matches to come from the user's stated reasons, NOT from genre, so
 * the user's answers contribute no genre weight at all here. The source film's own
 * genres get a deliberately mild nudge — just enough that the shortlist isn't drawn at
 * random from 12,000 films — and the AI does the actual matching on their reasons.
 */
export function toSimilarSignals(sourceGenres: string[], seed: string): Signals {
  const genre: Record<string, number> = {};
  for (const g of sourceGenres) genre[g] = 1;
  return { genre, seed };
}
