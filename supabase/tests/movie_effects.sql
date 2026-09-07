-- The eight effect columns must accept 0..100, stay nullable, reject anything outside
-- the scale, and constrain fx_confidence to the three values the scorer emits.
begin;
insert into movie (id, title) values ('fx1','Unscored'), ('fx2','Scored');
update movie set fx_edge=0, fx_adventure=100, fx_laugh=50, fx_smile=25,
                 fx_cry=90, fx_scare=5, fx_mindblown=60, fx_getaway=13, fx_love=77,
                 fx_confidence='reception', fx_at=now()
  where id='fx2';

do $$
declare got record; nullable text; rejected int := 0; col text;
begin
  -- An unscored movie stays null everywhere. It must score neutrally, never badly.
  select fx_edge, fx_cry, fx_confidence, fx_at into got from movie where id='fx1';
  if got.fx_edge is not null or got.fx_cry is not null
     or got.fx_confidence is not null or got.fx_at is not null then
    raise exception 'MOVIE EFFECTS FAILED: unscored movie should be null everywhere, got %', got;
  end if;

  select fx_edge, fx_adventure, fx_cry, fx_getaway, fx_confidence into got from movie where id='fx2';
  if got.fx_edge <> 0 or got.fx_adventure <> 100 or got.fx_cry <> 90 or got.fx_getaway <> 13
     or got.fx_confidence <> 'reception' then
    raise exception 'MOVIE EFFECTS FAILED: stored %', got;
  end if;

  for nullable in
    select is_nullable from information_schema.columns
    where table_name='movie'
      and (column_name like 'fx\_%' escape '\')
  loop
    if nullable <> 'YES' then
      raise exception 'MOVIE EFFECTS FAILED: effect columns must stay nullable, found %', nullable;
    end if;
  end loop;

  -- All eight axes must be present. A missing column means the migration drifted from
  -- EFFECT_AXES in scripts/lib/effects.ts, which the scorer writes by name.
  -- All NINE axes. fx_love was added 2026-09-06 when Adam added "to make me fall in love"
  -- to question 1; a missing column here means the migration drifted from EFFECT_AXES in
  -- scripts/lib/effects.ts, which the scorer writes by name.
  for col in select unnest(array['fx_edge','fx_adventure','fx_laugh','fx_smile',
                                 'fx_cry','fx_scare','fx_mindblown','fx_getaway','fx_love'])
  loop
    if not exists (select 1 from information_schema.columns
                   where table_name='movie' and column_name=col) then
      raise exception 'MOVIE EFFECTS FAILED: missing column %', col;
    end if;
  end loop;

  -- Out of range on either side must be refused, on every axis.
  begin update movie set fx_edge=-1       where id='fx2'; exception when check_violation then rejected := rejected+1; end;
  begin update movie set fx_edge=101      where id='fx2'; exception when check_violation then rejected := rejected+1; end;
  begin update movie set fx_adventure=-1  where id='fx2'; exception when check_violation then rejected := rejected+1; end;
  begin update movie set fx_laugh=101     where id='fx2'; exception when check_violation then rejected := rejected+1; end;
  begin update movie set fx_smile=-1      where id='fx2'; exception when check_violation then rejected := rejected+1; end;
  begin update movie set fx_cry=101       where id='fx2'; exception when check_violation then rejected := rejected+1; end;
  begin update movie set fx_scare=-1      where id='fx2'; exception when check_violation then rejected := rejected+1; end;
  begin update movie set fx_mindblown=101 where id='fx2'; exception when check_violation then rejected := rejected+1; end;
  begin update movie set fx_getaway=-1    where id='fx2'; exception when check_violation then rejected := rejected+1; end;
  begin update movie set fx_love=101      where id='fx2'; exception when check_violation then rejected := rejected+1; end;
  if rejected <> 10 then
    raise exception 'MOVIE EFFECTS FAILED: expected 10 range rejections, got %', rejected;
  end if;

  -- fx_confidence is the scorer's own familiarity report; only its three values are legal.
  begin
    update movie set fx_confidence='guessed' where id='fx2';
    raise exception 'MOVIE EFFECTS FAILED: fx_confidence accepted an unknown value';
  exception when check_violation then null;
  end;

  raise notice 'MOVIE EFFECTS PASSED: 9 axes nullable, 0-100 enforced, % range rejections, confidence constrained', rejected;
end $$;
rollback;
