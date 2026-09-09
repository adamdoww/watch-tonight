-- The synopsis column, and the one thing it exists to guarantee: a movie with a real
-- Wikipedia synopsis returns THAT, and a movie without one still returns its overview.
--
-- The second half is the half that matters. 46 of the 246 movies this was built for were
-- REJECTED by the generator's validator and keep the overview they had, so "falls back
-- silently" is a shipped behaviour, not an edge case.
begin;
set local role postgres;

insert into auth.users (id) values ('66666666-6666-6666-6666-666666666666');
insert into service (id,name) values ('netflix','Netflix');
insert into country_service values ('IT','netflix');
insert into genre (id,name) values ('drama','Drama');

insert into profile (id,name,email,country_code)
  values ('66666666-6666-6666-6666-666666666666','Adam','syn@e.com','IT');
insert into user_service values ('66666666-6666-6666-6666-666666666666','netflix');

insert into movie (id,title,release_year,runtime,rating,overview,synopsis,fx_cry,fx_at) values
  -- the case this was built for: a thin overview, replaced
  ('thin',  'Thin One',  2015, 100, 70, 'He has schizophrenia.', 'A mathematician unravels.', 80, now()),
  -- rejected by the validator, so no synopsis was ever written: must keep its overview
  ('kept',  'Kept One',  2015, 100, 70, 'A good long overview that was left alone.', null, 80, now()),
  -- nothing at all from either source: must not become the empty string
  ('none',  'None One',  2015, 100, 70, null, null, 80, now());

insert into movie_genre values ('thin','drama'),('kept','drama'),('none','drama');
insert into availability (movie_id,service_id,country_code,type) values
  ('thin','netflix','IT','subscription'),
  ('kept','netflix','IT','subscription'),
  ('none','netflix','IT','subscription');

do $$
declare
  r record;
  sig jsonb := '{"genre":{},"effect":{"axis":"cry","weight":25,"noMatchUnder":25,"noMatch":5},"seed":"t"}';
begin
  select * into r from suggest_candidates('66666666-6666-6666-6666-666666666666', sig) where id='thin';
  if r.overview is distinct from 'A mathematician unravels.' then
    raise exception 'SYNOPSIS FAILED: expected the synopsis, got %', r.overview;
  end if;

  select * into r from suggest_candidates('66666666-6666-6666-6666-666666666666', sig) where id='kept';
  if r.overview is distinct from 'A good long overview that was left alone.' then
    raise exception 'FALLBACK FAILED: a movie with no synopsis must keep its overview, got %', r.overview;
  end if;

  select * into r from suggest_candidates('66666666-6666-6666-6666-666666666666', sig) where id='none';
  if r.overview is not null then
    raise exception 'NULL FAILED: both null should stay null, got %', r.overview;
  end if;

  -- The catalog mapper writes `overview` on every populate. If it ever also wrote
  -- `synopsis`, every generated line would be destroyed by the next sync. Nothing in the
  -- schema can enforce that, so this asserts the column exists to BE separate.
  if (select count(*) from information_schema.columns
      where table_name='movie' and column_name in ('synopsis','synopsis_at')) <> 2 then
    raise exception 'COLUMN FAILED: synopsis and synopsis_at must both exist';
  end if;

  raise notice 'SYNOPSIS PASSED: synopsis wins, overview is the fallback, both-null stays null, columns exist';
end $$;

rollback;
