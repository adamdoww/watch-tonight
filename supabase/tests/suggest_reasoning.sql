-- suggest_candidates must hand back the numbers that PICKED the movie, so the why line can
-- explain a decision instead of paraphrasing a plot. Four columns, none of them ranking.
begin;
set local role postgres;

insert into auth.users (id) values ('55555555-5555-5555-5555-555555555555');
insert into service (id,name) values ('netflix','Netflix');
insert into country_service values ('IT','netflix');
insert into genre (id,name) values ('drama','Drama');

insert into profile (id,name,email,country_code)
  values ('55555555-5555-5555-5555-555555555555','Adam','why@e.com','IT');
insert into user_service values ('55555555-5555-5555-5555-555555555555','netflix');

-- weeper is the case the line has to explain: a low-rated, barely-known movie that only
-- reaches the shortlist because it scores 92 on the axis they asked for.
insert into movie (id,title,release_year,runtime,rating,pace,attention,fame,
                   fx_cry,fx_laugh,fx_at) values
  ('weeper',  'Quiet Weeper',    2015, 100, 62, 2, 4, 1,  92, 10, now()),
  ('acclaim', 'Cold Masterwork', 2015, 100, 88, 3, 3, 5,  10,  8, now()),
  ('bare',    'Never Scored',    2015, 100, 70, null, null, null, null, null, null);

insert into movie_genre values ('weeper','drama'),('acclaim','drama'),('bare','drama');
insert into availability (movie_id,service_id,country_code,type) values
  ('weeper','netflix','IT','subscription'),
  ('acclaim','netflix','IT','subscription'),
  ('bare','netflix','IT','subscription');

do $$
declare
  r record;
  sig_cry jsonb := '{"genre":{},"effect":{"axis":"cry","weight":25,"noMatchUnder":25,"noMatch":5},"seed":"t"}';
  sig_none jsonb := '{"genre":{},"seed":"t"}';
begin
  -- 1. fx is the score on the axis the ANSWER named, not some other axis and not the total.
  select * into r from suggest_candidates('55555555-5555-5555-5555-555555555555', sig_cry)
    where id = 'weeper';
  if r.fx is distinct from 92 then
    raise exception 'FX FAILED: cry should report 92 for weeper, got %', r.fx;
  end if;
  if r.pace is distinct from 2 or r.attention is distinct from 4 or r.fame is distinct from 1 then
    raise exception 'AXES FAILED: got pace=% attention=% fame=%', r.pace, r.attention, r.fame;
  end if;

  -- 2. The axis follows the answer. Same movie, different question, different number.
  select * into r from suggest_candidates('55555555-5555-5555-5555-555555555555',
    '{"genre":{},"effect":{"axis":"laugh","weight":25,"noMatchUnder":25,"noMatch":5},"seed":"t"}'::jsonb)
    where id = 'weeper';
  if r.fx is distinct from 10 then
    raise exception 'FX AXIS FAILED: laugh should report 10 for weeper, got %', r.fx;
  end if;

  -- 3. Nulls stay null. An unscored movie must not arrive claiming a 0 it never earned —
  -- the model would write "this is not funny at all" about a movie nobody has labelled.
  select * into r from suggest_candidates('55555555-5555-5555-5555-555555555555', sig_cry)
    where id = 'bare';
  if r.fx is not null or r.pace is not null or r.attention is not null or r.fame is not null then
    raise exception 'NULL FAILED: unscored movie reported fx=% pace=% attention=% fame=%',
      r.fx, r.pace, r.attention, r.fame;
  end if;

  -- 4. Flow 2 has no want answer, so there is no axis to report.
  select * into r from suggest_candidates('55555555-5555-5555-5555-555555555555', sig_none)
    where id = 'weeper';
  if r.fx is not null then
    raise exception 'NO-AXIS FAILED: with no effect signal fx must be null, got %', r.fx;
  end if;

  raise notice 'REASONING PASSED: fx follows the answer, axes come through, nulls stay null';
end $$;

-- 5. A series ranks on its BEST member but SHOWS its earliest. fx must describe the movie
-- on screen, not the sequel that earned the rank — otherwise the line promises the user a
-- 95 and hands them the 40.
insert into movie (id,title,release_year,runtime,rating,pace,attention,fame,fx_cry,fx_at) values
  ('ring1','Ring One',  2001, 120, 80, 3, 4, 4, 40, now()),
  ('ring2','Ring Two',  2002, 120, 80, 3, 4, 4, 95, now());
insert into movie_genre values ('ring1','drama'),('ring2','drama');
insert into availability (movie_id,service_id,country_code,type) values
  ('ring1','netflix','IT','subscription'),
  ('ring2','netflix','IT','subscription');
insert into movie_series (movie_id, series_qid, series_label, chosen) values
  ('ring1','Qring','Ring',true),
  ('ring2','Qring','Ring',true);

do $$
declare
  r record;
  sig jsonb := '{"genre":{},"effect":{"axis":"cry","weight":25,"noMatchUnder":25,"noMatch":5},"seed":"t"}';
begin
  select * into r from suggest_candidates('55555555-5555-5555-5555-555555555555', sig)
    where id like 'ring%';
  if r.id <> 'ring1' then
    raise exception 'SERIES FAILED: the earliest entry should show, got %', r.id;
  end if;
  if r.fx is distinct from 40 then
    raise exception 'SERIES FX FAILED: fx must describe ring1 (40), not the sequel that ranked it, got %', r.fx;
  end if;
  raise notice 'SERIES PASSED: fx describes the entry shown, not the series best';
end $$;

rollback;
