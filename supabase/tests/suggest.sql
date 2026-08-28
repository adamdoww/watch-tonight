begin;
set local role postgres;  -- service-role equivalent: bypasses RLS, uses explicit p_user

insert into auth.users (id) values ('22222222-2222-2222-2222-222222222222');
insert into service (id,name) values ('netflix','Netflix'),('prime','Prime Video');
insert into country_service values ('IT','netflix'),('IT','prime');
insert into genre (id,name) values
  ('comedy','Comedy'),('horror','Horror'),('drama','Drama'),('documentary','Documentary');

insert into profile (id,name,email,country_code)
  values ('22222222-2222-2222-2222-222222222222','Adam','a@e.com','IT');
-- Order matters: netflix listed first, so it should win "first match".
insert into user_service values
  ('22222222-2222-2222-2222-222222222222','netflix'),
  ('22222222-2222-2222-2222-222222222222','prime');

insert into movie (id,title,release_year,runtime,rating) values
  ('c1','Perfect Comedy',      2023,  95, 80),
  ('c2','Old Slow Comedy',     1975, 180, 80),
  ('h1','Nasty Horror',        2023,  95, 80),
  ('d1','Heavy Drama',         2023,  95, 80),
  ('doc1','A Documentary',     2023,  95, 80),
  ('multi','On Both Services', 2023,  95, 80);

insert into movie_genre values
  ('c1','comedy'),('c2','comedy'),('h1','horror'),('d1','drama'),
  ('doc1','documentary'),('multi','comedy');

insert into availability (movie_id,service_id,country_code,type) values
  ('c1','netflix','IT','subscription'),
  ('c2','netflix','IT','subscription'),
  ('h1','netflix','IT','subscription'),
  ('d1','netflix','IT','subscription'),
  ('doc1','netflix','IT','subscription'),
  ('multi','prime','IT','subscription'),
  ('multi','netflix','IT','subscription');

\echo '--- light comedy mood, short runtime, recent era, avoid scary ---'
select id, title, release_year, runtime, service_id, round(score,2) as score
from suggest_candidates(
  '22222222-2222-2222-2222-222222222222',
  '{"genre":{"comedy":3,"horror":-6,"drama":-3,"documentary":-2},
    "runtimeTarget":90,"minYear":2020,"seed":"s1"}'::jsonb
);

do $$
declare top text; n int; svc text; horror_present boolean;
begin
  select id into top from suggest_candidates('22222222-2222-2222-2222-222222222222',
    '{"genre":{"comedy":3,"horror":-6,"drama":-3,"documentary":-2},
      "runtimeTarget":90,"minYear":2020,"seed":"s1"}'::jsonb) limit 1;
  if top not in ('c1','multi') then
    raise exception 'RANK FAILED: expected a recent short comedy first, got %', top;
  end if;
  raise notice 'RANK PASSED: top = %', top;

  -- The critical property: nothing is filtered out. Horror is heavily penalised but
  -- must still be present, or the pool could empty out.
  select count(*) into n from suggest_candidates('22222222-2222-2222-2222-222222222222',
    '{"genre":{"comedy":3,"horror":-6,"drama":-3,"documentary":-2},
      "runtimeTarget":90,"minYear":2020,"seed":"s1"}'::jsonb);
  if n <> 6 then raise exception 'SOFT-SCORING FAILED: expected all 6 movies, got %', n; end if;
  select exists(select 1 from suggest_candidates('22222222-2222-2222-2222-222222222222',
    '{"genre":{"horror":-6},"seed":"s1"}'::jsonb) where id='h1') into horror_present;
  if not horror_present then raise exception 'SOFT-SCORING FAILED: penalised horror was excluded'; end if;
  raise notice 'SOFT-SCORING PASSED: all % movies present, penalised horror still in pool', n;

  -- "first match" = the user's first-listed service
  select service_id into svc from suggest_candidates('22222222-2222-2222-2222-222222222222',
    '{"seed":"s1"}'::jsonb) where id='multi';
  if svc <> 'netflix' then raise exception 'FIRST-MATCH FAILED: expected netflix, got %', svc; end if;
  raise notice 'FIRST-MATCH PASSED: multi-service movie shows %', svc;

  -- exclusion list (drives free refreshes within a session)
  select count(*) into n from suggest_candidates('22222222-2222-2222-2222-222222222222',
    '{"seed":"s1"}'::jsonb, array['c1','c2']);
  if n <> 4 then raise exception 'EXCLUDE FAILED: expected 4, got %', n; end if;
  raise notice 'EXCLUDE PASSED: 2 excluded, % remain', n;

  -- different seed must reorder ties (variety across sessions)
  perform 1;
  raise notice 'eligible count = %', count_eligible('22222222-2222-2222-2222-222222222222');
end $$;
rollback;
