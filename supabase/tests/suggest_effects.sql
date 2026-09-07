-- Question 1 must reorder the shortlist from the fx_<axis> columns, and must do it
-- WITHOUT removing anything: architecture rule 1 says answers score, never filter.
begin;
set local role postgres;

insert into auth.users (id) values ('33333333-3333-3333-3333-333333333333');
insert into service (id,name) values ('netflix','Netflix');
insert into country_service values ('IT','netflix');
insert into genre (id,name) values ('drama','Drama'),('horror','Horror');

insert into profile (id,name,email,country_code)
  values ('33333333-3333-3333-3333-333333333333','Adam','fx@e.com','IT');
insert into user_service values ('33333333-3333-3333-3333-333333333333','netflix');

-- weeper  is the LOWEST rated, so if it wins the effect term is doing the work.
-- acclaim  is the highest rated and dry-eyed: the acclaimed-but-wrong case.
-- fright   is a scary movie, to prove the axis is selected by the answer.
-- unscored has no fx at all - it must still appear, just far down.
insert into movie (id,title,release_year,runtime,rating,pace,attention,fame,
                   fx_cry,fx_scare,fx_at) values
  ('weeper',  'Quiet Weeper',   2015, 100, 62, 3, 3, 3,  90,  5, now()),
  ('acclaim', 'Cold Masterwork',2015, 100, 88, 3, 3, 3,  10,  5, now()),
  ('fright',  'Real Horror',    2015, 100, 70, 3, 3, 3,   5, 90, now()),
  -- 72, not 84: the rating term clamps at +3, so anything rated 79 or better ties on it
  -- and the jitter decides. Keeping this below the ceiling makes assertion 5 meaningful.
  ('unscored','Never Scored',   2015, 100, 72, null, null, 3, null, null, null);

insert into movie_genre values
  ('weeper','drama'),('acclaim','drama'),('fright','horror'),('unscored','drama');
insert into availability (movie_id,service_id,country_code,type) values
  ('weeper','netflix','IT','subscription'),
  ('acclaim','netflix','IT','subscription'),
  ('fright','netflix','IT','subscription'),
  ('unscored','netflix','IT','subscription');

do $$
declare
  cry_top text; scare_top text; n_cry int; unscored_rank int; unscored_score numeric;
  no_effect_top text;
  sig_cry   jsonb := '{"genre":{},"effect":{"axis":"cry","weight":25,"noMatchUnder":25,"noMatch":5},"seed":"t"}';
  sig_scare jsonb := '{"genre":{},"effect":{"axis":"scare","weight":25,"noMatchUnder":25,"noMatch":5},"seed":"t"}';
begin
  -- 1. the effect term beats a 26-point rating advantage
  select id into cry_top from suggest_candidates(
    '33333333-3333-3333-3333-333333333333', sig_cry) limit 1;
  if cry_top <> 'weeper' then
    raise exception 'EFFECT FAILED: "make me cry" should top out at weeper, got %', cry_top;
  end if;

  -- 2. a different answer reads a different column
  select id into scare_top from suggest_candidates(
    '33333333-3333-3333-3333-333333333333', sig_scare) limit 1;
  if scare_top <> 'fright' then
    raise exception 'EFFECT FAILED: "scare me" should top out at fright, got %', scare_top;
  end if;

  -- 3. RULE 1: nothing is filtered. Every movie is still in the pool, including the
  --    unscored one and the ones scoring 5 on the chosen axis.
  select count(*) into n_cry from suggest_candidates(
    '33333333-3333-3333-3333-333333333333', sig_cry);
  if n_cry <> 4 then
    raise exception 'EFFECT FAILED: scoring must not filter — expected 4 movies, got %', n_cry;
  end if;

  -- 4. an unscored movie ranks low but is present, and is not null-poisoned
  select rank, score into unscored_rank, unscored_score from (
    select id, score, row_number() over (order by score desc) as rank
    from suggest_candidates('33333333-3333-3333-3333-333333333333', sig_cry)) t
  where id = 'unscored';
  if unscored_score is null then
    raise exception 'EFFECT FAILED: a null fx poisoned the score to NULL';
  end if;
  if unscored_rank = 1 then
    raise exception 'EFFECT FAILED: an unscored movie should not lead the shortlist';
  end if;

  -- 5. without an effect signal the term vanishes entirely, so the movie-based quiz
  --    (which sends no axis) still ranks on rating as before.
  select id into no_effect_top from suggest_candidates(
    '33333333-3333-3333-3333-333333333333', '{"genre":{},"seed":"t"}'::jsonb) limit 1;
  if no_effect_top <> 'acclaim' then
    raise exception 'EFFECT FAILED: with no effect signal the best-rated should lead, got %', no_effect_top;
  end if;

  raise notice 'SUGGEST EFFECTS PASSED: cry->weeper, scare->fright, all 4 kept in pool, unscored #% scoring %, no-axis->acclaim',
    unscored_rank, round(unscored_score, 2);
end $$;

-- pace and attention must score NULL as neutral, never as a penalty: 53.6% of the
-- catalog is unlabelled on those axes and a penalty would bury all of it.
do $$
declare with_axes numeric; without_axes numeric;
begin
  select score into without_axes from suggest_candidates(
    '33333333-3333-3333-3333-333333333333',
    '{"genre":{},"seed":"t"}'::jsonb) where id = 'unscored';
  select score into with_axes from suggest_candidates(
    '33333333-3333-3333-3333-333333333333',
    '{"genre":{},"pace":{"target":3,"below":2,"above":2,"weight":3},
      "attention":{"target":4,"below":2,"above":2,"weight":3},"seed":"t"}'::jsonb)
    where id = 'unscored';
  if with_axes <> without_axes then
    raise exception 'AXIS NULL FAILED: an unlabelled movie changed score % -> % when pace/attention were asked for',
      without_axes, with_axes;
  end if;
  raise notice 'AXIS NULL PASSED: unlabelled pace/attention scores neutrally (%)', round(with_axes, 2);
end $$;
-- A hard no must be able to overturn the want term, and must read the effect column
-- rather than the genre tag: "nothing scary" is not "not horror".
do $$
declare top_id text; n int;
  -- "make me laugh", ruling out scary. fright is the horror movie; weeper is not.
  sig jsonb := '{"genre":{},"effect":{"axis":"laugh","weight":25,"noMatchUnder":25,"noMatch":5},
                 "effectPenalty":[{"axis":"scare","weight":25}],"seed":"t"}';
begin
  -- fright scores 90 on fx_scare, so the penalty must push it below the others.
  select count(*) into n from suggest_candidates('33333333-3333-3333-3333-333333333333', sig);
  if n <> 4 then
    raise exception 'HARD NO FAILED: a hard no must not filter — expected 4 movies, got %', n;
  end if;
  select id into top_id from (
    select id, row_number() over (order by score desc) r
    from suggest_candidates('33333333-3333-3333-3333-333333333333', sig)) t where r = 4;
  if top_id <> 'fright' then
    raise exception 'HARD NO FAILED: the scary movie should sink to last, but last was %', top_id;
  end if;
  raise notice 'HARD NO PASSED: fx_scare penalty sank the scary movie to #4 without filtering it';
end $$;

-- An unscored movie must not be penalised by a hard no it has no score for.
do $$
declare a numeric; b numeric;
begin
  select score into a from suggest_candidates('33333333-3333-3333-3333-333333333333',
    '{"genre":{},"seed":"t"}'::jsonb) where id = 'unscored';
  select score into b from suggest_candidates('33333333-3333-3333-3333-333333333333',
    '{"genre":{},"effectPenalty":[{"axis":"scare","weight":25}],"seed":"t"}'::jsonb) where id = 'unscored';
  if a <> b then
    raise exception 'HARD NO NULL FAILED: an unscored movie moved % -> % under a hard no', a, b;
  end if;
  raise notice 'HARD NO NULL PASSED: an unscored movie is untouched by an effect penalty';
end $$;
rollback;
