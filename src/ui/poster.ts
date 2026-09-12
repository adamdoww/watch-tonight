/**
 * The shape every poster tile in this app is drawn at.
 *
 * Not 2:3, which is what a movie poster is supposed to be. Sampling 200 catalog posters
 * says only 19% of this art actually is: 42% is 3:4, 33% is 1.401, with a tail either
 * side. A 2:3 tile therefore has to crop about four posters in five, and it crops them
 * on the left and right, where the lettering is — that is what took the I off
 * "Interstellar".
 *
 * 1.4 sits in the middle of the spread, so the worst horizontal crop drops from 5.5% a
 * side to 2.4% — around 3pt, less than a poster's own margin — and the 19% that are 2:3
 * give up 3.3% off the top and bottom instead, which is sky rather than type.
 *
 * This is a workaround for bad source art, not a fix. See the note in CLAUDE.md.
 *
 * It lives here rather than in a screen because two grids now draw posters — the Library
 * and onboarding's "already seen" step — and a measured constant with two copies is the
 * kind of thing that drifts the first time either one is touched.
 */
export const POSTER_RATIO = 1.4;
