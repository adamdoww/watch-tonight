-- The franchise rule, part 1: what a series IS.
--
-- WHY. "Take me on an adventure" returns 18 franchise entries in its top 30 — four Star
-- Wars, three Harry Potter, two Lord of the Rings. Each is individually a correct answer;
-- three Harry Potters in a set of three reads as broken. Nothing in the scoring knows what
-- a franchise is, and fame and rating both reward them, so they cluster at the top of
-- exactly the answers people pick most.
--
-- Adam's rule: a franchise collapses to exactly ONE entry, and the one shown is the
-- earliest the user has not seen. Never seen LOTR 1 -> show LOTR 1. Seen it -> show LOTR 2.
--
-- WHERE THE DATA COMES FROM. Wikidata, CC0: P179 (part of the series) joined on P345
-- (IMDb id), which the catalog carries for 15,535 of 15,535 movies. Free, and it spends no
-- Movie of the Night quota — the quota that actually matters. Measured on the real
-- catalog: 1,325 links, 1,094 movies in at least one series, 372 distinct series.
-- TMDB is not involved and must not be: $149/mo for a commercial product.
--
-- THE HARD PART IS NOT FETCHING, IT IS DECIDING WHAT COUNTS. Most of what Wikidata calls a
-- series is not a franchise. Measured, the biggest ones in this catalog are:
--
--     63  Walt Disney Animation Studios feature film
--     36  Marvel Cinematic Universe
--     34  Mickey Mouse
--     31  BBC's 100 Greatest Films of the 21st Century
--     28  list of Pixar films
--     26  DreamWorks Animation feature films
--
-- Collapsing on any of those but Mickey Mouse would delete ~30 good movies from a
-- shortlist — and they are the well-rated ones, so they are exactly the movies that reach
-- a top 30. That is far worse than the defect being fixed. Hence rule 6: umbrellas are
-- never series. Iron Man 1/2/3 is a series; the MCU is not.
--
-- THE RESOLUTION IS SEPARATE FROM THE FETCH, ON PURPOSE. Raw links are stored verbatim and
-- resolve_movie_series() picks one per movie, so the rule can be re-argued and re-run
-- without re-fetching 15,535 movies.

create table movie_series (
  movie_id     text        not null references movie(id) on delete cascade,
  series_qid   text        not null,               -- Wikidata Q-id, e.g. Q11891 for Star Wars
  series_label text        not null,               -- English label, falling back to `mul`
  series_types text[]      not null default '{}',  -- the series' own P31 values
  ordinal      int,                                -- P1545, where Wikidata states one
  -- Set by resolve_movie_series(). Kept on the raw row rather than in a second table so
  -- re-resolving is one UPDATE and the rule's inputs and its answer stay side by side.
  chosen       boolean     not null default false,
  fetched_at   timestamptz not null default now(),
  primary key (movie_id, series_qid)
);

-- Counting members per series is the resolution's inner loop.
create index movie_series_qid_idx on movie_series (series_qid);

-- Both the invariant and the lookup: exactly one chosen series per movie, and
-- suggest_candidates joins on it once per candidate.
create unique index movie_series_chosen_idx on movie_series (movie_id) where chosen;

-- Catalog data, so it follows the catalog convention: any signed-in user may read it,
-- only the service role writes. RLS in the same migration that creates the table, because
-- the repo is public and the project ref with it.
alter table movie_series enable row level security;
create policy catalog_read on movie_series for select to authenticated using (true);

/**
 * Is this "series" actually an umbrella rather than a franchise?
 *
 * Two independent signals, because measured against the real catalog they catch DISJOINT
 * sets and neither alone is enough:
 *
 *   labels  catch the studio and shared-universe umbrellas that are correctly typed as
 *           film series — "Walt Disney Animation Studios feature film" (63 movies),
 *           "DreamWorks Animation feature films" (26), "Studio Ghibli Feature Films" (23),
 *           "DC Extended Universe" (12), "Batman in film" (11).
 *
 *   types   catch the ones whose label reads exactly like a franchise. "BBC's 100 Greatest
 *           Films of the 21st Century" is 31 of the best movies in the catalog and no
 *           pattern would ever have flagged it; Wikidata types it `Wikimedia list article`
 *           and says so outright.
 *
 * `fictional universe` is deliberately NOT rejected. The only multi-member series carrying
 * it are The Conjuring Universe and MonsterVerse, and both are collapses we WANT — the
 * measured baseline listed "2x The Conjuring" as a redundancy to fix. `shared universe`
 * is what catches the MCU, which is the case rule 6 is actually about.
 *
 * Biased towards SPLITTING. Over-splitting shows two movies from one franchise, which is
 * the defect we already have; over-merging hides a good movie entirely and no one ever
 * sees what was lost.
 */
create or replace function series_is_umbrella(p_label text, p_types text[])
returns boolean
language sql
immutable
as $$
  select
    p_label ~* '\ylist of\y'          -- list of Pixar films
    or p_label ~* 'feature films?\y'  -- Walt Disney Animation Studios feature film
    or p_label ~* '\yproductions\y'   -- list of Sony Pictures Animation productions
    or p_label ~* 'cinematic universe'-- Marvel Cinematic Universe, and its Phase N children
    or p_label ~* 'extended universe' -- DC Extended Universe
    or p_label ~* '\ysagas?\y'        -- The Infinity Saga, The Multiverse Saga
    or p_label ~* '\yin films?\y'     -- Batman in film, The Smurfs in film
    or p_types && array[
         'Wikimedia list article',       -- BBC's 100 Greatest Films of the 21st Century
         'shared universe',              -- Marvel Cinematic Universe, Sony's Spider-Man Universe
         'series of creative works',     -- Disney Renaissance, an era rather than a franchise
         'crossover fiction',            -- Alien vs. Predator
         'brand',                        -- the MCU Phase groupings
         'portrayal of subject on film'  -- Superman in film, Spider-Man in film
       ];
$$;

/**
 * Is this a set of UNRELATED movies grouped by a critic, a director's theme or a marketing
 * banner, rather than a franchise of sequels?
 *
 * Adam's rule is that only ACTUAL series collapse. Wikidata does not distinguish them:
 * *The Red Curtain Trilogy* (Romeo + Juliet, Moulin Rouge!), *The Vengeance Trilogy* and
 * *Golden Heart trilogy* are typed `film trilogy` exactly as *The Dark Knight trilogy*,
 * *The Hobbit trilogy* and the *Dollars Trilogy* are — and the first three share no story,
 * no characters and no continuity. Collapsing those hides a good movie behind an unrelated
 * one, which is the failure direction that costs the most.
 *
 * THE SIGNAL: a real franchise names itself in its own entries. Strip the grouping noun
 * from the label and what remains appears in at least one member's title — "The Dark Knight
 * trilogy" leaves "The Dark Knight", which is a movie; "Dollars Trilogy" leaves "Dollars",
 * which is in A Fistful of Dollars. A critic's grouping leaves "The Red Curtain" or
 * "Golden Heart", which is in nothing, because the name was invented to describe the set
 * rather than taken from it.
 *
 * Deliberately narrow: it only ever fires on a label that names a grouping noun. Articles
 * are NOT stripped, and that is load-bearing — "The Vengeance Trilogy" must be tested as
 * "The Vengeance", which matches nothing. Reduced to "Vengeance" it would match Lady
 * Vengeance and the grouping would survive.
 *
 * The q-id list is for the ones no rule can express: named banners over unrelated movies.
 * Keep it SHORT and justify every entry. Anything that can be caught by a rule should be.
 */
create or replace function series_is_loose_grouping(p_qid text, p_label text)
returns boolean
language sql
stable
as $$
  select
    -- Ealing comedies: nine unrelated British comedies made by one studio, 1947-56.
    -- Welcome to the Blumhouse: eight unrelated horror movies under one release banner.
    p_qid in ('Q5325474', 'Q104848477')
    or (
      p_label ~* '\y(trilogy|duology|tetralogy|pentalogy|hexalogy|octology)\y'
      and length(regexp_replace(
            lower(regexp_replace(p_label,
              '\y(trilogy|duology|tetralogy|pentalogy|hexalogy|octology)\y', '', 'gi')),
            '[^a-z0-9]', '', 'g')) >= 4
      and not exists (
        select 1
        from movie_series ms
        join movie m on m.id = ms.movie_id
        where ms.series_qid = p_qid
          and regexp_replace(lower(m.title), '[^a-z0-9]', '', 'g')
              like '%' || regexp_replace(
                     lower(regexp_replace(p_label,
                       '\y(trilogy|duology|tetralogy|pentalogy|hexalogy|octology)\y', '', 'gi')),
                     '[^a-z0-9]', '', 'g') || '%'
      )
    );
$$;

/**
 * Chooses ONE series per movie from its raw links. Re-runnable: it clears every previous
 * choice first, so changing series_is_umbrella and calling this again is the whole update.
 *
 * The order of preference, and why each step is there:
 *
 *   1. the label appears in the movie's TITLE. Deadpool 2 links to both Deadpool (3
 *      movies here) and X-Men (9). Member count alone files it under X-Men, which is
 *      wrong — its own name says which franchise it is.
 *   2. most members IN OUR CATALOG. This is what stops Star Wars splitting into three
 *      trilogies so one film from each can still land in the same set of three. It has to
 *      come second, not first: The Empire Strikes Back does not contain the words
 *      "Star Wars", so step 1 abstains and this decides.
 *   3. longest label. Among equals, the more specific name — The Amazing Spider-Man over
 *      Spider-Man for The Amazing Spider-Man 2.
 *   4. the q-id, so the result is deterministic rather than whatever the planner returns.
 *
 * The title test strips punctuation from both sides, so "Spider-Man" matches
 * "Spider-Man: No Way Home", and ignores labels under 4 characters, where substring
 * matching starts finding words inside other words.
 *
 * Verified against Adam's six documented cases on the live catalog: Iron Man 2 -> Iron Man,
 * Avengers: Age of Ultron -> Avengers, Trolls Band Together -> Trolls, Batman Returns ->
 * Batman, Deadpool 2 -> Deadpool (over X-Men), and Captain Marvel -> NO SERIES, because
 * every one of its labels is an umbrella. That last one is what makes "disliking one entry
 * suppresses the series" safe to build later: hating Captain Marvel suppresses nothing,
 * while hating Iron Man 2 suppresses a tight trilogy, which is what was wanted.
 */
create or replace function resolve_movie_series()
returns void
language sql
as $$
  update movie_series set chosen = false where chosen;

  update movie_series ms set chosen = true
  from (
    select
      l.movie_id,
      l.series_qid,
      row_number() over (
        partition by l.movie_id
        order by
          case
            when length(regexp_replace(lower(l.series_label), '[^a-z0-9]', '', 'g')) >= 4
             and regexp_replace(lower(mv.title), '[^a-z0-9]', '', 'g')
                 like '%' || regexp_replace(lower(l.series_label), '[^a-z0-9]', '', 'g') || '%'
            then 0 else 1
          end,
          n.members desc,
          length(l.series_label) desc,
          l.series_qid
      ) as rn
    from movie_series l
    join movie mv on mv.id = l.movie_id
    join (select series_qid as qid, count(*) as members from movie_series group by 1) n
      on n.qid = l.series_qid
    where not series_is_umbrella(l.series_label, l.series_types)
      and not series_is_loose_grouping(l.series_qid, l.series_label)
  ) pick
  where pick.rn = 1
    and ms.movie_id = pick.movie_id
    and ms.series_qid = pick.series_qid;
$$;

-- Maintenance, run by the service role from scripts/fetch-series.ts. Nothing signed in
-- has any business rewriting the catalog's series assignments.
revoke all on function public.resolve_movie_series() from public, anon, authenticated;

-- Supabase's default privileges already grant this to service_role at creation; the grant
-- is restated so the revoke above cannot strip it, and guarded so this same file still
-- applies to the throwaway Postgres in supabase/tests/run.sh, which has no such role.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.resolve_movie_series() to service_role';
  end if;
end $$;
