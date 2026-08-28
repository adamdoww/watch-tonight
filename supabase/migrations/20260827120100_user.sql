-- Per-user data. Every table is RLS-scoped to the owning user (policies in a later migration).

create table profile (
  id           uuid primary key references auth.users(id) on delete cascade,
  name         text        not null,
  email        text        not null,
  country_code char(2)     not null,
  created_at   timestamptz not null default now()
);

create table user_service (
  user_id    uuid not null references profile(id) on delete cascade,
  service_id text not null references service(id) on delete cascade,
  primary key (user_id, service_id)
);

create type movie_state as enum ('pending', 'watched', 'not_watched');

-- Lifecycle state only. Suppression lives in its own table because a movie can be
-- suppressed without ever having a lifecycle state.
create table user_movie (
  user_id          uuid        not null references profile(id) on delete cascade,
  movie_id         text        not null references movie(id) on delete cascade,
  state            movie_state not null,
  state_changed_at timestamptz not null default now(),
  pending_since    timestamptz,              -- drives the 6-hour confirmation prompt
  primary key (user_id, movie_id)
);

-- Finds movies awaiting the 6-hour prompt without scanning the table.
create index user_movie_pending_idx on user_movie (user_id, pending_since)
  where state = 'pending';

create type suppression_source as enum ('refreshed', 'already_seen', 'disliked');

create table user_suppression (
  user_id    uuid               not null references profile(id) on delete cascade,
  movie_id   text               not null references movie(id) on delete cascade,
  source     suppression_source not null,
  created_at timestamptz        not null default now(),
  primary key (user_id, movie_id)
);

-- IMPORTANT — 'refreshed' rows are recorded but do NOT suppress future quizzes.
-- The spec's data model lists 'refreshed' as a source, but its Suppression rules say a
-- refreshed movie "can still appear in a future quiz". Both are honoured: the row is kept
-- as tuning signal for the matching engine, and eligibility filters only on
-- ('already_seen', 'disliked'). Within-quiz exclusion is handled by quiz_session.picks.

create type quiz_kind as enum ('main', 'movie_based');

-- One row per quiz. Holds the 9 AI-ranked picks so refreshes are served from here
-- at zero AI cost, and records how deep the eligible pool actually was.
create table quiz_session (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid        not null references profile(id) on delete cascade,
  kind            quiz_kind   not null,
  answers         jsonb       not null,
  source_movie_id text        references movie(id) on delete set null,  -- movie-based quiz only
  picks           jsonb       not null default '[]'::jsonb,
  served_count    int         not null default 0,
  eligible_count  int,
  created_at      timestamptz not null default now()
);

create index quiz_session_user_idx on quiz_session (user_id, created_at desc);
