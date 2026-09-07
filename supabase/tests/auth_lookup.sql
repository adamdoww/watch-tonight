-- Flow 4's sign-in branch. Each user encodes one case the email screen must handle.
begin;

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'password@example.com'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'google@example.com'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'both@example.com'),
  ('aaaaaaaa-0000-0000-0000-000000000004', 'deleted@example.com');

update auth.users set deleted_at = now() where email = 'deleted@example.com';

insert into auth.identities (user_id, provider, provider_id) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'email',  'password@example.com'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'google', '109000000000000000001'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'email',  'both@example.com'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'google', '109000000000000000003'),
  ('aaaaaaaa-0000-0000-0000-000000000004', 'email',  'deleted@example.com');

do $$
declare
  cases text[][] := array[
    ['password@example.com',   'password'],  -- signed up with a password
    ['google@example.com',     'google'],    -- Google only: show "continue with Google"
    ['both@example.com',       'password'],  -- has both: the password still works
    ['GOOGLE@Example.com ',    'google'],    -- case and whitespace must not matter
    ['deleted@example.com',    'none'],      -- soft-deleted is not an account
    ['nobody@example.com',     'none']       -- the signup path
  ];
  i int;
  got text;
begin
  for i in 1 .. array_length(cases, 1) loop
    select public.auth_method_for_email(cases[i][1]) into got;
    if got is distinct from cases[i][2] then
      raise exception 'AUTH LOOKUP FAILED: % expected % but got %', cases[i][1], cases[i][2], got;
    end if;
  end loop;
  raise notice 'AUTH LOOKUP PASSED: % cases', array_length(cases, 1);
end $$;

-- anon must be able to call it (the email screen runs before sign-in), and must not be
-- able to reach the auth tables it reads.
do $$
begin
  if not has_function_privilege('anon', 'public.auth_method_for_email(text)', 'execute') then
    raise exception 'GRANT FAILED: anon cannot execute auth_method_for_email';
  end if;
  if has_table_privilege('anon', 'auth.users', 'select') then
    raise exception 'PRIVILEGE LEAK: anon can select auth.users directly';
  end if;
  raise notice 'GRANTS PASSED';
end $$;

rollback;
