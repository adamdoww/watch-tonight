-- "Nothing old" must bury pre-1990 movies WITHOUT removing them, and must bury an older
-- one deeper than a nearly-new one. Architecture rule 1: answers score, they never filter.
begin;
set local role postgres;

insert into auth.users (id) values ('55555555-5555-5555-5555-555555555555');
insert into service (id,name) values ('netflix','Netflix');
insert into country_service values ('GB','netflix');
insert into genre (id,name) values ('drama','Drama');

insert into profile (id,name,email,country_code)
  values ('55555555-5555-5555-5555-555555555555','Adam','old@e.com','GB');
insert into user_service values ('55555555-5555-5555-5555-555555555555','netflix');

-- All four are identical apart from release_year, so the year term is the ONLY thing that
-- can separate them. `modern` is deliberately the LOWEST rated: if it wins once the hard
-- no is ticked, the penalty is genuinely outweighing a rating advantage rather than
-- riding along with one.
insert into movie (id,title,release_year,runtime,rating,pace,attention,fame,fx_at) values
  ('modern',  'Brand New',  2020, 100, 70, 3, 3, 3, now()),
  ('eighties','Late Old',   1989, 100, 78, 3, 3, 3, now()),
  ('seventies','Older',     1975, 100, 78, 3, 3, 3, now()),
  ('fifties', 'Much Older', 1955, 100, 78, 3, 3, 3, now());

insert into movie_genre values
  ('modern','drama'),('eighties','drama'),('seventies','drama'),('fifties','drama');
insert into availability (movie_id,service_id,country_code,type) values
  ('modern','netflix','GB','subscription'),
  ('eighties','netflix','GB','subscription'),
  ('seventies','netflix','GB','subscription'),
  ('fifties','netflix','GB','subscription');

do $$
declare
  n_plain int; n_old int; top_old text;
  s_eighties numeric; s_seventies numeric; s_fifties numeric; s_modern numeric;
  plain jsonb := '{"genre":{},"seed":"t"}';
  -- Exactly what toSignals emits for avoid:['old'] — see OLD in src/quiz/scoring.ts.
  old   jsonb := '{"genre":{},"old":{"threshold":1990,"penalty":8,"slope":10},"seed":"t"}';
begin
  -- 1. RULE 1: ticking the hard no removes nothing. This is the assertion that matters
  --    most; if it ever fails, the term has become a filter.
  select count(*) into n_plain from suggest_candidates('55555555-5555-5555-5555-555555555555', plain);
  select count(*) into n_old   from suggest_candidates('55555555-5555-5555-5555-555555555555', old);
  if n_plain <> n_old then
    raise exception 'rule 1 broken: % rows without the hard no, % with it', n_plain, n_old;
  end if;

  -- 2. without it, the best-rated wins even though it is from 1955-1989
  select id into top_old from suggest_candidates('55555555-5555-5555-5555-555555555555', plain) limit 1;
  if top_old = 'modern' then
    raise exception 'baseline wrong: the modern movie already won before the hard no was ticked';
  end if;

  -- 3. with it, the newest wins despite being 8 rating points worse
  select id into top_old from suggest_candidates('55555555-5555-5555-5555-555555555555', old) limit 1;
  if top_old <> 'modern' then
    raise exception 'expected the post-1990 movie to win, got %', top_old;
  end if;

  select score into s_modern    from suggest_candidates('55555555-5555-5555-5555-555555555555', old) where id = 'modern';
  select score into s_eighties  from suggest_candidates('55555555-5555-5555-5555-555555555555', old) where id = 'eighties';
  select score into s_seventies from suggest_candidates('55555555-5555-5555-5555-555555555555', old) where id = 'seventies';
  select score into s_fifties   from suggest_candidates('55555555-5555-5555-5555-555555555555', old) where id = 'fifties';

  -- 4. a post-1990 movie is not touched at all
  if s_modern <= s_eighties then
    raise exception 'the 2020 movie (%) should outscore the 1989 one (%)', s_modern, s_eighties;
  end if;

  -- 5. THE SLOPE: older is buried deeper. A cliff would score these three identically,
  --    which is the behaviour this term deliberately does not have.
  if not (s_eighties > s_seventies and s_seventies > s_fifties) then
    raise exception 'slope broken: 1989=% 1975=% 1955=%', s_eighties, s_seventies, s_fifties;
  end if;

  -- 6. the penalty has REAL WEIGHT. The dead `minYear` term caps at -3, and question 4 was
  --    nearly a no-op until 2026-09-06 for exactly that reason. 1989 alone must cost more
  --    than 3 points, or this answer is decoration.
  if (s_eighties - (s_modern - 1.0)) > -3 and (s_modern - s_eighties) < 3 then
    raise exception 'penalty too weak to matter: modern=% eighties=%', s_modern, s_eighties;
  end if;

  -- 'PASSED' in caps deliberately: run.sh greps for PASSED|FAILED|ERROR, so a test that
  -- reports in lower case runs, passes, and shows NOTHING. Which is what this one did.
  raise notice 'AVOID OLD PASSED: 6 assertions (rows %, modern % eighties % seventies % fifties %)',
    n_old, s_modern, s_eighties, s_seventies, s_fifties;
end $$;

rollback;
