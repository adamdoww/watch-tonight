-- Two entries of one series, same release year. The ordinal decides, not the show id.
begin;

insert into auth.users (id) values ('ffffffff-0000-0000-0000-00000000f001');
insert into service (id, name) values ('netflix', 'Netflix');
insert into country_service values ('GB', 'netflix');
insert into profile (id, country_code) values ('ffffffff-0000-0000-0000-00000000f001', 'GB');
insert into user_service values ('ffffffff-0000-0000-0000-00000000f001', 'netflix');

/*
 * ⚠ THE IDS ARE CHOSEN TO SORT AGAINST THE ANSWER. 'a_second' sorts before 'b_first', so
 * the old ordering — release_year then id — returned the SECOND film. If this test ever
 * passes with the ordinal removed, the ids have stopped doing their job.
 */
insert into movie (id, title, release_year, rating) values
  ('a_second', 'Chapter Two', 2021, 80),
  ('b_first',  'Chapter One', 2021, 80);

insert into availability (movie_id, service_id, country_code, type) values
  ('a_second', 'netflix', 'GB', 'subscription'),
  ('b_first',  'netflix', 'GB', 'subscription');

insert into movie_series (movie_id, series_qid, series_label, ordinal, chosen) values
  ('a_second', 'Q999', 'Chapters', 2, true),
  ('b_first',  'Q999', 'Chapters', 1, true);

do $$
declare ids text[];
begin
  select array_agg(id) into ids
  from suggest_candidates('ffffffff-0000-0000-0000-00000000f001', '{}'::jsonb, '{}', 30);

  -- One entry for the series, and it is the one the ordinal calls first.
  if ids is distinct from array['b_first'] then
    raise exception 'ORDINAL TIEBREAK FAILED: expected b_first alone, got %', ids;
  end if;
  raise notice 'ORDINAL TIEBREAK PASSED: same year, ordinal 1 shown over a lower show id';
end $$;

-- With no ordinals at all — 16% of Wikidata links — it falls through to the id exactly as
-- it did before, which is arbitrary but deterministic. Asserted so the fallback is not
-- quietly broken by a later edit.
update movie_series set ordinal = null where series_qid = 'Q999';

do $$
declare ids text[];
begin
  select array_agg(id) into ids
  from suggest_candidates('ffffffff-0000-0000-0000-00000000f001', '{}'::jsonb, '{}', 30);
  if ids is distinct from array['a_second'] then
    raise exception 'ORDINAL FALLBACK FAILED: expected the id to decide, got %', ids;
  end if;
  raise notice 'ORDINAL FALLBACK PASSED: no ordinal falls through to the id as before';
end $$;

rollback;
