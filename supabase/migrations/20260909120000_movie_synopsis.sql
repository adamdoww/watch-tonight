-- A real synopsis for the movies whose Movie of the Night overview says nothing.
--
-- MEASURED 2026-09-09, across the 2,000 effect-scored movies — the only ones that can reach
-- a shortlist: 56 have NO overview at all and 190 more are under 80 characters. Adam's
-- example was A Beautiful Mind, whose entire description is "Mathematician John Forbes Nash
-- Jr. has paranoid schizophrenia."
--
-- ⚠ WHY A SECOND COLUMN AND NOT AN OVERWRITE OF `overview`. `scripts/lib/catalog.ts` sends
-- `overview` on every populate and every sync, so anything written into that column is
-- silently reverted the next time the catalog runs — the same trap the fx_* columns were
-- designed around. `synopsis` is never written by the catalog mapper, so it survives.
--
-- WHERE IT COMES FROM. English Wikipedia, joined on imdb_id through Wikidata P345 — the
-- same free path the franchise rule already uses, and it spends no Movie of the Night
-- quota. Coverage was measured before any of this was built: 98.3% of the pool have an
-- article and 98% of those have a plot section. CC BY-SA permits commercial use WITH
-- ATTRIBUTION, which is why OMDb (CC BY-NC, non-commercial) and TMDB ($149/mo) were both
-- ruled out. THE ATTRIBUTION IS A REQUIREMENT, NOT A COURTESY — see `scripts/fetch-synopses.ts`.
--
-- `suggest_candidates` is recreated below solely so it returns coalesce(synopsis, overview).
-- That one line is what carries the better text to the picks screen AND into the why-line
-- prompt, which today writes the app's only original voice from whatever MOTN supplied.
-- No scoring term, filter or ordering is touched, and the return table is unchanged, so no
-- caller needs editing and no drop is needed.

alter table movie
  add column if not exists synopsis    text,
  add column if not exists synopsis_at timestamptz;

comment on column movie.synopsis is
  'Wikipedia-derived plot summary, used in place of a thin Movie of the Night overview. '
  'Never written by the catalog mapper, so a populate cannot revert it. CC BY-SA: '
  'attribution required wherever this is displayed.';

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
      m.id, m.title, m.release_year, m.runtime, m.rating,
      -- The ONLY change from 20260907180000. See the header.
      coalesce(m.synopsis, m.overview) as overview,
      m.poster_url,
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
