-- Sign in with Apple joins the email fork.
--
-- WHY THIS IS A BUG AND NOT AN ENHANCEMENT. The old function ended `else 'password'`, so
-- an account whose only identity is Apple was reported as a password account. Someone who
-- signed up with Apple and later typed their email on the sign-in screen was sent to the
-- password screen — for an account that has no password and never will. A dead end with
-- no way out of it, and the forgotten-password route cannot rescue them either.
--
-- It is reachable in practice: Apple only hides the address when the user picks "Hide My
-- Email", and someone who shared their real one has every reason to type it later.
--
-- The ordering below is unchanged and still deliberate: a password identity wins, because
-- an account carrying both can still sign in with its password.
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
    when exists (
      select 1 from auth.identities i join u on i.user_id = u.id where i.provider = 'apple'
    ) then 'apple'
    else 'password'
  end;
$$;

comment on function public.auth_method_for_email(text) is
  'Returns none | password | google | apple for the sign-in branch in Flow 4. Enumeration oracle by design — rate limit before launch.';

-- Unchanged, but a create-or-replace does not carry grants forward on a fresh database,
-- so they are restated here rather than assumed.
revoke all on function public.auth_method_for_email(text) from public;
grant execute on function public.auth_method_for_email(text) to anon, authenticated;
