-- A guest is a profile row with nothing personal on it, and no way to write a library.
begin;

insert into service (id, name) values ('netflix', 'Netflix');
insert into country_service values ('GB', 'netflix');
insert into movie (id, title) values ('gm1', 'A Movie');
insert into auth.users (id) values
  ('cccccccc-0000-0000-0000-00000000c001'),
  ('cccccccc-0000-0000-0000-00000000c002');

-- 1. Two guests coexist. The second one is the point: with '' instead of NULL this is
--    exactly where production's unique index on profile.email would reject them.
insert into profile (id, country_code) values ('cccccccc-0000-0000-0000-00000000c001', 'GB');
insert into profile (id, country_code) values ('cccccccc-0000-0000-0000-00000000c002', 'GB');

do $$
declare n int; nullable text;
begin
  select count(*) into n from profile where name is null and email is null;
  if n <> 2 then
    raise exception 'GUEST PROFILE FAILED: expected 2 nameless profiles, got %', n;
  end if;
  for nullable in
    select is_nullable from information_schema.columns
    where table_name = 'profile' and column_name in ('name', 'email')
  loop
    if nullable <> 'YES' then
      raise exception 'GUEST PROFILE FAILED: name/email still NOT NULL';
    end if;
  end loop;
  raise notice 'GUEST PROFILE PASSED: two guests, no name, no email';
end $$;

-- 2. The library is closed to a guest and open to everyone else.
--
--    Tests run as postgres, which owns these tables and bypasses RLS, so the policy can
--    only be exercised by becoming `authenticated` — which needs the grants a real
--    Supabase project has and a bare container does not.
--
--    ⚠ `usage on schema auth` IS ONE OF THEM, and leaving it out does not fail the test,
--    it fakes it: the policy calls auth.uid(), so the insert dies with "permission denied
--    for schema auth" — SQLSTATE 42501, exactly what an RLS rejection raises. The first
--    version of this file reported GUEST LIBRARY PASSED while proving nothing at all.
--    That is why the handler below reads the message and not just the code.
grant usage on schema public, auth to authenticated;
grant select, insert on user_movie, user_suppression to authenticated;

create or replace function auth.uid() returns uuid
  language sql stable as $$ select 'cccccccc-0000-0000-0000-00000000c001'::uuid $$;
create or replace function auth.jwt() returns jsonb
  language sql stable as $$ select '{"is_anonymous": true}'::jsonb $$;

do $$
begin
  set local role authenticated;
  begin
    insert into user_movie (user_id, movie_id, state)
    values ('cccccccc-0000-0000-0000-00000000c001', 'gm1', 'watched');
    raise exception 'GUEST LIBRARY FAILED: a guest wrote a user_movie row';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then
      raise exception 'GUEST LIBRARY FAILED: rejected, but not by the policy — %', sqlerrm;
    end if;
  end;
  begin
    insert into user_suppression (user_id, movie_id, source)
    values ('cccccccc-0000-0000-0000-00000000c001', 'gm1', 'disliked');
    raise exception 'GUEST LIBRARY FAILED: a guest wrote a user_suppression row';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then
      raise exception 'GUEST LIBRARY FAILED: rejected, but not by the policy — %', sqlerrm;
    end if;
  end;
  raise notice 'GUEST LIBRARY PASSED: both writes rejected by the policy itself';
end $$;
reset role;

-- The same write, by the same user id, with a token that is not anonymous.
create or replace function auth.jwt() returns jsonb
  language sql stable as $$ select '{"is_anonymous": false}'::jsonb $$;

do $$
begin
  set local role authenticated;
  insert into user_movie (user_id, movie_id, state)
  values ('cccccccc-0000-0000-0000-00000000c001', 'gm1', 'watched');
  raise notice 'ACCOUNT LIBRARY PASSED: the same write succeeds when not anonymous';
end $$;
reset role;

-- And a token carrying no claim at all — every session issued before anonymous sign-ins
-- were switched on. It must read as an account, not as a guest.
create or replace function auth.jwt() returns jsonb
  language sql stable as $$ select '{}'::jsonb $$;

do $$
begin
  set local role authenticated;
  insert into user_suppression (user_id, movie_id, source)
  values ('cccccccc-0000-0000-0000-00000000c001', 'gm1', 'already_seen');
  raise notice 'LEGACY TOKEN PASSED: a missing is_anonymous claim is not a guest';
end $$;
reset role;

rollback;
