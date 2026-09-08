-- The email screen's fork. Every branch, including the one that used to be wrong.
--
-- An Apple-only account previously fell through to `else 'password'`, which sent that
-- person to a password screen for an account that has no password. This asserts it does
-- not happen again, and pins the precedence rule the function has always had: a password
-- identity wins over a social one, because an account carrying both can still use it.
begin;

insert into auth.users (id, email) values
  ('cccccccc-0000-0000-0000-000000000001','pw@example.com'),
  ('cccccccc-0000-0000-0000-000000000002','google@example.com'),
  ('cccccccc-0000-0000-0000-000000000003','apple@example.com'),
  ('cccccccc-0000-0000-0000-000000000004','both@example.com'),
  ('cccccccc-0000-0000-0000-000000000005','gone@example.com');

update auth.users set deleted_at = now() where email = 'gone@example.com';

insert into auth.identities (provider_id, user_id, provider) values
  ('p1','cccccccc-0000-0000-0000-000000000001','email'),
  ('g1','cccccccc-0000-0000-0000-000000000002','google'),
  ('a1','cccccccc-0000-0000-0000-000000000003','apple'),
  -- Both, to prove precedence rather than assume it.
  ('a2','cccccccc-0000-0000-0000-000000000004','apple'),
  ('p2','cccccccc-0000-0000-0000-000000000004','email'),
  ('x1','cccccccc-0000-0000-0000-000000000005','apple');

do $$
declare
  cases text[][] := array[
    ['pw@example.com',       'password'],
    ['google@example.com',   'google'],
    ['apple@example.com',    'apple'],
    ['both@example.com',     'password'],
    -- Case and surrounding space must not change the answer.
    ['  APPLE@Example.com ', 'apple'],
    -- A soft-deleted user is not an account you can sign into.
    ['gone@example.com',     'none'],
    ['nobody@example.com',   'none']
  ];
  i int;
  got text;
begin
  for i in 1 .. array_length(cases, 1) loop
    select public.auth_method_for_email(cases[i][1]) into got;
    if got is distinct from cases[i][2] then
      raise exception 'AUTH METHOD FAILED: % returned %, expected %',
        cases[i][1], got, cases[i][2];
    end if;
  end loop;
  raise notice 'AUTH METHOD PASSED: password, google, apple, precedence, case, deleted, unknown';
end $$;

rollback;
