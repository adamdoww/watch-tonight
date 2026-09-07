-- The axis columns must accept 1..5, stay nullable, and reject anything outside the scale.
begin;
insert into movie (id, title) values ('ax1','Unlabelled'), ('ax2','Labelled');
update movie set pace=1, attention=5, fame=3, enriched_at=now() where id='ax2';

do $$
declare got record; nullable text; rejected int := 0;
begin
  -- An unlabelled movie stays null on every axis rather than defaulting to a value.
  select pace, attention, fame, enriched_at into got from movie where id='ax1';
  if got.pace is not null or got.attention is not null or got.fame is not null
     or got.enriched_at is not null then
    raise exception 'MOVIE AXES FAILED: unlabelled movie should be null on every axis, got %', got;
  end if;

  select pace, attention, fame into got from movie where id='ax2';
  if got.pace <> 1 or got.attention <> 5 or got.fame <> 3 then
    raise exception 'MOVIE AXES FAILED: stored %', got;
  end if;

  for nullable in
    select is_nullable from information_schema.columns
    where table_name='movie' and column_name in ('pace','attention','fame','enriched_at')
  loop
    if nullable <> 'YES' then
      raise exception 'MOVIE AXES FAILED: axis columns must stay nullable, found %', nullable;
    end if;
  end loop;

  -- Out of range on either side must be refused, on every axis.
  begin update movie set pace=0 where id='ax2';      exception when check_violation then rejected := rejected+1; end;
  begin update movie set pace=6 where id='ax2';      exception when check_violation then rejected := rejected+1; end;
  begin update movie set attention=0 where id='ax2'; exception when check_violation then rejected := rejected+1; end;
  begin update movie set attention=6 where id='ax2'; exception when check_violation then rejected := rejected+1; end;
  begin update movie set fame=0 where id='ax2';      exception when check_violation then rejected := rejected+1; end;
  begin update movie set fame=6 where id='ax2';      exception when check_violation then rejected := rejected+1; end;
  if rejected <> 6 then
    raise exception 'MOVIE AXES FAILED: expected 6 range rejections, got %', rejected;
  end if;

  raise notice 'MOVIE AXES PASSED: nullable, 1-5 enforced on all three axes, % out-of-range rejections', rejected;
end $$;
rollback;
