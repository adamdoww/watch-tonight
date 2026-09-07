/**
 * The eight effect axes behind question 1 — "What do you want from tonight's movie?"
 *
 * This file is to question 1 what lib/anchors.ts is to pace/attention/fame: it IS the
 * definition of the scale. Every axis asks the same shape of question — of the people who
 * watch this, what share actually have this reaction — because that is the thing genre
 * provably cannot answer.
 *
 * WHY THIS EXISTS, measured 2026-09-04 against the 83 researched verdicts in
 * lib/tearjerker-verdicts.ts (see CLAUDE.md, "The categorisation problem"):
 *
 *   genre weights, the drafted `cry` table    AUC 0.492   <- a coin flip inside drama
 *   rating alone                              AUC 0.706
 *   TV Tropes membership                      AUC 0.606
 *   THIS, on claude-haiku-4-5                 AUC 0.817
 *   THIS, on claude-sonnet-5                  AUC 0.900   p@20 95%, p@30 90%
 *   THIS, on claude-opus-5                    AUC 0.913   <- no better, 3.7x the cost
 *
 * The earlier session measured the same model at 59% and concluded a model cannot do this.
 * That measurement asked for a BINARY yes/no and scored precision at a threshold. The app
 * does not need a threshold, it needs an ORDERING — and the ordering was there all along.
 * Ask for a number, measure with AUC. Do not reintroduce a binary verdict here.
 *
 * Each axis carries an explicit NOT clause. Those are load-bearing: they are what stops
 * the model falling back on genre, which is how the previous attempt failed. Proof it
 * works — What We Do in the Shadows scores laugh 80 and scare 5. One movie, one horror
 * tag, opposite answers. No genre table can express that.
 */
export const EFFECT_AXES = [
  'edge', 'adventure', 'laugh', 'smile', 'cry', 'scare', 'mindblown', 'getaway', 'love',
] as const;
export type EffectAxis = (typeof EFFECT_AXES)[number];

/** Kept in the same order and wording as MAIN_QUIZ's `want` options. */
export const AXIS_DESCRIPTIONS: Record<EffectAxis, string> = {
  edge:      'genuinely tense — gripping the seat, holding their breath',
  adventure: 'taken somewhere — a journey, a world, a sense of scale',
  laugh:     'laughing OUT LOUD, repeatedly',
  smile:     'finishing it feeling warm and lighter than when they started',
  cry:       'visibly tearing up or crying',
  scare:     'genuinely frightened — tense in the dark, jumping, thinking about it in bed',
  mindblown: 'sitting back at the end rethinking what they just watched',
  getaway:   'rooting for someone pulling something off and getting away with it',
  love:      'falling for someone along with the characters — swept up in the romance',
};

export const EFFECTS_SYSTEM = `You estimate, for a movie recommendation engine, how strongly each movie
delivers eight specific EFFECTS ON THE AUDIENCE. For each one, estimate the share of viewers
who actually have that reaction, 0-100.

You are NOT classifying genre, quality or subject matter. A movie's genre tag is weak evidence
at best: plenty of thrillers are not tense, plenty of comedies are not funny, plenty of
devastating dramas leave people dry-eyed. Judge REPORTED AUDIENCE REACTION — what people say
happened to them while watching. Where you know the reception, use it. Where you only know the
premise, say so in 'familiarity' and answer conservatively.

Use the full range. Most movies are under 30 on most axes; a movie is usually strong on one or
two axes and weak on the rest. Do not spread scores evenly, and do not put everything near 50.
An 80+ means this effect is a defining, widely-reported part of the movie's reputation.

The eight axes, and the mistake to avoid on each:

edge       Sustained tension and dread about what happens next.
           NOT loud action or spectacle. A noisy blockbuster where you never fear for anyone is LOW.
adventure  The feeling of being taken somewhere — journey, scale, discovery, a world to be in.
           NOT any action movie. A grounded thriller in one city is LOW however exciting.
laugh      Out-loud, repeated laughter.
           NOT wit, charm or a light tone. A clever comedy people smile at is 40, not 80.
smile      Finishing it feeling warmer and lighter — the feel-good effect.
           NOT the same as funny. Also LOW if the ending leaves people hollow or sad, however lovely.
cry        Actually crying or tearing up.
           NOT bleak, brutal or tragic. Films admired for restraint and detachment are LOW even
           when the subject is devastating. Crying from joy, reunion or triumph counts.
scare      Real fear — tension in the dark, jumps, thinking about it at bedtime.
           NOT gore, disgust or grimness. A gross or disturbing film that never frightens is LOW.
           Campy or dated horror people laugh at is LOW.
mindblown  The end reframes the film, or the idea is genuinely startling — people sit back and rethink.
           NOT merely complicated, confusing, or visually spectacular. A film you follow easily and
           forget is LOW even if it is clever.
getaway    Rooting for someone pulling something off — heists, cons, capers, an outlaw you are on
           the side of. The pleasure of watching them get away with it.
           NOT crime in general. A grim crime drama where everyone is punished and nobody is fun to
           root for is LOW.
love       Being swept up in a romance — chemistry, longing, wanting these two to end up together,
           the swooning feeling of falling alongside them.
           NOT any movie tagged romance. A drama about a marriage ENDING is LOW however well acted.
           A tragic love story that leaves people devastated is LOW here and high on cry — the
           question is whether you fall in love watching it, not whether it moves you. A film with
           a romantic subplot nobody cares about is LOW.`;
