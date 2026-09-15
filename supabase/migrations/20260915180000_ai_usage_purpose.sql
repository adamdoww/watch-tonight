-- What an ai_usage row was spent ON.
--
-- ai_usage is the only measurement of what this app costs to run, and until now every row
-- was a quiz. The nightly sync spends money too — enrichment, effect scores and synopses
-- for the ~20 movies a day it adds — and those rows arrive with user_id and quiz_session_id
-- both null. That already separates catalog work from a quiz, but not one catalog job from
-- another, and the three have very different per-movie costs.
--
-- Deliberately a free text column rather than an enum or a check constraint: a new job
-- should not need a migration to be able to report what it spent.
alter table ai_usage add column purpose text;

comment on column ai_usage.purpose is
  'Which job spent this. null for the quiz (the original and only writer until 2026-09-15); '
  'otherwise the catalog job — enrich, effects, synopses.';
