-- Flow 5's write path: committing to a movie tonight, and closing the loop afterwards.
-- Plus rule 4 at series scale, which is the only part of this that is not a plain write.
--
-- Nothing wrote `pending` before this. The library displayed the state and could settle
-- it, but no code ever created one — "Watch tonight" is the only producer, and it had no
-- onPress. So the whole lifecycle below is new, not a change to something running.

-- WHY A COLUMN AND NOT ARITHMETIC ON pending_since. The six-hour prompt has an X that
-- means "nothing recorded, movie stays pending, ask again after another 6 hours". That
-- cannot be read off pending_since: the movie is still >= 6h pending the instant the
-- sheet closes, so the prompt would fire again on the very next app open and the X would
-- be a button that does nothing. deferred_at records when it was last pushed away, and
-- the threshold is measured from whichever of the two is later.
--
-- Deliberately NOT done by bumping pending_since. The library sorts and reasons about how
-- long a movie has been waiting; moving that timestamp every time someone dismisses a
-- sheet would make "pending since" a lie about when they chose it.
alter table user_movie add column deferred_at timestamptz;

-- The movie the app should ask about on this app open, or no row.
--
-- OLDEST FIRST, AND ONLY ONE. Adam's call: if two movies are both due, the second waits
-- for the next open rather than being chained behind the first. Being asked about two
-- movies in a row on launch reads as nagging, and the older question is the one worth
-- closing.
--
-- p_user follows count_eligible_by_service()'s pattern so the SQL tests can call it
-- without a GoTrue session. RLS on user_movie is what actually stops it being pointed at
-- someone else's rows; the coalesce is the convenience, not the guard.
create or replace function pending_confirmation(p_user uuid default null)
returns table (
  movie_id      text,
  title         text,
  poster_url    text,
  release_year  int,
  pending_since timestamptz
)
language sql
stable
as $$
  select m.id, m.title, m.poster_url, m.release_year, um.pending_since
  from user_movie um
  join movie m on m.id = um.movie_id
  where um.user_id = coalesce(p_user, auth.uid())
    and um.state = 'pending'
    and coalesce(um.deferred_at, um.pending_since) <= now() - interval '6 hours'
  order by um.pending_since
  limit 1;
$$;

-- RULE 4: disliking one entry suppresses the WHOLE series. Adam's decision, re-confirmed
-- at real scale on 2026-09-07 — say no to Star Wars and all 9 go, not just the one shown.
--
-- Suppressing only the tapped entry would be worse than doing nothing: the franchise
-- collapse in suggest_candidates() would simply offer the NEXT Star Wars to someone who
-- had just said no to Star Wars, which is the defect wearing a different number.
--
-- WHAT MAKES THIS SAFE is rule 6, already built: only actual series carry a `chosen` row,
-- so Captain Marvel — whose every Wikidata series is an umbrella — resolves to nothing and
-- suppresses exactly itself. "I love the Marvel movies but I hated Captain Marvel" needs
-- no special case; it falls out of the resolution that was already there.
--
-- IT RETURNS WHAT IT DID, and that is not decoration. The app tells the user the
-- consequence of the tap, and a toast that says "we won't show this movie again" while
-- quietly removing nine of them is a lie they will eventually catch. The label is null
-- when the movie is in no series, which is the app's signal to say "movie" instead.
create or replace function suppress_with_series(
  p_movie  text,
  p_source suppression_source,
  p_user   uuid default null
)
returns table (suppressed int, series_label text)
language plpgsql
as $$
declare
  v_user  uuid := coalesce(p_user, auth.uid());
  v_qid   text;
  v_label text;
  v_ids   text[];
begin
  select ms.series_qid, ms.series_label into v_qid, v_label
  from movie_series ms
  where ms.movie_id = p_movie and ms.chosen;

  if v_qid is null then
    v_ids := array[p_movie];
  else
    -- The movie's own chosen row carries this qid, so it is always in this set.
    select array_agg(ms.movie_id) into v_ids
    from movie_series ms
    where ms.series_qid = v_qid and ms.chosen;
  end if;

  -- do nothing, not do update: a movie already suppressed keeps the reason it was first
  -- suppressed for. Overwriting would let a later 'already_seen' quietly downgrade a
  -- 'disliked', and both exclude identically, so there is nothing to gain by churning it.
  insert into user_suppression (user_id, movie_id, source)
  select v_user, id, p_source from unnest(v_ids) as id
  on conflict (user_id, movie_id) do nothing;

  -- The count is what the user can no longer be shown, not how many rows were inserted.
  -- Those differ whenever part of the series was already suppressed, and the number the
  -- user needs is the first one.
  return query select array_length(v_ids, 1), v_label;
end;
$$;
