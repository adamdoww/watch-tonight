-- Tuning pass after the first real quiz run against the Italian catalog.
--
-- Two problems the first run exposed:
--   1. The quality term was far too weak. Genre affinity reached ~12 while rating
--      contributed at most 2, so poorly-rated films that merely matched the genre
--      outranked good ones. Rating is now centred on 55 and scaled, giving roughly
--      a -5..+4 swing that competes with genre instead of being drowned by it.
--   2. Very short films surfaced as "movies for tonight". A 9-minute short is not a
--      movie night regardless of what the user asked for, so it takes a fixed penalty.
--      This is a data-quality rule, not a preference, which is why it isn't a signal.

create or replace function suggest_candidates(
  p_user    uuid    default null,
  p_signals jsonb   default '{}'::jsonb,
  p_exclude text[]  default '{}',
  p_limit   int     default 30
)
returns table (
  id           text,
  title        text,
  release_year int,
  runtime      int,
  rating       int,
  overview     text,
  poster_url   text,
  genres       text[],
  service_id   text,
  score        numeric
)
language sql
stable
as $$
  with ctx as (
    select p.id as user_id, p.country_code, array_agg(us.service_id) as services
    from profile p
    join user_service us on us.user_id = p.id
    where p.id = coalesce(p_user, auth.uid())
    group by p.id, p.country_code
  ),
  eligible as (
    select distinct on (m.id)
      m.id, m.title, m.release_year, m.runtime, m.rating, m.overview, m.poster_url,
      a.service_id
    from movie m
    join availability a on a.movie_id = m.id
    join ctx c on a.country_code = c.country_code and a.service_id = any(c.services)
    where (a.expires_at is null or a.expires_at > now())
      and not (m.id = any(p_exclude))
      and not exists (
        select 1 from user_movie um
        where um.user_id = c.user_id and um.movie_id = m.id
          and um.state in ('watched', 'pending')
      )
      and not exists (
        select 1 from user_suppression s
        where s.user_id = c.user_id and s.movie_id = m.id
          and s.source in ('already_seen', 'disliked')
      )
    order by m.id, array_position(c.services, a.service_id)
  ),
  scored as (
    select
      e.*,
      (
        coalesce((
          select sum((p_signals -> 'genre' ->> mg.genre_id)::numeric)
          from movie_genre mg
          where mg.movie_id = e.id and (p_signals -> 'genre') ? mg.genre_id
        ), 0)

        + case
            when p_signals ? 'runtimeTarget' and e.runtime is not null
            then -abs(e.runtime - (p_signals ->> 'runtimeTarget')::int) / 30.0
            else 0
          end

        + case
            when p_signals ? 'minYear' and e.release_year is not null
                 and e.release_year < (p_signals ->> 'minYear')::int
            then -least(((p_signals ->> 'minYear')::int - e.release_year) / 10.0, 3)
            else 0
          end

        -- Quality, centred so below-average films are actively pushed down rather
        -- than merely boosted less. Unrated films land at 0 instead of last.
        + least(greatest((coalesce(e.rating, 55) - 55) / 8.0, -5), 4)

        -- Shorts and featurettes are not a movie night.
        + case when e.runtime is not null and e.runtime < 60 then -6 else 0 end

        + (abs(('x' || substr(md5(e.id || coalesce(p_signals ->> 'seed', '')), 1, 8))::bit(32)::int) % 1000) / 2000.0
      ) as score
    from eligible e
  )
  select
    s.id, s.title, s.release_year, s.runtime, s.rating, s.overview, s.poster_url,
    coalesce(array(select mg.genre_id from movie_genre mg where mg.movie_id = s.id), '{}') as genres,
    s.service_id,
    s.score
  from scored s
  order by s.score desc
  limit p_limit;
$$;
