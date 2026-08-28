-- Functional test of the eligibility rules. Each movie encodes one rule.
begin;

insert into auth.users (id) values ('11111111-1111-1111-1111-111111111111');

insert into service (id, name) values
  ('netflix','Netflix'), ('prime','Prime Video'), ('disney','Disney+');
insert into country_service values ('IT','netflix'), ('IT','prime'), ('IT','disney');
insert into genre (id,name) values ('action','Action'), ('comedy','Comedy');

insert into profile (id, name, email, country_code) values
  ('11111111-1111-1111-1111-111111111111','Adam','a@example.com','IT');
-- User has Netflix and Prime. NOT Disney.
insert into user_service values
  ('11111111-1111-1111-1111-111111111111','netflix'),
  ('11111111-1111-1111-1111-111111111111','prime');

insert into movie (id, title) values
  ('m1','Eligible baseline'),
  ('m2','Expired availability'),
  ('m3','Already watched'),
  ('m4','Currently pending'),
  ('m5','not_watched circumstantial'),
  ('m6','Suppressed as refreshed'),
  ('m7','Suppressed as already_seen'),
  ('m8','Wrong country'),
  ('m9','Service user does not have');

insert into availability (movie_id, service_id, country_code, type, expires_at) values
  ('m1','netflix','IT','subscription', null),
  ('m2','netflix','IT','subscription', now() - interval '1 day'),
  ('m3','prime','IT','subscription', null),
  ('m4','prime','IT','subscription', null),
  ('m5','prime','IT','subscription', null),
  ('m6','netflix','IT','subscription', null),
  ('m7','netflix','IT','subscription', null),
  ('m8','netflix','US','subscription', null),
  ('m9','disney','IT','subscription', null);

insert into user_movie (user_id, movie_id, state, pending_since) values
  ('11111111-1111-1111-1111-111111111111','m3','watched',     null),
  ('11111111-1111-1111-1111-111111111111','m4','pending',     now() - interval '7 hours'),
  ('11111111-1111-1111-1111-111111111111','m5','not_watched', null);

insert into user_suppression (user_id, movie_id, source) values
  ('11111111-1111-1111-1111-111111111111','m6','refreshed'),
  ('11111111-1111-1111-1111-111111111111','m7','already_seen');

-- ---- The eligibility query. Hard filters only; quiz answers never appear here. ----
create temp view eligible as
select distinct m.id, m.title
from movie m
join availability a on a.movie_id = m.id
where a.country_code = 'IT'
  and a.service_id in (
    select service_id from user_service
    where user_id = '11111111-1111-1111-1111-111111111111'
  )
  and (a.expires_at is null or a.expires_at > now())
  and not exists (
    select 1 from user_movie um
    where um.user_id = '11111111-1111-1111-1111-111111111111'
      and um.movie_id = m.id
      and um.state in ('pending','watched')
  )
  and not exists (
    select 1 from user_suppression s
    where s.user_id = '11111111-1111-1111-1111-111111111111'
      and s.movie_id = m.id
      and s.source in ('already_seen','disliked')
  );

select id, title from eligible order by id;

-- Assert exactly m1, m5, m6 survive.
do $$
declare got text;
begin
  select string_agg(id, ',' order by id) into got from eligible;
  if got is distinct from 'm1,m5,m6' then
    raise exception 'ELIGIBILITY FAILED: expected m1,m5,m6 but got %', coalesce(got,'<none>');
  end if;
  raise notice 'ELIGIBILITY PASSED: %', got;
end $$;

-- The 6-hour pending prompt should find m4 and only m4.
do $$
declare got text;
begin
  select string_agg(movie_id, ',') into got from user_movie
  where user_id = '11111111-1111-1111-1111-111111111111'
    and state = 'pending'
    and pending_since <= now() - interval '6 hours';
  if got is distinct from 'm4' then
    raise exception 'PENDING PROMPT FAILED: expected m4 but got %', coalesce(got,'<none>');
  end if;
  raise notice 'PENDING PROMPT PASSED: %', got;
end $$;

rollback;
