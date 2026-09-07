-- count_eligible_by_service() must agree with count_eligible() on what counts.
-- The fixture repeats eligibility.sql's shape so the two tests stay comparable.
begin;

insert into auth.users (id) values ('22222222-2222-2222-2222-222222222222');

insert into service (id, name) values
  ('netflix','Netflix'), ('prime','Prime Video'), ('disney','Disney+');
insert into country_service values ('IT','netflix'), ('IT','prime'), ('IT','disney');

insert into profile (id, name, email, country_code) values
  ('22222222-2222-2222-2222-222222222222','Adam','a@example.com','IT');
-- Netflix and Prime. NOT Disney.
insert into user_service values
  ('22222222-2222-2222-2222-222222222222','netflix'),
  ('22222222-2222-2222-2222-222222222222','prime');

insert into movie (id, title) values
  ('s1','Netflix only'),
  ('s2','Prime only'),
  ('s3','On both services'),
  ('s4','Netflix, listed twice'),
  ('s5','Netflix, expired'),
  ('s6','Prime, already watched'),
  ('s7','Netflix, suppressed as disliked'),
  ('s8','Disney, a service they do not have');

insert into availability (movie_id, service_id, country_code, type, expires_at) values
  ('s1','netflix','IT','subscription', null),
  ('s2','prime',  'IT','subscription', null),
  ('s3','netflix','IT','subscription', null),
  ('s3','prime',  'IT','subscription', null),
  -- Both stored types for one service: must count as one movie, not two.
  ('s4','netflix','IT','subscription', null),
  ('s4','netflix','IT','free',         null),
  ('s5','netflix','IT','subscription', now() - interval '1 day'),
  ('s6','prime',  'IT','subscription', null),
  ('s7','netflix','IT','subscription', null),
  ('s8','disney', 'IT','subscription', null);

insert into user_movie (user_id, movie_id, state) values
  ('22222222-2222-2222-2222-222222222222','s6','watched');

insert into user_suppression (user_id, movie_id, source) values
  ('22222222-2222-2222-2222-222222222222','s7','disliked');

select * from count_eligible_by_service('22222222-2222-2222-2222-222222222222');

-- Netflix keeps s1, s3, s4 (s4 once despite two rows). Prime keeps s2, s3.
-- Disney never appears: they do not have it.
do $$
declare got text;
begin
  select string_agg(service_id || '=' || eligible, ',' order by service_id)
    into got
    from count_eligible_by_service('22222222-2222-2222-2222-222222222222');
  if got is distinct from 'netflix=3,prime=2' then
    raise exception 'SERVICE COUNTS FAILED: expected netflix=3,prime=2 but got %',
      coalesce(got,'<none>');
  end if;
  raise notice 'SERVICE COUNTS PASSED: %', got;
end $$;

-- The ring and the flanks must not contradict each other. The total is the DISTINCT
-- count, so it is lower than the sum: s3 is on both services.
do $$
declare total bigint; summed bigint;
begin
  select count_eligible('22222222-2222-2222-2222-222222222222') into total;
  select sum(eligible) into summed
    from count_eligible_by_service('22222222-2222-2222-2222-222222222222');
  if total is distinct from 4 then
    raise exception 'TOTAL FAILED: expected 4 but got %', coalesce(total, -1);
  end if;
  if summed is distinct from 5 then
    raise exception 'SUM FAILED: expected 5 but got %', coalesce(summed, -1);
  end if;
  raise notice 'TOTAL PASSED: total=% sum=% (s3 is on both, counted once in the ring)',
    total, summed;
end $$;

rollback;
