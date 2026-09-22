-- Minimal stand-in for the parts of GoTrue's schema the migrations touch, so the tests
-- can run against a throwaway Postgres with no Supabase services attached.
create schema if not exists auth;
create role anon nologin;
create role authenticated nologin;

create table auth.users (
  id         uuid primary key default gen_random_uuid(),
  email      varchar(255),
  deleted_at timestamptz
);

create table auth.identities (
  provider_id text not null,
  user_id     uuid not null references auth.users(id) on delete cascade,
  provider    text not null,
  primary key (provider, provider_id)
);

create or replace function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;

-- Added when guest accounts landed: is_guest() reads the is_anonymous claim off the JWT.
-- '{}' is the honest default here — it is what a token minted before anonymous sign-ins
-- existed carries, so every test written before this one keeps asserting the same thing.
create or replace function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
