-- The eight effect axes behind question 1, "What do you want from tonight's movie?".
--
-- Measured problem: genre cannot answer what a quiz answer actually asks. Scored against
-- the 83 researched verdicts in scripts/lib/tearjerker-verdicts.ts, the drafted `cry`
-- genre weights rank at AUC 0.492 — a coin flip once you are inside drama. Three Billboards
-- and The Girl with the Dragon Tattoo are both `crime drama`, both rating ~78, identical
-- pace, attention and fame; one belongs under "make me cry" and one does not, and no column
-- the catalog held could tell them apart. These eight can: the same scoring pass ranks that
-- set at AUC 0.900.
--
-- 0..100, "share of viewers who actually have this reaction". NOT a genre tag and not a
-- quality score. The scale is defined by scripts/lib/effects.ts; that file is the
-- definition, exactly as lib/anchors.ts is the definition of pace/attention/fame.
--
-- NULLABLE ON PURPOSE, same reasoning as movie_axes: an unscored movie must score
-- neutrally rather than badly. Note these behave better than pace/attention did — a movie
-- the model does not know comes back LOW on every axis rather than null, so it simply never
-- surfaces. Measured: 0% of movies the model had never heard of reached 60 on any axis.
alter table movie
  add column fx_edge      smallint,
  add column fx_adventure smallint,
  add column fx_laugh     smallint,
  add column fx_smile     smallint,
  add column fx_cry       smallint,
  add column fx_scare     smallint,
  add column fx_mindblown smallint,
  add column fx_getaway   smallint,
  -- 'reception' = the model knows how audiences reacted; 'premise' = it knows roughly what
  -- the movie is but is inferring; 'none' = it has never heard of it. Kept so a later pass
  -- can re-score only the inferred ones without paying for the whole catalog again.
  add column fx_confidence text,
  add column fx_at         timestamptz;

alter table movie
  add constraint movie_fx_range check (
    (fx_edge      is null or fx_edge      between 0 and 100) and
    (fx_adventure is null or fx_adventure between 0 and 100) and
    (fx_laugh     is null or fx_laugh     between 0 and 100) and
    (fx_smile     is null or fx_smile     between 0 and 100) and
    (fx_cry       is null or fx_cry       between 0 and 100) and
    (fx_scare     is null or fx_scare     between 0 and 100) and
    (fx_mindblown is null or fx_mindblown between 0 and 100) and
    (fx_getaway   is null or fx_getaway   between 0 and 100)),
  add constraint movie_fx_confidence check (
    fx_confidence is null or fx_confidence in ('reception', 'premise', 'none'));

-- The scoring run is capped and resumable, so it repeatedly asks for the next slice of
-- unscored movies. Partial index keeps that cheap as the unscored set shrinks — same
-- pattern as movie_unenriched_idx.
create index movie_unscored_idx on movie (id) where fx_at is null;

-- No RLS change: these are columns on `movie`, which is already covered by the catalog
-- policy (readable by any authenticated user, written only by the service role).
