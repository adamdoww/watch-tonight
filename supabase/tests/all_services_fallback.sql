-- No services chosen means every service the country carries — and choosing some still
-- means only those. The second half is the half that could silently break everyone.
begin;

insert into auth.users (id) values
  ('dddddddd-0000-0000-0000-00000000d001'),   -- chose nothing
  ('dddddddd-0000-0000-0000-00000000d002');   -- chose Netflix only

insert into service (id, name) values
  ('netflix','Netflix'), ('prime','Prime Video'), ('disney','Disney+');
insert into country_service values
  ('GB','netflix'), ('GB','prime'), ('GB','disney'),
  ('US','netflix');

insert into profile (id, country_code) values
  ('dddddddd-0000-0000-0000-00000000d001','GB'),
  ('dddddddd-0000-0000-0000-00000000d002','GB');

insert into user_service values ('dddddddd-0000-0000-0000-00000000d002','netflix');

insert into movie (id, title, rating) values
  ('f1','On Netflix', 80),
  ('f2','On Prime', 78),
  ('f3','On Disney', 76),
  ('f4','Another country only', 90),
  ('f5','Expired here', 88),
  ('f6','Already watched', 86);

insert into availability (movie_id, service_id, country_code, type, expires_at) values
  ('f1','netflix','GB','subscription', null),
  ('f2','prime','GB','subscription', null),
  ('f3','disney','GB','subscription', null),
  ('f4','netflix','US','subscription', null),
  ('f5','prime','GB','subscription', now() - interval '1 day'),
  ('f6','disney','GB','subscription', null);

insert into user_movie (user_id, movie_id, state) values
  ('dddddddd-0000-0000-0000-00000000d001','f6','watched');

do $$
declare
  none_user uuid := 'dddddddd-0000-0000-0000-00000000d001';
  some_user uuid := 'dddddddd-0000-0000-0000-00000000d002';
  n bigint;
  ids text[];
  svc int;
begin
  -- 1. Nothing chosen: all three GB services, and ONLY the eligible ones.
  select array_agg(id order by id) into ids
  from suggest_candidates(none_user, '{}'::jsonb, '{}', 30);
  if ids is distinct from array['f1','f2','f3'] then
    raise exception 'ALL SERVICES FAILED: expected f1,f2,f3 — got %', ids;
  end if;

  -- The rules that still apply. f4 is another country, f5 has expired, f6 is watched:
  -- widening the pool must not loosen any of them.
  select count_eligible(none_user) into n;
  if n <> 3 then
    raise exception 'ALL SERVICES FAILED: count_eligible = %, expected 3', n;
  end if;

  select count(*) into svc from count_eligible_by_service(none_user);
  if svc <> 3 then
    raise exception 'ALL SERVICES FAILED: % service rows, expected 3', svc;
  end if;

  -- 2. Chose Netflix: still Netflix only. THE REGRESSION GUARD — a left join that forgot
  --    its filter would hand this user the whole country.
  select array_agg(id order by id) into ids
  from suggest_candidates(some_user, '{}'::jsonb, '{}', 30);
  if ids is distinct from array['f1'] then
    raise exception 'CHOSEN SERVICES FAILED: expected f1 only — got %', ids;
  end if;

  select count_eligible(some_user) into n;
  if n <> 1 then
    raise exception 'CHOSEN SERVICES FAILED: count_eligible = %, expected 1', n;
  end if;

  raise notice 'ALL SERVICES PASSED: none chosen -> 3 across GB, netflix chosen -> 1';
end $$;

rollback;
