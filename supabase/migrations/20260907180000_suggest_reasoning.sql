-- Hand the WHY LINE the reasoning that picked the movie.
--
-- The problem is structural, not a wording one. suggest_candidates computes the effect
-- score, the pace/attention fit and the fame term, decides the whole order from them, and
-- then returns only the final `score` — so by the time the model is asked to explain a
-- pick, every number that produced it has been thrown away. It is handed a finished list
-- and a plot blurb and asked to justify a decision it cannot see, which is exactly the
-- failure already measured once on the picks themselves: with no field to reason from, the
-- model invents values from two lines of summary.
--
-- Four columns fix it, and none of them changes the ranking:
--
--   fx         this movie's score on the axis the want answer named, 0-100. THE number
--              that put it on the list. Null when there is no effect signal (Flow 2).
--   pace       1-5, slow to relentless.
--   attention  1-5, easy to fully demanding.
--   fame       1-5. 1-2 means almost nobody has heard of it, which is the single most
--              useful thing the line can say — the product's whole promise is a movie you
--              would not have found yourself.
--
-- The body below is IDENTICAL to 20260906170000_suggest_series.sql apart from those four.
-- No scoring term, no filter and no ordering is touched.
--
-- DROP FIRST, because create-or-replace cannot change a function's OUT columns and this
-- return table has been the same since the first migration. Every caller selects columns
-- by name, so adding to it breaks none of them.
drop function if exists suggest_candidates(uuid, jsonb, text[], int);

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
  score        numeric,
  -- Why this one, for the model that has to explain it. Not used in the ranking.
  fx           int,
  pace         int,
  attention    int,
  fame         int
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
      -- The nine effect scores, keyed by ANSWER id so both the want term and the hard-no
      -- terms can look one up by name. Built explicitly rather than with to_jsonb(m) so
      -- the row stays small across 15,000 candidates — to_jsonb would carry the overview
      -- and poster URL into every comparison.
      jsonb_build_object(
        'edge', m.fx_edge, 'adventure', m.fx_adventure, 'laugh', m.fx_laugh,
        'smile', m.fx_smile, 'cry', m.fx_cry, 'scare', m.fx_scare,
        'mindblown', m.fx_mindblown, 'getaway', m.fx_getaway, 'love', m.fx_love) as fxj,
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

        -- What they asked for.
        + case
            when p_signals ? 'effect'
            then (p_signals -> 'effect' ->> 'weight')::numeric
                 * coalesce((e.fxj ->> (p_signals -> 'effect' ->> 'axis'))::int, 0) / 100.0
            else 0
          end

        + case
            when p_signals ? 'effect'
                 and coalesce((e.fxj ->> (p_signals -> 'effect' ->> 'axis'))::int, 0)
                     < (p_signals -> 'effect' ->> 'noMatchUnder')::numeric
            then -(p_signals -> 'effect' ->> 'noMatch')::numeric
            else 0
          end

        -- What they ruled out. An array, because several hard no's can be ticked at once.
        + coalesce((
            select sum(-(pen ->> 'weight')::numeric
                       * coalesce((e.fxj ->> (pen ->> 'axis'))::int, 0) / 100.0)
            from jsonb_array_elements(coalesce(p_signals -> 'effectPenalty', '[]'::jsonb)) pen
          ), 0)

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
  ),
  -- THE TRAP HERE IS THE NULL KEY. Most of the catalog is in no series at all — 1,094 of
  -- 15,535 movies have a link and only 928 resolve to one — so grouping on a bare
  -- series_qid would collapse every unseriesed movie into a single row and return a
  -- shortlist of about ten. Each of them gets its own group instead.
  grouped as (
    select
      s.*,
      coalesce(ms.series_qid, 'movie:' || s.id) as grp,
      -- Computed before the collapse, so it sees every member. Window functions run ahead
      -- of DISTINCT, which is what makes this readable in one pass.
      max(s.score) over (partition by coalesce(ms.series_qid, 'movie:' || s.id)) as series_score
    from scored s
    left join movie_series ms on ms.movie_id = s.id and ms.chosen
  ),
  collapsed as (
    -- One row per series: the earliest still-eligible member, which is the earliest the
    -- user has not already seen.
    select distinct on (grp) *
    from grouped
    order by grp, release_year asc nulls last, id
  )
  select
    c.id, c.title, c.release_year, c.runtime, c.rating, c.overview, c.poster_url,
    coalesce(array(select mg.genre_id from movie_genre mg where mg.movie_id = c.id), '{}') as genres,
    c.service_id,
    -- The SERIES score, not this row's own. The rank and the number agree that way, so a
    -- caller re-sorting by score reproduces this order exactly.
    c.series_score as score,
    -- THIS ROW's own effect score, not the series max. The line explains the movie being
    -- shown, so it has to describe that movie and not its best sequel.
    (c.fxj ->> (p_signals -> 'effect' ->> 'axis'))::int as fx,
    c.pace::int, c.attention::int, c.fame::int
  from collapsed c
  order by c.series_score desc, c.id
  limit p_limit;
$$;
