-- Catalog: shared movie/availability data synced from the Streaming Availability API.
-- No user data here. Readable by any authenticated user; written only by the service role.

create table service (
  id          text primary key,             -- API service id: 'netflix', 'prime', 'disney', ...
  name        text not null,
  logo_url    text
);

-- Which services we support in which country. Adding a country is an insert here, not a migration.
create table country_service (
  country_code char(2) not null,
  service_id   text    not null references service(id) on delete cascade,
  primary key (country_code, service_id)
);

create table genre (
  id   text primary key,                    -- API genre id, e.g. 'action'
  name text not null
);

create table movie (
  id             text primary key,          -- API show id
  imdb_id        text,
  tmdb_id        text,                      -- API returns e.g. 'movie/27205'
  title          text not null,
  original_title text,
  overview       text,
  release_year   int,
  runtime        int,                       -- minutes
  rating         int,                       -- 0..100, aggregated
  poster_url     text,                      -- imageSet.verticalPoster.w480
  updated_at     timestamptz not null default now()
);

create table movie_genre (
  movie_id text not null references movie(id) on delete cascade,
  genre_id text not null references genre(id) on delete cascade,
  primary key (movie_id, genre_id)
);

-- Spec: only subscription and free are stored. rent, buy and addon are discarded at sync.
create type availability_type as enum ('subscription', 'free');

create table availability (
  movie_id     text              not null references movie(id) on delete cascade,
  service_id   text              not null references service(id) on delete cascade,
  country_code char(2)           not null,
  type         availability_type not null,
  expires_at   timestamptz,                 -- nullable; only where the catalog provides one
  synced_at    timestamptz       not null default now(),
  primary key (movie_id, service_id, country_code, type)
);

-- The entry point for every suggestion query. Index tuning is revisited in Phase 2
-- against a real EXPLAIN, once the Italy catalog is populated.
create index availability_country_service_idx on availability (country_code, service_id);

create index movie_genre_genre_idx on movie_genre (genre_id);
