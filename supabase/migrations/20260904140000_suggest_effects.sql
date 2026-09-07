-- Question 1 finally reaches the scoring, and pace/attention/fame join it.
--
-- Until now `suggest_candidates` read only the genre map, runtime and rating, so the
-- shortlist came back rating-ordered no matter what anyone tapped. The quiz looked like
-- it worked and steered nothing.
--
-- Every constant below arrives in p_signals rather than being written here, because the
-- numbers were tuned in the weights workbench and src/quiz/scoring.ts is where they are
-- kept in step with it. This function stays a generic scorer.
--
-- ARCHITECTURE RULE 1 IS INTACT. Everything added here is additive scoring. The WHERE
-- clause is untouched: availability, expiry, lifecycle state and suppression are still
-- the only things that can remove a movie from the pool.
--
-- Terms, matching the workbench's scoreOne():
--   effect     0..weight, from the fx_<axis> column for the `want` answer. The measured
--              replacement for genre on question 1: genre ranked `cry` at AUC 0.492
--              against the researched verdicts, these columns at 0.900.
--   no match   a flat penalty when the movie barely delivers what was asked for. An
--              UNSCORED movie takes it too, which is deliberate - with most of the
--              catalog unscored, that is what keeps the picks inside the part we know.
--   pace/attention  distance from a target, null-safe: an unlabelled movie scores 0,
--              never a penalty. 53.6% of the catalog is unlabelled on these.
--   fame       "play it safe" penalises obscurity rather than rewarding fame; boosting
--              fame surfaced prestige dramas because rating already carries popularity.
--   long       the one hard no with real weight behind it.
--   rating     ceiling dropped 4 -> 3: the top of the scale is where acclaimed-but-wrong
--              dramas cluster.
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
      m.pace, m.attention, m.fame,
      -- The want answer names its own column. Reading it through to_jsonb keeps one
      -- generic term instead of an eight-branch CASE that has to be edited whenever an
      -- answer is added. A null axis yields no key, hence null, hence unscored.
      (to_jsonb(m) ->> ('fx_' || coalesce(p_signals -> 'effect' ->> 'axis', '@none')))::int as fx,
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
        -- Genre. On question 1 this now carries only the hard-no penalties; the `want`
        -- answer is scored by the effect term below.
        coalesce((
          select sum((p_signals -> 'genre' ->> mg.genre_id)::numeric)
          from movie_genre mg
          where mg.movie_id = e.id and (p_signals -> 'genre') ? mg.genre_id
        ), 0)

        + case
            when p_signals ? 'effect'
            then (p_signals -> 'effect' ->> 'weight')::numeric * coalesce(e.fx, 0) / 100.0
            else 0
          end

        + case
            when p_signals ? 'effect'
                 and coalesce(e.fx, 0) < (p_signals -> 'effect' ->> 'noMatchUnder')::numeric
            then -(p_signals -> 'effect' ->> 'noMatch')::numeric
            else 0
          end

        + case
            when p_signals ? 'pace' and e.pace is not null
            then greatest(
                   -(p_signals -> 'pace' ->> 'weight')::numeric,
                   least(
                     (p_signals -> 'pace' ->> 'weight')::numeric,
                     (p_signals -> 'pace' ->> 'weight')::numeric * (1 - abs(e.pace - (p_signals -> 'pace' ->> 'target')::numeric) /
                       case when e.pace >= (p_signals -> 'pace' ->> 'target')::numeric
                            then (p_signals -> 'pace' ->> 'above')::numeric
                            else (p_signals -> 'pace' ->> 'below')::numeric end)))
            else 0
          end

        + case
            when p_signals ? 'attention' and e.attention is not null
            then greatest(
                   -(p_signals -> 'attention' ->> 'weight')::numeric,
                   least(
                     (p_signals -> 'attention' ->> 'weight')::numeric,
                     (p_signals -> 'attention' ->> 'weight')::numeric * (1 - abs(e.attention - (p_signals -> 'attention' ->> 'target')::numeric) /
                       case when e.attention >= (p_signals -> 'attention' ->> 'target')::numeric
                            then (p_signals -> 'attention' ->> 'above')::numeric
                            else (p_signals -> 'attention' ->> 'below')::numeric end)))
            else 0
          end

        + case
            when p_signals ? 'fame' and e.fame is not null
            then (p_signals -> 'fame' ->> 'linear')::numeric * (e.fame - (p_signals -> 'fame' ->> 'centre')::numeric)
                 + least(0, (p_signals -> 'fame' ->> 'floorWeight')::numeric * (e.fame - (p_signals -> 'fame' ->> 'floorAt')::numeric))
            else 0
          end

        + case
            when p_signals ? 'long' and e.runtime is not null
                 and e.runtime >= (p_signals -> 'long' ->> 'threshold')::numeric
            then -((p_signals -> 'long' ->> 'penalty')::numeric
                   + (e.runtime - (p_signals -> 'long' ->> 'threshold')::numeric) / (p_signals -> 'long' ->> 'slope')::numeric)
            else 0
          end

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

        + least(greatest((coalesce(e.rating, 55) - 55) / 8.0, -5), 3)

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
