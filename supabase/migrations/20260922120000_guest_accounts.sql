-- Guest accounts.
--
-- A guest is a Supabase ANONYMOUS user: a real `auth.users` row with a real JWT, created
-- by one tap, carrying no personal information whatsoever. That is what lets someone
-- answer the five questions without registering — App Store guideline 5.1.1(v), which
-- this app was rejected under on 2026-09-22 ("requires users to register before accessing
-- non-account based features, such as the questions").
--
-- Anonymous users hold the `authenticated` role, so every existing policy already applies
-- to them unchanged. Two things still have to move, and both follow from a guest being a
-- user with nothing on them.

-- 1. NO NAME, NO EMAIL.
--
-- The row itself is not optional: suggest_candidates() joins `profile` for country_code
-- and `user_service` for the services, so a guest with no profile row has no eligible
-- movies at all. Only the personal columns go.
--
-- ⚠ WRITE NULL, NEVER ''. Production carries a unique index on profile.email that no
-- migration in this directory creates — it is named in the error `src/lib/errors.ts` was
-- written for, `profile_email_key`. Postgres allows any number of NULLs under a unique
-- index; it allows exactly one ''. With empty strings the SECOND guest ever created would
-- fail to finish onboarding, and the failure would look like a bug in the country screen.
alter table profile alter column name  drop not null;
alter table profile alter column email drop not null;

-- 2. THE LIBRARY IS THE ACCOUNT BOUNDARY.
--
-- Adam's decision, and the line the App Store answer stands on: everything a guest cannot
-- do is saved state that changes future picks. The app gates it in the UI, but the UI is
-- not where a rule like this can live alone — `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` ships
-- inside the bundle of a public repo, so anyone can mint an anonymous session and write
-- whatever the policies permit. These two policies are what make the rule true.
--
-- ⚠ THE coalesce RUNS IN THIS DIRECTION ON PURPOSE. A token minted before anonymous
-- sign-ins were switched on carries no `is_anonymous` claim at all, and reading that
-- absence as "anonymous" would lock every existing user out of their own library until
-- their token happened to refresh. Absent means not a guest.
create or replace function is_guest() returns boolean
language sql
stable
as $$ select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) $$;

-- Ownership still decides what is VISIBLE; being a guest decides what can be WRITTEN.
-- Splitting it that way means a converted account can still read rows it wrote as a guest,
-- if that ever becomes possible, without this policy having to be revisited.
drop policy own_rows on user_movie;
create policy own_rows on user_movie
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and not (select is_guest()));

-- Covers suppress_with_series() too: it is plain `language plpgsql` with no SECURITY
-- DEFINER, so it runs as the caller and this policy applies to its inserts. The quiz Edge
-- Function is unaffected — it holds the service role, which bypasses RLS entirely, which
-- is what keeps session-scoped 'refreshed' rows working for a guest.
drop policy own_rows on user_suppression;
create policy own_rows on user_suppression
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and not (select is_guest()));
