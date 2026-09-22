-- Break a same-year tie in a series by the Wikidata ordinal. Adam, 2026-09-22.
--
-- WHAT WAS WRONG. The collapse picks the entry to show with
-- `order by grp, release_year asc nulls last, id`. Two entries of one series released in
-- the SAME year cannot be separated by release_year, so the decision fell through to `id`
-- — Movie of the Night's show id, which carries no meaning at all. The Fear Street trilogy
-- shipped 1994, 1978 and 1666 across three weeks of July 2021, so which one a user was
-- offered was arbitrary, and in practice it was the middle film. South Park's two 2021
-- entries are the same story.
--
-- ⚠ THIS IS NOT A REVERSAL OF "IGNORE WIKIDATA ORDINALS". That decision exists because
-- Star Wars carries both ordinal 1 and ordinal 4 for the same film, and because 16% of
-- links have no ordinal at all. Neither applies here: release_year is still the primary
-- key of the ordering, so entries in different years — which is every Star Wars case —
-- never reach the ordinal, and a missing ordinal falls through to `id` exactly as before.
-- The ordinal only ever decides between films the release year has already tied.
--
-- ⚠ COPIED MECHANICALLY FROM 20260922140000_all_services_fallback.sql, WHICH IS THE
-- CURRENT DEFINITION, AND ONLY THE `grouped` SELECT AND THE `collapsed` ORDER BY WERE
-- EDITED. This is the tenth recreation of this function. Basing one on an older ancestor
-- silently reverts everything added since; it has happened once and cost the synopses.
--
-- The extra column rides through `select distinct on (grp) *` and is never returned: the
-- final select names its columns, so no caller changes and the return table is identical.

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
    select
      p.id as user_id,
      p.country_code,
      -- NO SERVICES MEANS ALL SERVICES. See this migration's header.
      coalesce(
        nullif(array_agg(us.service_id) filter (where us.service_id is not null), '{}'),
        (select array_agg(cs.service_id order by cs.service_id)
           from country_service cs
          where cs.country_code = p.country_code)
      ) as services
    from profile p
    left join user_service us on us.user_id = p.id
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
            when p_signals ? 'old' and e.release_year is not null
                 and e.release_year < (p_signals -> 'old' ->> 'threshold')::int
            then -((p_signals -> 'old' ->> 'penalty')::numeric
                   + ((p_signals -> 'old' ->> 'threshold')::int - e.release_year)
                     / (p_signals -> 'old' ->> 'slope')::numeric)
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
      max(s.score) over (partition by coalesce(ms.series_qid, 'movie:' || s.id)) as series_score,
      -- Only ever a TIEBREAK — see the header. Carried through the collapse and never
      -- returned; the final select names its columns.
      ms.ordinal as series_ordinal
    from scored s
    left join movie_series ms on ms.movie_id = s.id and ms.chosen
  ),
  collapsed as (
    -- One row per series: the earliest still-eligible member, which is the earliest the
    -- user has not already seen.
    --
    -- ⚠ release_year CANNOT SEPARATE ENTRIES THAT SHIPPED IN THE SAME YEAR, and the id it
    -- fell through to is Movie of the Night's show id — arbitrary. The Fear Street trilogy
    -- is all 2021, so which third of it a user met was effectively random, and it was the
    -- middle one. The ordinal breaks that tie and nothing else: release_year is still
    -- consulted first, so it never reaches the Star Wars case the no-ordinals rule exists
    -- for. Where Wikidata states no ordinal — 16% of links — it falls through to id as
    -- before, which is no worse than it was.
    select distinct on (grp) *
    from grouped
    order by grp, release_year asc nulls last, series_ordinal asc nulls last, id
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
