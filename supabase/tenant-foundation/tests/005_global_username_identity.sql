-- Global username identity integration tests. Disposable PostgreSQL only.
begin;

insert into auth.users(id) values
  ('81000000-0000-0000-0000-000000000001'),
  ('82000000-0000-0000-0000-000000000002'),
  ('83000000-0000-0000-0000-000000000003');
insert into public.profiles(id, username) values
  ('81000000-0000-0000-0000-000000000001', 'Alice.Example'),
  ('82000000-0000-0000-0000-000000000002', 'second.user');

do $username_tests$
begin
  if (select username from public.profiles where id = '81000000-0000-0000-0000-000000000001') <> 'alice.example' then
    raise exception 'Username trigger did not normalize mixed-case input';
  end if;

  begin
    insert into public.profiles(id, username)
    values ('83000000-0000-0000-0000-000000000003', 'ALICE.EXAMPLE');
    raise exception 'Case-insensitive duplicate username was accepted';
  exception when unique_violation then null;
  end;

  begin
    insert into public.profiles(id, username)
    values ('83000000-0000-0000-0000-000000000003', 'ab');
    raise exception 'Username shorter than 3 characters was accepted';
  exception when check_violation then null;
  end;

  begin
    insert into public.profiles(id, username)
    values ('83000000-0000-0000-0000-000000000003', null);
    raise exception 'Missing username was accepted';
  exception when not_null_violation then null;
  end;

  begin
    update public.profiles
    set username = 'SECOND.USER'
    where id = '81000000-0000-0000-0000-000000000001';
    raise exception 'Username update bypassed global uniqueness';
  exception when unique_violation then null;
  end;
end
$username_tests$;

do $username_index_contract$
begin
  if not exists (
    select 1
    from pg_index i
    join pg_class t on t.oid = i.indrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_class idx on idx.oid = i.indexrelid
    where n.nspname = 'public'
      and t.relname = 'profiles'
      and i.indisunique and i.indisvalid
      and position('lower(username)' in pg_get_indexdef(i.indexrelid)) > 0
  ) then
    raise exception 'Global case-insensitive username unique index is missing or invalid';
  end if;
end
$username_index_contract$;

rollback;
