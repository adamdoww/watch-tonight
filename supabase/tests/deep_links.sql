-- The deep-link columns: optional everywhere, so nothing that already works can break.
begin;
set local role postgres;

insert into service (id,name,logo_url) values ('netflix','Netflix','https://cdn/dark.svg');
insert into movie (id,title) values ('dl1','A Movie');

do $$
begin
  -- An availability row written the way the sync writes it today, with no link.
  insert into availability (movie_id,service_id,country_code,type)
    values ('dl1','netflix','IT','subscription');
  if (select link from availability where movie_id='dl1') is not null then
    raise exception 'LINK FAILED: must default null so the existing sync is unaffected';
  end if;

  update availability set link = 'https://www.netflix.com/title/123',
                          video_link = 'https://www.netflix.com/watch/123'
    where movie_id='dl1';
  if (select link from availability where movie_id='dl1') is null
     or (select video_link from availability where movie_id='dl1') is null then
    raise exception 'LINK FAILED: not stored';
  end if;

  -- A service bootstrapped before the white mark existed keeps working.
  if (select logo_white_url from service where id='netflix') is not null then
    raise exception 'WHITE LOGO FAILED: must be optional';
  end if;
  update service set logo_white_url = 'https://cdn/white.svg' where id='netflix';
  if (select logo_white_url from service where id='netflix') is null then
    raise exception 'WHITE LOGO FAILED: not stored';
  end if;

  raise notice 'PASSED deep_links';
end $$;

rollback;
