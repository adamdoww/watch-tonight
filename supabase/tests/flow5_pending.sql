-- Flow 5: the six-hour prompt's timing, and rule 4's reach.
--
-- The two things that would be silently wrong in production and invisible in review: an X
-- on the prompt that does not actually defer anything, and a dislike that suppresses one
-- movie while the app tells the user it suppressed a franchise.
begin;
set local role postgres;

insert into auth.users (id) values ('55555555-5555-5555-5555-555555555555');
insert into service (id,name) values ('netflix','Netflix');
insert into country_service values ('IT','netflix');
insert into profile (id,name,email,country_code)
  values ('55555555-5555-5555-5555-555555555555','Adam','flow5@e.com','IT');
insert into user_service values ('55555555-5555-5555-5555-555555555555','netflix');

insert into movie (id,title,release_year) values
  ('sw1','Star Wars',1977),
  ('sw2','The Empire Strikes Back',1980),
  ('sw3','Return of the Jedi',1983),
  ('cm','Captain Marvel',2019),
  ('solo','A Standalone',2015);

insert into availability (movie_id,service_id,country_code,type) values
  ('sw1','netflix','IT','subscription'),('sw2','netflix','IT','subscription'),
  ('sw3','netflix','IT','subscription'),('cm','netflix','IT','subscription'),
  ('solo','netflix','IT','subscription');

-- A real franchise. Captain Marvel deliberately has NO chosen row, which is what
-- resolve_movie_series() does to a movie whose every series is an umbrella — the thing
-- that makes rule 4 safe rather than dangerous.
insert into movie_series (movie_id,series_qid,series_label,series_types,chosen) values
  ('sw1','Q11891','Star Wars','{film series}',true),
  ('sw2','Q11891','Star Wars','{film series}',true),
  ('sw3','Q11891','Star Wars','{film series}',true);

do $$
declare
  u uuid := '55555555-5555-5555-5555-555555555555';
  n int;
  lbl text;
  got text;
begin
  -- ---- 1. The six-hour threshold ----------------------------------------------------
  insert into user_movie (user_id,movie_id,state,pending_since)
    values (u,'solo','pending', now() - interval '2 hours');
  if exists (select 1 from pending_confirmation(u)) then
    raise exception 'THRESHOLD FAILED: asked about a movie pending 2 hours';
  end if;

  update user_movie set pending_since = now() - interval '7 hours'
    where user_id = u and movie_id = 'solo';
  select movie_id into got from pending_confirmation(u);
  if got is distinct from 'solo' then
    raise exception 'THRESHOLD FAILED: 7 hours pending should be asked about, got %', got;
  end if;

  -- ---- 2. The X defers, and this is the assertion the whole column exists for --------
  -- Without deferred_at the movie is still 7h pending the instant the sheet closes, so
  -- the prompt fires again on the very next open and the X is a button that does nothing.
  update user_movie set deferred_at = now() where user_id = u and movie_id = 'solo';
  if exists (select 1 from pending_confirmation(u)) then
    raise exception 'DEFER FAILED: dismissing the prompt did not push it back';
  end if;

  update user_movie set deferred_at = now() - interval '7 hours'
    where user_id = u and movie_id = 'solo';
  if not exists (select 1 from pending_confirmation(u)) then
    raise exception 'DEFER FAILED: it must come back 6 hours after being dismissed';
  end if;

  -- ---- 3. Only pending is ever asked about ------------------------------------------
  update user_movie set state = 'watched', pending_since = null, deferred_at = null
    where user_id = u and movie_id = 'solo';
  if exists (select 1 from pending_confirmation(u)) then
    raise exception 'STATE FAILED: a watched movie is not an open question';
  end if;

  update user_movie set state = 'not_watched' where user_id = u and movie_id = 'solo';
  if exists (select 1 from pending_confirmation(u)) then
    raise exception 'STATE FAILED: not_watched has already been answered';
  end if;

  -- ---- 4. Oldest first, one at a time -----------------------------------------------
  delete from user_movie where user_id = u;
  insert into user_movie (user_id,movie_id,state,pending_since) values
    (u,'solo','pending', now() - interval '9 hours'),
    (u,'cm',  'pending', now() - interval '30 hours');
  if (select count(*) from pending_confirmation(u)) <> 1 then
    raise exception 'QUEUE FAILED: one prompt per app open, not a chain';
  end if;
  select movie_id into got from pending_confirmation(u);
  if got is distinct from 'cm' then
    raise exception 'QUEUE FAILED: the longest-open question comes first, got %', got;
  end if;
  delete from user_movie where user_id = u;

  -- ---- 5. Rule 4: a dislike takes the whole series -----------------------------------
  select suppressed, series_label into n, lbl from suppress_with_series('sw2','disliked',u);
  if n <> 3 or lbl is distinct from 'Star Wars' then
    raise exception 'RULE 4 FAILED: expected 3 movies of "Star Wars", got % of %', n, lbl;
  end if;
  if (select count(*) from user_suppression
      where user_id = u and movie_id in ('sw1','sw2','sw3') and source = 'disliked') <> 3 then
    raise exception 'RULE 4 FAILED: saying no to one entry must remove the series';
  end if;

  -- ---- 6. Rule 6 is what keeps rule 4 safe ------------------------------------------
  -- "I love all the Marvel movies but I hated Captain Marvel." No chosen series, so the
  -- dislike is exactly one movie and no special case is needed anywhere.
  select suppressed, series_label into n, lbl from suppress_with_series('cm','disliked',u);
  if n <> 1 or lbl is not null then
    raise exception 'RULE 6 FAILED: a movie in no series suppresses itself alone, got % of %', n, lbl;
  end if;

  -- ---- 7. The label is what the app tells the user, so it must be honest -------------
  -- A null label is the signal to say "movie"; a present one is the signal to say the
  -- series by name. Getting this backwards is how a toast comes to lie about nine movies.
  select series_label into lbl from suppress_with_series('solo','already_seen',u);
  if lbl is not null then
    raise exception 'LABEL FAILED: a standalone movie has no series to name';
  end if;

  -- ---- 8. Re-running is idempotent and does not rewrite the first reason -------------
  select suppressed into n from suppress_with_series('sw1','already_seen',u);
  if n <> 3 then
    raise exception 'IDEMPOTENCE FAILED: the count is what they can no longer see, got %', n;
  end if;
  if (select count(*) from user_suppression where user_id = u and movie_id = 'sw1'
      and source = 'disliked') <> 1 then
    raise exception 'IDEMPOTENCE FAILED: a later already_seen must not downgrade a dislike';
  end if;

  raise notice 'PASSED flow5_pending';
end $$;

rollback;
