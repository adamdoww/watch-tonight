-- Three axes the catalog could not answer.
--
-- Measured problem: varying a quiz answer barely changed the picks for any question
-- except "what do you want", because that was the only one with a column behind it —
-- genre. Asked about pace, attention or how well known a movie is, the model had no
-- field to reason from and invented a value from two lines of plot summary, so the
-- answers reordered nothing. Storing the axes turns them into something suggest_candidates
-- can actually score against.
--
-- NULLABLE ON PURPOSE. An unlabelled movie must score neutrally, not badly. A NOT NULL
-- column with a default would silently claim every unlabelled movie sits at the default,
-- which is a different and worse lie than admitting we do not know.
--
-- Values are 1..5 on Adam's calibration; the reference labels live in
-- scripts/lib/anchors.ts and are the definition of the scale.
alter table movie
  add column pace        smallint,
  add column attention   smallint,
  add column fame        smallint,
  add column enriched_at timestamptz;

alter table movie
  add constraint movie_pace_range      check (pace      is null or pace      between 1 and 5),
  add constraint movie_attention_range check (attention is null or attention between 1 and 5),
  add constraint movie_fame_range      check (fame      is null or fame      between 1 and 5);

-- The enrichment run is capped and resumable, so it repeatedly asks for the next slice
-- of unlabelled movies. Partial index keeps that cheap as the unlabelled set shrinks.
create index movie_unenriched_idx on movie (id) where enriched_at is null;
