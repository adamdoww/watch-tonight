-- The franchise rule: what counts as a series, which entry is shown, and the one thing
-- that would quietly wreck the shortlist if it were wrong.
begin;
set local role postgres;

insert into auth.users (id) values ('44444444-4444-4444-4444-444444444444');
insert into service (id,name) values ('netflix','Netflix');
insert into country_service values ('IT','netflix');
insert into genre (id,name) values ('adventure','Adventure');

insert into profile (id,name,email,country_code)
  values ('44444444-4444-4444-4444-444444444444','Adam','series@e.com','IT');
insert into user_service values ('44444444-4444-4444-4444-444444444444','netflix');

-- A trilogy where the BEST entry is the middle one, so "ranks on its best member, shows
-- the earliest" is actually being tested rather than coinciding with the score order.
-- Two standalone movies sit between them on rating, so a broken collapse is visible.
insert into movie (id,title,release_year,runtime,rating,fame,fx_adventure,fx_at) values
  ('ring1','The Ring Quest',            2001,178,84,4,90,now()),
  ('ring2','The Ring Quest: Two Towers',2002,179,86,4,92,now()),
  ('ring3','The Ring Quest: The End',   2003,201,88,4,94,now()),
  ('solo1','A Lone Voyage',             2010,120,85,3,88,now()),
  ('solo2','Another Lone Voyage',       2011,120,83,3,86,now());

insert into availability (movie_id,service_id,country_code,type) values
  ('ring1','netflix','IT','subscription'),('ring2','netflix','IT','subscription'),
  ('ring3','netflix','IT','subscription'),('solo1','netflix','IT','subscription'),
  ('solo2','netflix','IT','subscription');

insert into movie_series (movie_id,series_qid,series_label,series_types,chosen) values
  ('ring1','Q1','The Ring Quest','{film series}',true),
  ('ring2','Q1','The Ring Quest','{film series}',true),
  ('ring3','Q1','The Ring Quest','{film series}',true);

-- 1. The umbrella rule, on the real labels and types measured in the live catalog.
do $$
begin
  if not series_is_umbrella('Walt Disney Animation Studios feature film','{animated film series}') then
    raise exception 'UMBRELLA FAILED: studio output is not a franchise';
  end if;
  if not series_is_umbrella('Marvel Cinematic Universe','{film franchise,media franchise,shared universe}') then
    raise exception 'UMBRELLA FAILED: rule 6 says the MCU is not a series';
  end if;
  -- The one no label pattern would ever catch: 31 of the best movies in the catalog,
  -- wearing a name that reads exactly like a franchise.
  if not series_is_umbrella('BBC''s 100 Greatest Films of the 21st Century','{Wikimedia list article}') then
    raise exception 'UMBRELLA FAILED: a ranked list is not a franchise';
  end if;
  if not series_is_umbrella('list of Pixar films','{Wikimedia list article}') then
    raise exception 'UMBRELLA FAILED: "list of" is not a franchise';
  end if;
  if not series_is_umbrella('Batman in film','{film series}') then
    raise exception 'UMBRELLA FAILED: "in film" is a subject, not a franchise';
  end if;
  if not series_is_umbrella('The Infinity Saga','{brand,film series}') then
    raise exception 'UMBRELLA FAILED: a saga spanning franchises is not one';
  end if;
  -- And the other direction: real franchises must survive, including the two typed
  -- `fictional universe`, which is deliberately NOT a rejected type.
  if series_is_umbrella('Iron Man','{film series}') then
    raise exception 'UMBRELLA FAILED: Iron Man 1/2/3 IS a series';
  end if;
  if series_is_umbrella('The Conjuring Universe','{fictional universe,film franchise}') then
    raise exception 'UMBRELLA FAILED: The Conjuring is a collapse we want';
  end if;
  if series_is_umbrella('MonsterVerse','{film series,fictional universe}') then
    raise exception 'UMBRELLA FAILED: MonsterVerse is a collapse we want';
  end if;
  raise notice 'UMBRELLA PASSED: umbrellas rejected, franchises kept';
end $$;

-- 1b. A critic's or a director's grouping of UNRELATED movies is not a series either.
--     Adam's rule: only ACTUAL series collapse. Wikidata types these identically to real
--     trilogies, so the test is whether the name is taken FROM the movies or invented to
--     describe them.
do $$
begin
  insert into movie (id,title,release_year) values
    ('rc1','Romeo + Juliet',1996),('rc2','Moulin Rouge!',2001),
    ('gh1','Breaking the Waves',1996),('gh2','Dancer in the Dark',2000),
    ('vg1','Sympathy for Mr. Vengeance',2002),('vg2','Lady Vengeance',2005),
    ('dk1','Batman Begins',2005),('dk2','The Dark Knight',2008),
    ('do1','A Fistful of Dollars',1964),('do2','For a Few Dollars More',1965);
  insert into movie_series (movie_id,series_qid,series_label,series_types) values
    ('rc1','Qrc','The Red Curtain Trilogy','{film trilogy}'),
    ('rc2','Qrc','The Red Curtain Trilogy','{film trilogy}'),
    ('gh1','Qgh','Golden Heart trilogy','{film trilogy}'),
    ('gh2','Qgh','Golden Heart trilogy','{film trilogy}'),
    ('vg1','Qvg','The Vengeance Trilogy','{film trilogy}'),
    ('vg2','Qvg','The Vengeance Trilogy','{film trilogy}'),
    ('dk1','Qdk','The Dark Knight trilogy','{film trilogy}'),
    ('dk2','Qdk','The Dark Knight trilogy','{film trilogy}'),
    ('do1','Qdo','Dollars Trilogy','{film trilogy}'),
    ('do2','Qdo','Dollars Trilogy','{film trilogy}');

  if not series_is_loose_grouping('Qrc','The Red Curtain Trilogy') then
    raise exception 'LOOSE FAILED: Romeo + Juliet and Moulin Rouge! are not a series';
  end if;
  if not series_is_loose_grouping('Qgh','Golden Heart trilogy') then
    raise exception 'LOOSE FAILED: a director theme is not a series';
  end if;
  -- The one that proves articles must NOT be stripped: reduced to "Vengeance" this would
  -- match Lady Vengeance and the grouping would survive.
  if not series_is_loose_grouping('Qvg','The Vengeance Trilogy') then
    raise exception 'LOOSE FAILED: The Vengeance Trilogy must not match Lady Vengeance';
  end if;
  -- And real trilogies, typed identically, must survive.
  if series_is_loose_grouping('Qdk','The Dark Knight trilogy') then
    raise exception 'LOOSE FAILED: The Dark Knight trilogy IS a series';
  end if;
  if series_is_loose_grouping('Qdo','Dollars Trilogy') then
    raise exception 'LOOSE FAILED: the Dollars Trilogy IS a series';
  end if;
  -- The two banners no rule can express.
  if not series_is_loose_grouping('Q5325474','Ealing comedies') then
    raise exception 'LOOSE FAILED: Ealing comedies is a studio era, not a franchise';
  end if;

  perform resolve_movie_series();
  if exists (select 1 from movie_series where movie_id in ('rc1','rc2','gh1','gh2','vg1','vg2') and chosen) then
    raise exception 'LOOSE FAILED: a loose grouping must resolve to NO series';
  end if;
  if not exists (select 1 from movie_series where movie_id = 'dk2' and chosen) then
    raise exception 'LOOSE FAILED: The Dark Knight must still resolve to its trilogy';
  end if;

  delete from movie_series where movie_id in ('rc1','rc2','gh1','gh2','vg1','vg2','dk1','dk2','do1','do2');
  delete from movie where id in ('rc1','rc2','gh1','gh2','vg1','vg2','dk1','dk2','do1','do2');
  raise notice 'LOOSE PASSED: director trilogies and banners rejected, real trilogies kept';
end $$;

-- 2. Resolution, on Adam's six documented cases with their real Wikidata labels and types.
do $$
declare got text;
begin
  insert into movie (id,title,release_year) values
    ('im2','Iron Man 2',2010),
    ('aou','Avengers: Age of Ultron',2015),
    ('trolls','Trolls Band Together',2023),
    ('batret','Batman Returns',1992),
    ('dp2','Deadpool 2',2018),
    ('capm','Captain Marvel',2019),
    ('esb','The Empire Strikes Back',1980),
    -- Members that only exist so the "most in our catalog" counts are realistic.
    ('im1','Iron Man',2008),('im3','Iron Man 3',2013),
    ('xm1','X-Men',2000),('xm2','X2',2003),('xm3','X-Men: The Last Stand',2006),
    ('dp1','Deadpool',2016),('sw1','Star Wars',1977),('swt','Star Wars: The Force Awakens',2015);

  insert into movie_series (movie_id,series_qid,series_label,series_types) values
    ('im2','Qmcu','Marvel Cinematic Universe','{shared universe}'),
    ('im2','Qsaga','The Infinity Saga','{brand,film series}'),
    ('im2','Qim','Iron Man','{film series}'),
    ('im1','Qim','Iron Man','{film series}'), ('im3','Qim','Iron Man','{film series}'),
    ('aou','Qmcu','Marvel Cinematic Universe','{shared universe}'),
    ('aou','Qav','Avengers','{film series}'),
    ('trolls','Qdw','DreamWorks Animation feature films','{animated film series}'),
    ('trolls','Qtr','Trolls','{animated film series}'),
    ('batret','Qbif','Batman in film','{film series}'),
    ('batret','Qbat','Batman','{film series}'),
    -- The case member count alone gets wrong: X-Men is the bigger series here.
    ('dp2','Qxm','X-Men','{film series}'), ('dp2','Qdp','Deadpool','{film series}'),
    ('dp1','Qdp','Deadpool','{film series}'),
    ('xm1','Qxm','X-Men','{film series}'),('xm2','Qxm','X-Men','{film series}'),
    ('xm3','Qxm','X-Men','{film series}'),
    -- Every label an umbrella, so this one must end up in NO series at all.
    ('capm','Qmcu','Marvel Cinematic Universe','{shared universe}'),
    ('capm','Qsaga','The Infinity Saga','{brand,film series}'),
    -- Its title contains neither label, so member count has to decide.
    ('esb','Qsw','Star Wars','{film series}'),
    ('esb','Qswo','Star Wars original trilogy','{film series}'),
    ('sw1','Qsw','Star Wars','{film series}'),('swt','Qsw','Star Wars','{film series}'),
    ('sw1','Qswo','Star Wars original trilogy','{film series}');

  perform resolve_movie_series();

  select series_qid into got from movie_series where movie_id='im2' and chosen;
  if got is distinct from 'Qim' then raise exception 'RESOLVE FAILED: Iron Man 2 -> %', got; end if;
  select series_qid into got from movie_series where movie_id='aou' and chosen;
  if got is distinct from 'Qav' then raise exception 'RESOLVE FAILED: Age of Ultron -> %', got; end if;
  select series_qid into got from movie_series where movie_id='trolls' and chosen;
  if got is distinct from 'Qtr' then raise exception 'RESOLVE FAILED: Trolls -> %', got; end if;
  select series_qid into got from movie_series where movie_id='batret' and chosen;
  if got is distinct from 'Qbat' then raise exception 'RESOLVE FAILED: Batman Returns -> %', got; end if;
  -- Title beats member count: 2 Deadpools against 4 X-Men.
  select series_qid into got from movie_series where movie_id='dp2' and chosen;
  if got is distinct from 'Qdp' then raise exception 'RESOLVE FAILED: Deadpool 2 -> % (should beat X-Men on its own name)', got; end if;
  -- No title match, so member count decides: 3 Star Wars against 2 in the trilogy.
  select series_qid into got from movie_series where movie_id='esb' and chosen;
  if got is distinct from 'Qsw' then raise exception 'RESOLVE FAILED: Empire Strikes Back -> % (a trilogy must not split the saga)', got; end if;
  -- The one that makes "disliking one entry suppresses the series" safe to build.
  select series_qid into got from movie_series where movie_id='capm' and chosen;
  if got is not null then raise exception 'RESOLVE FAILED: Captain Marvel must resolve to NO series, got %', got; end if;

  raise notice 'RESOLVE PASSED: all six documented cases, plus Empire Strikes Back';
end $$;

-- Undo the resolution fixture: the collapse tests below run on the trilogy at the top,
-- whose chosen flags were set by hand.
delete from movie_series where movie_id in
  ('im1','im2','im3','aou','trolls','batret','dp1','dp2','capm','esb','xm1','xm2','xm3','sw1','swt');
delete from movie where id in
  ('im1','im2','im3','aou','trolls','batret','dp1','dp2','capm','esb','xm1','xm2','xm3','sw1','swt');

-- 3. The collapse itself.
do $$
declare n int; n_ring int; first_id text; ring_rank int; solo_rank int;
  sig jsonb := '{"genre":{},"effect":{"axis":"adventure","weight":25,"noMatchUnder":25,"noMatch":5},"seed":"t"}';
begin
  select count(*) into n from suggest_candidates('44444444-4444-4444-4444-444444444444', sig);
  if n <> 3 then
    raise exception 'COLLAPSE FAILED: 3 trilogy entries + 2 standalones should return 3 rows, got %', n;
  end if;

  select count(*) into n_ring from suggest_candidates('44444444-4444-4444-4444-444444444444', sig)
    where id like 'ring%';
  if n_ring <> 1 then
    raise exception 'COLLAPSE FAILED: the trilogy must appear once, got % entries', n_ring;
  end if;

  select id into first_id from suggest_candidates('44444444-4444-4444-4444-444444444444', sig)
    where id like 'ring%';
  if first_id <> 'ring1' then
    raise exception 'COLLAPSE FAILED: the earliest unwatched entry should show, got %', first_id;
  end if;

  -- Ranks on its BEST member. ring3 scores highest of anything here, so the trilogy must
  -- outrank both standalones even though the row shown is the lower-scoring ring1.
  select r into ring_rank from (
    select id, row_number() over (order by score desc) r
    from suggest_candidates('44444444-4444-4444-4444-444444444444', sig)) t where id = 'ring1';
  select r into solo_rank from (
    select id, row_number() over (order by score desc) r
    from suggest_candidates('44444444-4444-4444-4444-444444444444', sig)) t where id = 'solo1';
  if ring_rank >= solo_rank then
    raise exception 'COLLAPSE FAILED: series should rank on its best member (ring #%, solo #%)', ring_rank, solo_rank;
  end if;

  raise notice 'COLLAPSE PASSED: trilogy shows once, shows the first, ranks on its best';
end $$;

-- 4. Watched the first one, so the next one is what to watch tonight.
do $$
declare shown text; n int;
  sig jsonb := '{"genre":{},"effect":{"axis":"adventure","weight":25,"noMatchUnder":25,"noMatch":5},"seed":"t"}';
begin
  insert into user_movie (user_id,movie_id,state)
    values ('44444444-4444-4444-4444-444444444444','ring1','watched');
  select id into shown from suggest_candidates('44444444-4444-4444-4444-444444444444', sig)
    where id like 'ring%';
  if shown <> 'ring2' then
    raise exception 'SEQUEL FAILED: seen the first, should be offered the second, got %', shown;
  end if;

  -- Decision 3: a PENDING predecessor does not block the sequel either.
  update user_movie set state='pending', pending_since=now()
    where user_id='44444444-4444-4444-4444-444444444444' and movie_id='ring1';
  insert into user_movie (user_id,movie_id,state)
    values ('44444444-4444-4444-4444-444444444444','ring2','watched');
  select id into shown from suggest_candidates('44444444-4444-4444-4444-444444444444', sig)
    where id like 'ring%';
  if shown <> 'ring3' then
    raise exception 'SEQUEL FAILED: pending first + watched second should offer the third, got %', shown;
  end if;

  select count(*) into n from suggest_candidates('44444444-4444-4444-4444-444444444444', sig);
  if n <> 3 then
    raise exception 'SEQUEL FAILED: standalones must be unaffected, expected 3 rows, got %', n;
  end if;
  -- Removing it from the library puts it BACK. "Earliest unwatched" is derived on every
  -- query rather than stored, and removeFromLibrary() is a plain delete that writes no
  -- suppression row, so the movie re-enters the pool and is the earliest again. Anything
  -- that cached a per-series "you are up to number 2" pointer would fail here.
  delete from user_movie where user_id='44444444-4444-4444-4444-444444444444';
  select id into shown from suggest_candidates('44444444-4444-4444-4444-444444444444', sig)
    where id like 'ring%';
  if shown <> 'ring1' then
    raise exception 'SEQUEL FAILED: removed from the library, the first should return, got %', shown;
  end if;
  raise notice 'SEQUEL PASSED: earliest UNWATCHED wins, pending does not block, removal restores it';
end $$;

-- 5. THE TRAP. Most of the catalog is in no series at all. If the collapse groups on a
--    bare null key, every unseriesed movie folds into one row and the shortlist comes
--    back with about ten movies in it.
do $$
declare n int;
  sig jsonb := '{"genre":{},"seed":"t"}';
begin
  delete from movie_series;
  select count(*) into n from suggest_candidates('44444444-4444-4444-4444-444444444444', sig);
  if n <> 5 then
    raise exception 'NULL KEY FAILED: with no series rows at all, every movie must stand alone — expected 5, got %', n;
  end if;
  raise notice 'NULL KEY PASSED: movies with no series are not collapsed together';
end $$;

rollback;
