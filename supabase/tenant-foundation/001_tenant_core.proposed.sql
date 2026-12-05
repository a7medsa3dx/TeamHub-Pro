-- PROPOSAL ONLY: tenant foundation for isolated staging.
-- NOT a Supabase migration. Do not execute against production.
-- This file intentionally does not alter legacy tables or backfill C GROUP data.

begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  legal_name text not null,
  display_name text not null,
  status text not null default 'pending'
    check (status in ('pending','active','suspended','rejected')),
  created_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  suspended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (slug = lower(slug) and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);

create table public.company_roles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  role_key text not null,
  display_name text not null,
  is_system_role boolean not null default false,
  created_at timestamptz not null default now(),
  unique (company_id, role_key),
  unique (company_id, id)
);

create table public.company_memberships (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  employee_code text,
  role_id uuid not null,
  status text not null default 'invited'
    check (status in ('invited','active','suspended','left')),
  department_id uuid,
  team_id uuid,
  manager_membership_id uuid,
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, user_id),
  unique (company_id, employee_code),
  unique (company_id, id),
  check (team_id is null or department_id is not null),
  foreign key (company_id, role_id)
    references public.company_roles(company_id, id) on delete restrict,
  foreign key (company_id, manager_membership_id)
    references public.company_memberships(company_id, id)
);

create table public.role_permissions (
  company_id uuid not null,
  role_id uuid not null,
  permission_key text not null,
  granted boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (company_id, role_id, permission_key),
  foreign key (company_id, role_id)
    references public.company_roles(company_id, id) on delete cascade
);

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  name text not null,
  created_at timestamptz not null default now(),
  unique (company_id, name),
  unique (company_id, id)
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  department_id uuid,
  name text not null,
  created_at timestamptz not null default now(),
  unique (company_id, name),
  unique (company_id, id),
  unique (company_id, department_id, id),
  foreign key (company_id, department_id)
    references public.departments(company_id, id) on delete restrict
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  name text not null,
  status text not null default 'active'
    check (status in ('active','paused','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id)
);

alter table public.company_memberships
  add constraint membership_department_same_company_fk
    foreign key (company_id, department_id)
    references public.departments(company_id, id) on delete restrict,
  add constraint membership_team_same_company_fk
    foreign key (company_id, department_id, team_id)
    references public.teams(company_id, department_id, id) on delete restrict;

create index company_memberships_user_status_idx
  on public.company_memberships(user_id, status);
create index company_memberships_company_status_idx
  on public.company_memberships(company_id, status);
create index company_memberships_team_idx
  on public.company_memberships(company_id, team_id)
  where team_id is not null;
create index role_permissions_lookup_idx
  on public.role_permissions(company_id, permission_key, granted);

-- This narrowly-scoped helper avoids recursive membership/role RLS evaluation.
-- It derives identity only from auth.uid(); never from user-editable metadata.
create or replace function private.has_company_permission(
  p_company_id uuid,
  p_permission_key text
) returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select exists (
    select 1
    from public.company_memberships m
    join public.company_roles r
      on r.company_id = m.company_id and r.id = m.role_id
    join public.role_permissions rp
      on rp.company_id = r.company_id and rp.role_id = r.id
    join public.companies c on c.id = m.company_id
    where m.company_id = p_company_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and c.status = 'active'
      and rp.permission_key = p_permission_key
      and rp.granted
  );
$$;

revoke all on function private.has_company_permission(uuid, text) from public, anon;
grant execute on function private.has_company_permission(uuid, text) to authenticated;

alter table public.companies enable row level security;
alter table public.company_roles enable row level security;
alter table public.company_memberships enable row level security;
alter table public.role_permissions enable row level security;
alter table public.departments enable row level security;
alter table public.teams enable row level security;
alter table public.projects enable row level security;

-- Read access is intentionally narrow; provisioning and role assignment are
-- performed by a separately-reviewed server-side RPC in a later stage.
create policy tenant_company_read on public.companies
for select to authenticated
using (
  exists (
    select 1 from public.company_memberships m
    where m.company_id = companies.id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  )
);

create policy tenant_membership_read on public.company_memberships
for select to authenticated
using (
  user_id = (select auth.uid())
  or private.has_company_permission(company_id, 'members.read')
);

create policy tenant_roles_read on public.company_roles
for select to authenticated
using (private.has_company_permission(company_id, 'roles.read'));

create policy tenant_permissions_read on public.role_permissions
for select to authenticated
using (private.has_company_permission(company_id, 'roles.read'));

create policy tenant_departments_read on public.departments
for select to authenticated
using (private.has_company_permission(company_id, 'departments.read'));

create policy tenant_teams_read on public.teams
for select to authenticated
using (private.has_company_permission(company_id, 'teams.read'));

create policy tenant_projects_read on public.projects
for select to authenticated
using (private.has_company_permission(company_id, 'projects.read'));

grant select on public.companies, public.company_roles,
  public.company_memberships, public.role_permissions,
  public.departments, public.teams, public.projects
to authenticated;

-- No anon grants. No client-side INSERT/UPDATE/DELETE grants.
-- A later reviewed RPC will provision company + initial owner role + membership
-- atomically, and will define explicit write policies/permission checks.

commit;
