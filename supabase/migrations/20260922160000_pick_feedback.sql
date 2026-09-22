-- "Was this a good suggestion?" — Adam, 2026-09-22.
--
-- WHAT IT IS FOR. The app's whole claim is that it suggests movies you would not have
-- thought of, and nothing in the database has ever recorded whether it worked. Watched,
-- suppressed and refreshed are all about the MOVIE; this is about the PICK. Adam: "i can
-- aggregate the bad suggestions and find out why it was a bad suggestion and do whatever I
-- can to perfect the suggestion system."
--
-- ⚠ IT CHANGES NOTHING ABOUT WHAT ANYONE IS SERVED, AND THAT IS DELIBERATE. Data only, for
-- now. The scoring is tuned and measured against real pools, and feeding an unvalidated
-- signal into it would move every number in "The scoring" section of CLAUDE.md before
-- anyone had read a single verdict. "Not for me" already exists for "stop showing me this".
--
-- ⚠ THE ROW OUTLIVES BOTH THE USER AND THE QUIZ, AND THAT IS THE WHOLE POINT. Adam: "i do
-- NOT want feedback to delete with the account." Every other user table cascades from
-- `profile`; this one does not, and it takes THREE things to hold that:
--
--   1. `user_id` is `on delete set null`, the same treatment `ai_usage` gets — the verdict
--      survives with its attribution stripped. While the account exists the row says who
--      left it, which is what Adam asked for; once they are gone it cannot.
--   2. `quiz_session_id` is `on delete set null` TOO, and forgetting this would have undone
--      point 1 completely: quiz_session cascades from profile, so a cascading session id
--      would have deleted every verdict the moment the account went, by the back door.
--   3. `answers` is DENORMALIZED onto the row, because a nulled session id takes the
--      answers with it — and the answers are the analysis. "This pick was bad" is a
--      complaint; "this pick was bad for make-me-cry, keep-it-moving, no hard no's" is a
--      finding. Filled by the trigger below rather than sent by the client, so it cannot
--      be forged and no caller has to remember.
--
-- ⚠ GUESTS MAY WRITE HERE, AND THIS IS THE ONE PLACE THEY MAY. Architecture rule 12 closes
-- `user_movie` and `user_suppression` to anonymous users because those are saved state that
-- changes future picks. A verdict is not: it changes nothing they get served, so the rule
-- does not reach it. Excluding them would bias the data toward people invested enough to
-- register, and after the 5.1.1(v) fix they are most of the users. There is no is_guest()
-- test in the policy below, and its absence is the decision.
--
-- The primary key is one verdict per movie PER QUIZ. Changing your mind updates the row;
-- the same movie suggested again on another night is a separate row, which is correct —
-- a pick that was wrong for "make me laugh" can be right for "make me cry".
--
-- ⚠ `movie_id` STILL CASCADES, unlike the other two. A verdict about a movie that has left
-- the catalog cannot be analysed anyway: the fx_* scores that would explain it are on that
-- same row and go with it. `catalog:retire --orphans` is the only thing that deletes
-- movies, it is deliberate, and it already reports what it is about to remove.

create type pick_verdict as enum ('good', 'bad');

create table pick_feedback (
  id              uuid         primary key default gen_random_uuid(),
  user_id         uuid         references profile(id) on delete set null,
  quiz_session_id uuid         references quiz_session(id) on delete set null,
  movie_id        text         not null references movie(id) on delete cascade,
  verdict         pick_verdict not null,
  /** The five answers that produced this pick, copied at write time. See the header. */
  answers         jsonb,
  created_at      timestamptz  not null default now()
);

-- One verdict per movie per quiz, enforced without making those columns the primary key —
-- they are nullable now, and a null in a primary key is not allowed.
create unique index pick_feedback_one_per_pick
  on pick_feedback (user_id, quiz_session_id, movie_id);

-- What the analysis actually reads: every bad verdict, newest first.
create index pick_feedback_verdict_idx on pick_feedback (verdict, created_at desc);

/**
 * Copies the answers onto the row at write time.
 *
 * A trigger rather than a client field: the app would have to carry the answers to the
 * picks screen purely to write them back, and a client-supplied copy could disagree with
 * the session it claims to come from. Runs as the caller, so RLS on quiz_session still
 * applies — someone rating against a session they do not own simply gets no answers.
 */
create or replace function pick_feedback_capture_answers() returns trigger
language plpgsql
as $$
begin
  if new.answers is null and new.quiz_session_id is not null then
    select qs.answers into new.answers from quiz_session qs where qs.id = new.quiz_session_id;
  end if;
  return new;
end $$;

create trigger pick_feedback_answers
  before insert on pick_feedback
  for each row execute function pick_feedback_capture_answers();

-- Every new table gets RLS in the commit that creates it: the project ref is public, so a
-- gap is exploitable the moment it is pushed rather than theoretically.
alter table pick_feedback enable row level security;

/*
 * Own rows only — and a NULLED row belongs to nobody, so nobody can read it back through
 * the API. That is correct and deliberate: the analysis is Adam's, and it runs with the
 * secret key from a script, not from a phone.
 */
create policy own_rows on pick_feedback
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
