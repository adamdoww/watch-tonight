-- Row Level Security. Enabled on every table; the service role bypasses RLS entirely,
-- so catalog sync and ops writes are unaffected by these policies.

-- ---- Catalog: readable by any signed-in user, writable only by the service role ----
alter table service         enable row level security;
alter table country_service enable row level security;
alter table genre           enable row level security;
alter table movie           enable row level security;
alter table movie_genre     enable row level security;
alter table availability    enable row level security;

create policy catalog_read on service         for select to authenticated using (true);
create policy catalog_read on country_service for select to authenticated using (true);
create policy catalog_read on genre           for select to authenticated using (true);
create policy catalog_read on movie           for select to authenticated using (true);
create policy catalog_read on movie_genre     for select to authenticated using (true);
create policy catalog_read on availability    for select to authenticated using (true);

-- ---- User data: each user sees and writes only their own rows ----
alter table profile          enable row level security;
alter table user_service     enable row level security;
alter table user_movie       enable row level security;
alter table user_suppression enable row level security;
alter table quiz_session     enable row level security;

create policy own_profile on profile
  for all to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy own_rows on user_service
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy own_rows on user_movie
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy own_rows on user_suppression
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy own_rows on quiz_session
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---- Ops: no policies at all, so only the service role can touch these ----
alter table sync_run enable row level security;
alter table ai_usage enable row level security;
