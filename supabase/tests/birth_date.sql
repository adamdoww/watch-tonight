-- The column must exist, accept a date, and stay optional.
begin;
insert into auth.users (id, email) values ('bbbbbbbb-0000-0000-0000-000000000001','dob@example.com');
insert into service (id,name) values ('netflix','Netflix');
insert into country_service values ('IT','netflix');

insert into profile (id, name, email, country_code, birth_date)
values ('bbbbbbbb-0000-0000-0000-000000000001','Adam','dob@example.com','IT','1990-02-18');

do $$
declare got date; nullable text;
begin
  select birth_date into got from profile where email='dob@example.com';
  if got is distinct from date '1990-02-18' then
    raise exception 'BIRTH DATE FAILED: stored % ', got;
  end if;
  select is_nullable into nullable from information_schema.columns
    where table_name='profile' and column_name='birth_date';
  if nullable <> 'YES' then
    raise exception 'BIRTH DATE FAILED: column should be nullable, is %', nullable;
  end if;
  raise notice 'BIRTH DATE PASSED: % stored, column nullable', got;
end $$;
rollback;
