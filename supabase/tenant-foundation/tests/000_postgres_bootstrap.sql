-- Test-only Supabase compatibility stubs for a disposable PostgreSQL CI database.
-- Never run this file against a real Supabase project.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end
$$;

create schema if not exists auth;
create table auth.users (
  id uuid primary key
);
-- Mirrors the live identity anchor and current username column/check.
-- Username remains nullable only until the dedicated proposal is applied later in CI.
create table public.profiles (
  id uuid primary key references auth.users(id),
  username text check (username ~ '^[A-Za-z0-9._-]{3,30}$')
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
