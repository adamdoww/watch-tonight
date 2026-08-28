-- The core of the app: eligible-set filtering plus soft scoring, in one round trip.
--
-- The hard rule: quiz answers NEVER appear in the WHERE clause. Only availability,
-- lifecycle state, suppression and expiry can exclude a movie. Everything the user told
-- us — mood, runtime, era — only reorders the results. If answers filtered, they would
-- stack into an empty result set; as scores, the eligible pool stays at full size and we
-- simply take the best-fitting rows off the top.
--
-- SECURITY INVOKER (the default) means RLS still applies inside. Passing someone else's
-- p_user returns nothing, because their profile row isn't visible to the caller.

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
    -- distinct on (m.id) collapses a movie available on several of the user's services
    -- to one row. The ORDER BY picks the user's own first-listed service, which is the
    -- spec's "show first match".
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
        -- Genre affinity: sum the weights of whichever genres this movie has.
        coalesce((
          select sum((p_signals -> 'genre' ->> mg.genre_id)::numeric)
          from movie_genre mg
          where mg.movie_id = e.id and (p_signals -> 'genre') ? mg.genre_id
        ), 0)

        -- Runtime proximity. Soft: 30 minutes off target costs 1 point.
        + case
            when p_signals ? 'runtimeTarget' and e.runtime is not null
            then -abs(e.runtime - (p_signals ->> 'runtimeTarget')::int) / 30.0
            else 0
          end

        -- Era preference. Soft and capped, so a great older film still competes.
        + case
            when p_signals ? 'minYear' and e.release_year is not null
                 and e.release_year < (p_signals ->> 'minYear')::int
            then -least(((p_signals ->> 'minYear')::int - e.release_year) / 10.0, 3)
            else 0
          end

        -- Mild quality nudge. Unrated films sit at the midpoint rather than last.
        + coalesce(e.rating, 50) / 50.0

        -- Deterministic jitter, so refreshes surface different films but a given
        -- session stays reproducible. Seed changes per quiz session.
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

-- Counts the eligible pool without scoring it. Logged per quiz so pool depth is an
-- observed number rather than an assumption.
create or replace function count_eligible(p_user uuid default null)
returns bigint
language sql
stable
as $$
  with ctx as (
    select p.id as user_id, p.country_code, array_agg(us.service_id) as services
    from profile p
    join user_service us on us.user_id = p.id
    where p.id = coalesce(p_user, auth.uid())
    group by p.id, p.country_code
  )
  select count(distinct m.id)
  from movie m
  join availability a on a.movie_id = m.id
  join ctx c on a.country_code = c.country_code and a.service_id = any(c.services)
  where (a.expires_at is null or a.expires_at > now())
    and not exists (
      select 1 from user_movie um
      where um.user_id = c.user_id and um.movie_id = m.id
        and um.state in ('watched', 'pending')
    )
    and not exists (
      select 1 from user_suppression s
      where s.user_id = c.user_id and s.movie_id = m.id
        and s.source in ('already_seen', 'disliked')
    );
$$;
