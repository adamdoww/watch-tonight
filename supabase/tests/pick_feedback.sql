-- A verdict is owned by whoever left it, a GUEST may leave one, and it OUTLIVES them.
begin;

insert into auth.users (id) values
  ('eeeeeeee-0000-0000-0000-00000000e001'),   -- a guest
  ('eeeeeeee-0000-0000-0000-00000000e002');   -- somebody else

insert into service (id, name) values ('netflix', 'Netflix');
insert into country_service values ('GB', 'netflix');
insert into movie (id, title) values ('pf1', 'A Movie');
insert into profile (id, country_code) values
  ('eeeeeeee-0000-0000-0000-00000000e001', 'GB'),
  ('eeeeeeee-0000-0000-0000-00000000e002', 'GB');

insert into quiz_session (id, user_id, kind, answers) values
  ('eeeeeeee-1111-0000-0000-00000000e001', 'eeeeeeee-0000-0000-0000-00000000e001',
   'main', '{"want":"cry","pace":"steady"}'::jsonb);

grant usage on schema public, auth to authenticated;
grant select, insert, update on pick_feedback to authenticated;
grant select on quiz_session to authenticated;

create or replace function auth.uid() returns uuid
  language sql stable as $$ select 'eeeeeeee-0000-0000-0000-00000000e001'::uuid $$;
-- Anonymous, which is the whole point of the first assertion.
create or replace function auth.jwt() returns jsonb
  language sql stable as $$ select '{"is_anonymous": true}'::jsonb $$;

do $$
declare v pick_verdict; a jsonb; n int;
begin
  set local role authenticated;

  -- 1. A guest may rate. Rule 12 closes the library to them and deliberately not this.
  insert into pick_feedback (user_id, quiz_session_id, movie_id, verdict)
  values ('eeeeeeee-0000-0000-0000-00000000e001', 'eeeeeeee-1111-0000-0000-00000000e001',
          'pf1', 'bad');

  -- 2. The answers ride along, copied by the trigger rather than sent by the caller.
  select answers into a from pick_feedback where movie_id = 'pf1';
  if a ->> 'want' is distinct from 'cry' then
    raise exception 'PICK FEEDBACK FAILED: answers not captured, got %', a;
  end if;

  -- 3. Changing your mind rewrites rather than duplicating.
  insert into pick_feedback (user_id, quiz_session_id, movie_id, verdict)
  values ('eeeeeeee-0000-0000-0000-00000000e001', 'eeeeeeee-1111-0000-0000-00000000e001',
          'pf1', 'good')
  on conflict (user_id, quiz_session_id, movie_id) do update set verdict = excluded.verdict;

  select count(*), max(verdict) into n, v from pick_feedback where movie_id = 'pf1';
  if n <> 1 or v <> 'good' then
    raise exception 'PICK FEEDBACK FAILED: % row(s), verdict %', n, v;
  end if;

  -- 4. And never on behalf of somebody else.
  begin
    insert into pick_feedback (user_id, quiz_session_id, movie_id, verdict)
    values ('eeeeeeee-0000-0000-0000-00000000e002', 'eeeeeeee-1111-0000-0000-00000000e001',
            'pf1', 'good');
    raise exception 'PICK FEEDBACK FAILED: rated on behalf of another user';
  exception when insufficient_privilege then
    if sqlerrm not like '%row-level security%' then
      raise exception 'PICK FEEDBACK FAILED: rejected, but not by the policy — %', sqlerrm;
    end if;
  end;

  raise notice 'PICK FEEDBACK PASSED: a guest may rate, once per pick, only as themselves';
end $$;
reset role;

-- 5. THE ASSERTION THE WHOLE DESIGN EXISTS FOR. Deleting the account takes the profile,
--    which takes the quiz session — and the verdict must survive BOTH, stripped of who
--    left it and still carrying what they were asked.
delete from auth.users where id = 'eeeeeeee-0000-0000-0000-00000000e001';

do $$
declare r record; sessions int;
begin
  select count(*) into sessions from quiz_session;
  if sessions <> 0 then
    raise exception 'SURVIVAL FAILED: the quiz session outlived the account';
  end if;

  select * into r from pick_feedback where movie_id = 'pf1';
  if r is null then
    raise exception 'SURVIVAL FAILED: the verdict was deleted with the account';
  end if;
  if r.user_id is not null or r.quiz_session_id is not null then
    raise exception 'SURVIVAL FAILED: attribution survived — user % session %',
      r.user_id, r.quiz_session_id;
  end if;
  if r.answers ->> 'want' is distinct from 'cry' then
    raise exception 'SURVIVAL FAILED: the answers went with the session, got %', r.answers;
  end if;
  if r.verdict <> 'good' then
    raise exception 'SURVIVAL FAILED: verdict is %', r.verdict;
  end if;

  raise notice 'SURVIVAL PASSED: verdict and answers outlived the account, attribution stripped';
end $$;

rollback;
