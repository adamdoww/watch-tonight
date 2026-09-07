-- Flow 4's login branch: given an email, does an account exist, and was it created with
-- a password or with Google? Supabase deliberately hides this from the client to avoid
-- user enumeration, so the branch cannot be built without a server-side lookup.
--
-- SECURITY DEFINER because auth.users and auth.identities are not readable by anon.
-- The return value is deliberately coarse — three strings, no user data, no timing
-- difference worth measuring — but it IS an enumeration oracle: anyone holding the
-- publishable key can ask whether an email has an account here. That is the same
-- tradeoff Oura, Google and most consumer apps make for a single-field email screen,
-- and it was taken knowingly. Rate limiting belongs on this before launch.
--
-- search_path is pinned empty so a caller cannot shadow `users` with their own table;
-- every reference below is schema-qualified for the same reason.

create or replace function public.auth_method_for_email(p_email text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  with u as (
    select id
    from auth.users
    where lower(email) = lower(trim(p_email))
      and deleted_at is null
    limit 1
  )
  select case
    when not exists (select 1 from u) then 'none'
    -- A password identity wins: an account with both can still sign in with its password.
    when exists (
      select 1 from auth.identities i join u on i.user_id = u.id where i.provider = 'email'
    ) then 'password'
    when exists (
      select 1 from auth.identities i join u on i.user_id = u.id where i.provider = 'google'
    ) then 'google'
    else 'password'
  end;
$$;

comment on function public.auth_method_for_email(text) is
  'Returns none | password | google for the sign-in branch in Flow 4. Enumeration oracle by design — rate limit before launch.';

-- Least privilege: only the two roles that reach it through PostgREST.
revoke all on function public.auth_method_for_email(text) from public;
grant execute on function public.auth_method_for_email(text) to anon, authenticated;
