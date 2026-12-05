-- PROPOSAL ONLY: globally unique, case-insensitive usernames for each person.
-- Apply only in a disposable PostgreSQL database. NOT a production migration.
-- The current identity anchor is public.profiles.id -> auth.users.id.
-- One person has one global username, independent of company memberships.

begin;

do $username_preflight$
declare
  v_missing bigint;
  v_invalid bigint;
  v_duplicates bigint;
begin
  select count(*) into v_missing from public.profiles
  where username is null or btrim(username) = '';

  select count(*) into v_invalid from public.profiles
  where username is not null and btrim(username) <> ''
    and btrim(username) !~ '^[A-Za-z0-9._-]{3,30}$';

  select count(*) into v_duplicates
  from (
    select lower(btrim(username))
    from public.profiles
    where username is not null and btrim(username) <> ''
    group by lower(btrim(username))
    having count(*) > 1
  ) collisions;

  if v_missing > 0 or v_invalid > 0 or v_duplicates > 0 then
    raise exception
      'Username preflight failed (missing: %, invalid: %, case-insensitive duplicate groups: %). Resolve identity records before applying this proposal.',
      v_missing, v_invalid, v_duplicates;
  end if;
end
$username_preflight$;

update public.profiles
set username = lower(btrim(username))
where username <> lower(btrim(username));

alter table public.profiles alter column username set not null;

alter table public.profiles
  add constraint profiles_username_normalized_check
  check (
    username = lower(username)
    and username = btrim(username)
    and username ~ '^[a-z0-9._-]{3,30}$'
  );

-- Reuse an equivalent live index when one already exists; do not create duplicate
-- unique indexes during a production migration rehearsal.
do $username_index$
begin
  if not exists (
    select 1
    from pg_index i
    join pg_class t on t.oid = i.indrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'profiles'
      and i.indisunique
      and i.indisvalid
      and position('lower(username)' in pg_get_indexdef(i.indexrelid)) > 0
  ) then
    execute 'create unique index profiles_username_global_ci_uidx on public.profiles (lower(username))';
  end if;
end
$username_index$;

create or replace function private.normalize_profile_username()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if new.username is null then
    raise exception using errcode = '23502', message = 'A username is required';
  end if;

  new.username := lower(btrim(new.username));
  if new.username !~ '^[a-z0-9._-]{3,30}$' then
    raise exception using errcode = '23514',
      message = 'Username must be 3-30 characters using letters, numbers, dot, underscore, or hyphen';
  end if;
  return new;
end;
$$;

revoke all on function private.normalize_profile_username() from public, anon, authenticated;

create trigger profiles_normalize_username
before insert or update of username on public.profiles
for each row execute function private.normalize_profile_username();

comment on column public.profiles.username is
  'Global platform username. One per auth identity; normalized lowercase and unique case-insensitively across all companies.';

commit;
