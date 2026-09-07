-- The two columns the watching screen reads, and the one property that matters about them:
-- both are optional everywhere else, so nothing that already worked may start failing.
begin;
set local role postgres;

insert into auth.users (id) values ('66666666-6666-6666-6666-666666666666');
insert into service (id,name) values ('netflix','Netflix');
insert into country_service values ('IT','netflix');
insert into profile (id,name,email,country_code)
  values ('66666666-6666-6666-6666-666666666666','Adam','bd@e.com','IT');
insert into user_service values ('66666666-6666-6666-6666-666666666666','netflix');

do $$
declare u uuid := '66666666-6666-6666-6666-666666666666';
begin
  -- A movie inserted the way the sync does it, with no backdrop at all.
  insert into movie (id,title) values ('m1','No Backdrop');
  if (select backdrop_url from movie where id='m1') is not null then
    raise exception 'BACKDROP FAILED: must default null so an existing sync is unaffected';
  end if;

  update movie set backdrop_url = 'https://cdn/x/1080.jpg' where id='m1';
  if (select backdrop_url from movie where id='m1') is null then
    raise exception 'BACKDROP FAILED: not stored';
  end if;

  -- Committing without a why — the movie-based quiz and the library both do this.
  insert into user_movie (user_id,movie_id,state,pending_since)
    values (u,'m1','pending', now());
  if (select why from user_movie where user_id=u and movie_id='m1') is not null then
    raise exception 'WHY FAILED: must be optional, a commitment can have no reason';
  end if;

  update user_movie set why = 'Because you asked for an adventure.'
    where user_id=u and movie_id='m1';
  if (select why from user_movie where user_id=u and movie_id='m1') is null then
    raise exception 'WHY FAILED: not stored';
  end if;

  -- And it survives the pending -> watched transition, which upserts the whole row.
  insert into user_movie (user_id,movie_id,state,state_changed_at,pending_since,why)
    values (u,'m1','watched', now(), null, 'Because you asked for an adventure.')
    on conflict (user_id,movie_id) do update
      set state = excluded.state, pending_since = excluded.pending_since, why = excluded.why;
  if (select why from user_movie where user_id=u and movie_id='m1') is null then
    raise exception 'WHY FAILED: lost when the movie was marked watched';
  end if;

  raise notice 'PASSED backdrop_and_why';
end $$;

rollback;
