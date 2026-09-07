/**
 * Adam's calibration labels. These are the scale.
 *
 * Every number here came from Adam directly. Nothing in this file is inferred, and
 * nothing may be added to it without him rating it — the whole point is that the
 * enrichment pass encodes his taste rather than the model's.
 *
 * Pinned by title AND year: the catalog holds two Aladdins, two Lion Kings, two Mulans,
 * and a "Drive (2019)" that is not the one you are thinking of.
 *
 * Gaps he has not yet rated: attention 2, fame 2.
 *
 * Unresolved: Fight Club's pace (he rated 2 but hedged; the model says 5), and Toy
 * Story 3 against Shrek 5, which are two points apart for similar movies.
 */
export type Anchor = {
  title: string;
  year: number;
  pace?: number;
  attention?: number;
  fame?: number;
};

/** pace: how relentlessly it keeps moving. attention: how much focus it needs. */
export const ANCHORS: Anchor[] = [
  // Adam's floor for pace. Neither is in the catalog; anchors are prompt text, not rows.
  { title: "Schindler's List",        year: 1993, pace: 1 },
  { title: 'Oppenheimer',             year: 2023, pace: 1 },

  { title: 'The Lord of the Rings: The Fellowship of the Ring', year: 2001, pace: 2, attention: 4, fame: 5 },
  { title: 'Fight Club',              year: 1999, pace: 2, attention: 5, fame: 5 },
  { title: 'Interstellar',            year: 2014, pace: 3, attention: 5, fame: 5 },
  { title: 'Knives Out',              year: 2019, pace: 3, attention: 4, fame: 3 },
  { title: 'Django Unchained',        year: 2012, pace: 3, attention: 4 },
  { title: 'Toy Story',               year: 1995, pace: 3, attention: 1, fame: 5 },
  { title: 'The Conjuring',           year: 2013, pace: 3, attention: 3 },
  { title: 'La La Land',              year: 2016, pace: 3, attention: 3 },
  { title: 'Rocky',                   year: 1976, pace: 3, attention: 3 },
  { title: 'Batman Begins',           year: 2005, pace: 3, attention: 3 },
  { title: 'The Dark Knight',         year: 2008, pace: 4, attention: 4, fame: 5 },
  { title: 'The Matrix',              year: 1999, pace: 4, attention: 4 },
  { title: 'The Wolf of Wall Street', year: 2013, pace: 4, attention: 3 },
  { title: 'The Hangover',            year: 2009, pace: 5, attention: 1, fame: 4 },
  { title: 'Shrek',                   year: 2001, pace: 5, attention: 1 },

  // Fame only. "Never heard of it" is the anchor the scale most needed, and it is the
  // one axis Adam can rate without having watched the movie.
  { title: 'Moon',                 year: 2009, fame: 1 },
  { title: 'The Invisible Guest',  year: 2017, fame: 1 },
  { title: 'The Wild Robot',       year: 2024, fame: 1 },
  { title: 'Lion',                 year: 2016, fame: 1 },
  { title: 'Rush',                 year: 2013, fame: 1 },
  { title: 'A Christmas Prince',   year: 2017, fame: 1 },
  { title: 'Nightcrawler',         year: 2014, fame: 3 },
  { title: 'Klaus',                year: 2019, fame: 3 },
  { title: 'Air Bud',              year: 1997, fame: 3 },
  { title: 'Society of the Snow',  year: 2023, fame: 3 },
];

/**
 * Axis definitions. The build-vs-deliver phrasing was tried and measured WORSE
 * (86% within-1 against 95%), so pace stays defined as movement.
 */
export const AXES = `pace       how relentlessly it keeps moving.
           1 = you notice it is moving slowly while you watch it
           5 = never stops, constant momentum from the first minute
           Pace is NOT quality. A great, acclaimed, much-loved movie is often a 1.
           Never soften a low pace score because a movie is well regarded.
attention  how much focus it needs.
           1 = fine while looking at your phone
           5 = miss a scene and you are lost
fame       how widely known it is.
           1 = almost nobody has heard of it
           5 = a household name almost everyone knows`;

export function anchorLines(as: Anchor[]): string {
  return as
    .map((a) => {
      const bits = [
        a.pace !== undefined ? `pace ${a.pace}` : null,
        a.attention !== undefined ? `attention ${a.attention}` : null,
        a.fame !== undefined ? `fame ${a.fame}` : null,
      ].filter(Boolean).join(', ');
      return `${a.title} (${a.year}) — ${bits}`;
    })
    .join('\n');
}
