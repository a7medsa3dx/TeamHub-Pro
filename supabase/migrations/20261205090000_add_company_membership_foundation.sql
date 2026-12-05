-- PROPOSAL ONLY: do not apply to the live Supabase project without explicit approval.
-- Stage 1 tenant identity foundation. This is additive: it does not alter or delete
-- profiles.username remains globally unique; this migration does not change identity constraints.
-- any existing operational table, profile, Auth user, or production record.

begin;

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  display_name text not null,
  description text,
  logo_url text,
  cover_url text,
  visibility text not null default 'private'
    check (visibility in ('private', 'public')),
  status text not null default 'active'
    check (status in ('active', 'suspended', 'closed')),
  verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.company_memberships (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  profile_id uuid not null references public.profiles(id) on delete restrict,
  employee_code text not null,
  role text not null default 'employee'
    check (role in ('owner', 'admin', 'manager', 'employee')),
  status text not null default 'active'
    check (status in ('invited', 'active', 'suspended', 'ended')),
  job_title text,
  joined_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_memberships_company_profile_key unique (company_id, profile_id),
  constraint company_memberships_employee_code_nonblank check (length(btrim(employee_code)) > 0)
);

create unique index if not exists company_memberships_company_employee_code_uidx
  on public.company_memberships (company_id, lower(btrim(employee_code)));

create index if not exists company_memberships_profile_status_idx
  on public.company_memberships (profile_id, status);

-- Separate tenant-aware settings table. The legacy company_settings singleton
-- remains untouched so the current production app continues to work.
create table if not exists public.company_settings_v2 (
  company_id uuid primary key references public.companies(id) on delete restrict,
  address text,
  latitude double precision,
  longitude double precision,
  allowed_radius_m integer not null default 70 check (allowed_radius_m > 0),
  grace_minutes integer not null default 15 check (grace_minutes >= 0),
  break_minutes integer not null default 60 check (break_minutes >= 0),
  timezone text not null default 'Africa/Cairo',
  work_start time,
  work_end time,
  manager_logo_url text,
  employee_logo_url text,
  updated_at timestamptz not null default now()
);

create or replace function public.is_company_member(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
set row_security = off
as $$
  select exists (
    select 1
    from public.company_memberships m
    join public.profiles p on p.id = m.profile_id
    join public.companies c on c.id = m.company_id
    where c.status = 'active'
      and m.company_id = p_company_id
      and m.profile_id = (select auth.uid())
      and m.status = 'active'
      and p.active is true
  );
$$;

create or replace function public.has_company_role(p_company_id uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
set row_security = off
as $$
  select exists (
    select 1
    from public.company_memberships m
    join public.profiles p on p.id = m.profile_id
    join public.companies c on c.id = m.company_id
    where m.company_id = p_company_id
      and m.profile_id = (select auth.uid())
      and m.status = 'active'
      and c.status = 'active'
      and p.active is true
      and m.role = any (p_roles)
  );
$$;

revoke all on function public.is_company_member(uuid) from public;
revoke all on function public.has_company_role(uuid, text[]) from public;
grant execute on function public.is_company_member(uuid) to anon, authenticated;
grant execute on function public.has_company_role(uuid, text[]) to authenticated;

-- First tenant is seeded from the existing singleton company configuration.
-- Slug is stable; the display name is read from the current live row.
insert into public.companies (slug, display_name, logo_url, visibility, status)
select
  'wanees',
  coalesce(nullif(btrim(cs.company_name), ''), 'WANEES'),
  cs.manager_logo_url,
  'private',
  'active'
from public.company_settings cs
where cs.id = true
on conflict (slug) do nothing;

do $$
begin
  if not exists (select 1 from public.companies where slug = 'wanees') then
    raise exception 'Initial tenant seed failed: legacy company_settings row was not found';
  end if;
end;
$$;

-- Preserve existing Auth UUIDs, usernames and employee codes.
insert into public.company_memberships
  (company_id, profile_id, employee_code, role, status, job_title)
select
  c.id,
  p.id,
  p.employee_code,
  case
    when p.role in ('owner', 'admin', 'manager', 'employee') then p.role
    else 'employee'
  end,
  case when p.active then 'active' else 'suspended' end,
  p.job_title
from public.companies c
cross join public.profiles p
where c.slug = 'wanees'
on conflict (company_id, profile_id) do nothing;

-- Copy the current single-company settings without changing the legacy row.
insert into public.company_settings_v2 (
  company_id, address, latitude, longitude, allowed_radius_m,
  grace_minutes, break_minutes, timezone, work_start, work_end,
  manager_logo_url, employee_logo_url
)
select
  c.id, cs.address, cs.latitude, cs.longitude, cs.allowed_radius_m,
  cs.grace_minutes, cs.break_minutes, cs.timezone, cs.work_start, cs.work_end,
  cs.manager_logo_url, cs.employee_logo_url
from public.companies c
cross join public.company_settings cs
where c.slug = 'wanees' and cs.id = true
on conflict (company_id) do nothing;

alter table public.companies enable row level security;
alter table public.company_memberships enable row level security;
alter table public.company_settings_v2 enable row level security;

drop policy if exists companies_read_public_or_member on public.companies;
create policy companies_read_public_or_member
  on public.companies
  for select
  to anon, authenticated
  using (
    (visibility = 'public' and status = 'active')
    or (select public.is_company_member(id))
  );

drop policy if exists companies_update_owner_admin on public.companies;
create policy companies_update_owner_admin
  on public.companies
  for update
  to authenticated
  using ((select public.has_company_role(id, array['owner', 'admin']::text[])))
  with check ((select public.has_company_role(id, array['owner', 'admin']::text[])));

drop policy if exists company_memberships_read_self_or_company_admin on public.company_memberships;
create policy company_memberships_read_self_or_company_admin
  on public.company_memberships
  for select
  to authenticated
  using (
    profile_id = (select auth.uid())
    or (select public.has_company_role(company_id, array['owner', 'admin']::text[]))
  );

drop policy if exists company_settings_v2_read_member on public.company_settings_v2;
create policy company_settings_v2_read_member
  on public.company_settings_v2
  for select
  to authenticated
  using ((select public.is_company_member(company_id)));

drop policy if exists company_settings_v2_update_owner_admin on public.company_settings_v2;
create policy company_settings_v2_update_owner_admin
  on public.company_settings_v2
  for update
  to authenticated
  using ((select public.has_company_role(company_id, array['owner', 'admin']::text[])))
  with check ((select public.has_company_role(company_id, array['owner', 'admin']::text[])));

grant select on public.companies to anon, authenticated;
grant update (display_name, description, logo_url, cover_url, visibility, updated_at) on public.companies to authenticated;
grant select on public.company_memberships to authenticated;
grant select on public.company_settings_v2 to authenticated;
grant update (address, latitude, longitude, allowed_radius_m, grace_minutes, break_minutes, timezone, work_start, work_end, manager_logo_url, employee_logo_url, updated_at) on public.company_settings_v2 to authenticated;

commit;

-- IMPORTANT: This first migration only creates identity/membership foundations.
-- It does NOT yet tenant-scope the existing 58 operational tables. Do not onboard
-- a second company or expose cross-company search until the subsequent data
-- ownership, RLS, function, trigger, view, Edge Function, Realtime and Storage
-- migrations and two-company isolation tests are complete.
