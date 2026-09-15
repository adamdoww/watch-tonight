import type { QuizAnswers } from './questions.ts';

/**
 * Turns quiz answers into scoring signals for suggest_candidates().
 *
 * Everything here only reorders results. Nothing produced by this file can remove a
 * movie from the pool — that is what keeps the app from ever running out.
 *
 * EVERY NUMBER BELOW WAS TUNED IN THE WEIGHTS WORKBENCH, against the real Italian
 * catalog, and judged by Adam. Change them there first, not here: the workbench re-ranks
 * live and keeps a board across all eight `want` answers, so a fix for one answer cannot
 * silently break another. Keep the two in step.
 */
export type Signals = {
  /** Genre penalties from the hard no's. Question 1 no longer contributes genre. */
  genre: Record<string, number>;
  /** Question 1, scored from the movie's fx_<axis> column. */
  effect?: { axis: string; weight: number; noMatchUnder: number; noMatch: number };
  /** Hard no's that map onto an effect column. An array: several can be ticked at once. */
  effectPenalty?: { axis: string; weight: number }[];
  pace?: { target: number; below: number; above: number; weight: number };
  attention?: { target: number; below: number; above: number; weight: number };
  fame?: { linear: number; centre: number; floorAt: number; floorWeight: number };
  long?: { threshold: number; penalty: number; slope: number };
  /** "Nothing old". Same shape as `long`, and for the same reason — see `OLD`. */
  old?: { threshold: number; penalty: number; slope: number };
  runtimeTarget?: number;
  /**
   * ⚠ DEAD. Left from the `era` question that was cut in Phase 4. Nothing emits it, and the
   * SQL term that reads it caps at -3, which is why "Nothing old" does NOT reuse it: a -3
   * penalty cannot argue with an effect term worth +25. Mentioned rather than deleted.
   */
  minYear?: number;
  seed: string;
};

/**
 * Question 1 maps to a COLUMN PER ANSWER, not to genres.
 *
 * The genre table this replaces is not being tuned, it is being retired: measured against
 * the 83 researched verdicts in scripts/lib/tearjerker-verdicts.ts, genre weights rank
 * `cry` at AUC 0.492 — a coin flip once you are inside drama — where these columns rank
 * it at 0.900. Genre cannot express an effect that cuts across genres, which is why Life
 * Is Beautiful (comedy), Crouching Tiger (action) and Up (animation) were all missed.
 *
 * Weight 25, not the 7-ish the genre map produced. At the lower value the effect score is
 * a MINORITY of the total and rating decides the order — measured in the workbench, that
 * puts Star Trek II in "make me cry" while Grave of the Fireflies sits at #5. Rating alone
 * ranks cry at AUC 0.706, so it earns a tiebreaker and no more.
 */
const EFFECT = { weight: 25, noMatchUnder: 25, noMatch: 5 };

/**
 * Two of the hard no's are asking about an EFFECT, not a category, so they are scored
 * against the same column the want answer uses.
 *
 * Measured 2026-09-06: on genre alone they did almost nothing — "nothing scary" under
 * "make me cry" changed the top 30 by 0.00, and "make me cry" plus "nothing sad" still
 * returned Grave of the Fireflies at #5. A -6 genre penalty cannot argue with a +25
 * effect term.
 *
 * "Nothing scary" is not "not horror": What We Do in the Shadows is tagged horror and
 * scores 5 on fx_scare. The column knows the difference and the genre tag does not.
 *
 * The other four stay on genre and runtime because they ask about facts, not reactions —
 * animated and musical really are genres, long is a number, and there is no gore column.
 */
const AVOID_EFFECTS: Record<string, string> = { scary: 'scare', sad: 'cry' };

/**
 * Same scale as the want term, so a hard no can actually overturn it. Deliberately equal
 * rather than larger: the UI blocks the two direct contradictions (asking to cry and then
 * refusing sad), so nothing here has to win an argument it should never have been in.
 */
const AVOID_EFFECT_WEIGHT = 25;

/**
 * Kept ALONGSIDE the effect penalties, not replaced by them. Only 2,000 of 15,535 movies
 * carry effect scores; genre is what still catches an unscored horror film.
 */
const AVOID_GENRES: Record<string, Record<string, number>> = {
  scary: { horror: -6, thriller: -2 },
  sad: { drama: -3, war: -2 },
  // There is no gore column; horror/crime/war is the proxy.
  gory: { horror: -4, crime: -2, war: -2 },
  animated: { animation: -6 },
  musical: { music: -6 },
  long: {},
  old: {},
  anything: {},
};

/**
 * "Nothing long" means 2.5 hours or more, which touches only 2.9% of the pool. It needs
 * real weight anyway: someone who bothers to tick a hard no means it, and the old
 * |runtime − target| ÷ 30 term was a rounding error against the other scores.
 */
const LONG = { threshold: 150, penalty: 8, slope: 15 };

/**
 * "Nothing old" means before 1990. Adam's call 2026-09-15, picked against the real catalog:
 * 614 of 2,908 movies (21%), which buries the Godfathers, Star Wars, Alien and Back to the
 * Future while leaving Shawshank, Pulp Fiction and Forrest Gump alone.
 *
 * ⚠ IT IS A PENALTY, NOT A FILTER — architecture rule 1. A pre-1990 movie can still surface
 * if nothing else fits, which is the correct outcome: the alternative is five hard no's
 * intersecting to an empty set.
 *
 * Shaped like `LONG` and weighted like it on purpose. The old `minYear` term capped at -3,
 * and this project has already learned once that a small penalty is indistinguishable from
 * no penalty — question 4 was nearly a no-op until 2026-09-06 because -6 could not argue
 * with an effect term of +25. `slope: 10` means a 1950s movie is buried about four points
 * deeper than a 1989 one, so "old" degrades rather than falling off a cliff.
 */
const OLD = { threshold: 1990, penalty: 8, slope: 10 };

/** [target, span below, span above]. Distance from the target, clamped to ±weight. */
const PACE: Record<string, [number, number, number]> = {
  slow: [2, 2, 2],
  steady: [3, 2, 2],
  relentless: [4, 2, 2],
};
const ATTENTION: Record<string, [number, number, number]> = {
  little: [2, 2, 2],
  lot: [4, 2, 2],
};
const AXIS_WEIGHT = 3;

/**
 * "Play it safe" boosts NOTHING. It penalises obscurity instead — measured: rewarding
 * fame surfaced prestige dramas (Godfather, Shawshank) because rating already delivers
 * popularity, so the boost double-counted it. What "play it safe" actually means is
 * "don't hand me something I have never heard of", which is a floor.
 */
const FAME = {
  safe: { linear: 0, centre: 2, floorAt: 3, floorWeight: 1.5 },
  surprise: { linear: -1, centre: 2, floorAt: 3, floorWeight: 0 },
};

const one = (v: string | string[] | undefined): string | undefined =>
  typeof v === 'string' ? v : undefined;

export function toSignals(answers: QuizAnswers, seed: string): Signals {
  const genre: Record<string, number> = {};
  const signals: Signals = { genre, seed };

  const want = one(answers.want);
  if (want) signals.effect = { axis: want, ...EFFECT };

  const pace = one(answers.pace);
  if (pace && PACE[pace]) {
    const [target, below, above] = PACE[pace];
    signals.pace = { target, below, above, weight: AXIS_WEIGHT };
  }

  const attention = one(answers.attention);
  if (attention && ATTENTION[attention]) {
    const [target, below, above] = ATTENTION[attention];
    signals.attention = { target, below, above, weight: AXIS_WEIGHT };
  }

  const approach = one(answers.approach);
  if (approach && FAME[approach as keyof typeof FAME]) {
    signals.fame = FAME[approach as keyof typeof FAME];
  }

  const avoid = Array.isArray(answers.avoid) ? answers.avoid : answers.avoid ? [answers.avoid] : [];
  // "I'm up for anything" is exclusive in the UI, but a stale payload could carry both.
  if (!avoid.includes('anything')) {
    const penalties: { axis: string; weight: number }[] = [];
    for (const a of avoid) {
      // A hard no never fights the want answer. The quiz blocks the pairing in the UI, but
      // this is the guard that matters: answers also arrive from a stored quiz_session on
      // refresh, and one written before the block existed can still carry the conflict.
      // Scoring both would return the incoherent middle rather than either thing asked for.
      if (want && (AVOID_EFFECTS[a] ?? null) === (want as string)) continue;
      for (const [g, w] of Object.entries(AVOID_GENRES[a] ?? {})) genre[g] = (genre[g] ?? 0) + w;
      const axis = AVOID_EFFECTS[a];
      if (axis) penalties.push({ axis, weight: AVOID_EFFECT_WEIGHT });
    }
    if (penalties.length) signals.effectPenalty = penalties;
    if (avoid.includes('long')) signals.long = LONG;
    if (avoid.includes('old')) signals.old = OLD;
  }

  return signals;
}

/**
 * Signals for the movie-based quiz (Flow 2).
 *
 * The spec requires matches to come from the user's stated reasons, NOT from genre, so
 * the user's answers contribute no genre weight at all here. The source movie's own
 * genres get a deliberately mild nudge — just enough that the shortlist isn't drawn at
 * random from 12,000 movies — and the AI does the actual matching on their reasons.
 *
 * Deliberately carries no `effect`: there is no want answer to name an axis, and scoring
 * one arbitrarily would fight the source movie's own character.
 */
export function toSimilarSignals(sourceGenres: string[], seed: string): Signals {
  const genre: Record<string, number> = {};
  for (const g of sourceGenres) genre[g] = 1;
  return { genre, seed };
}
