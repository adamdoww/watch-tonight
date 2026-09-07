-- A ninth effect axis: "to make me fall in love", added to question 1 by Adam 2026-09-06.
--
-- Same contract as the other eight (see 20260904120000_movie_effects.sql): 0..100, "share
-- of viewers who actually react this way", nullable so an unscored movie scores neutrally.
-- The scale is defined by scripts/lib/effects.ts.
--
-- Its own column rather than a reading of fx_smile or fx_cry, because it is a different
-- reaction: a tragic love story is high on cry and LOW here, and a warm comedy is high on
-- smile and low here. That distinction is exactly what genre could not make either.
alter table movie add column fx_love smallint;

alter table movie
  add constraint movie_fx_love_range check (fx_love is null or fx_love between 0 and 100);
