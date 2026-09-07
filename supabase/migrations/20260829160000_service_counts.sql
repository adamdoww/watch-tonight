-- Per-service eligible counts, for the home screen's ring lockup: the deduplicated total
-- sits in the ring and the per-service numbers flank it.
--
-- This repeats count_eligible()'s predicate rather than approximating it. The two numbers
-- are read side by side, so counting them under different rules would show the user a
-- contradiction — a movie they had already watched would be missing from the total and
-- present in the service beside it.
--
-- The service numbers deliberately do NOT sum to the total. A movie on both Netflix and
-- Prime is one movie to watch, but it counts once for each service, which is what
-- "how much is on Netflix" means.
create or replace function count_eligible_by_service(p_user uuid default null)
returns table (service_id text, service_name text, eligible bigint)
language sql
stable
as $$
  with ctx as (
    select p.id as user_id, p.country_code, array_agg(us.service_id) as services
    from profile p
    join user_service us on us.user_id = p.id
    where p.id = coalesce(p_user, auth.uid())
    group by p.id, p.country_code
  )
  select a.service_id, s.name, count(distinct m.id)
  from movie m
  join availability a on a.movie_id = m.id
  join ctx c on a.country_code = c.country_code and a.service_id = any(c.services)
  join service s on s.id = a.service_id
  where (a.expires_at is null or a.expires_at > now())
    and not exists (
      select 1 from user_movie um
      where um.user_id = c.user_id and um.movie_id = m.id
        and um.state in ('watched', 'pending')
    )
    and not exists (
      select 1 from user_suppression sup
      where sup.user_id = c.user_id and sup.movie_id = m.id
        and sup.source in ('already_seen', 'disliked')
    )
  group by a.service_id, s.name
  -- Biggest first: the screen shows the strongest services and the order stays stable
  -- between opens.
  order by count(distinct m.id) desc, s.name;
$$;
