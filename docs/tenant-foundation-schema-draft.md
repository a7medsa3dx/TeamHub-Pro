# TEAMHUB PRO — Tenant Foundation Schema Draft (NOT A PRODUCTION MIGRATION)

Status: design draft for isolated development only.
Target: current Supabase project is inspected read-only; this file has NOT been applied.
Do not move this file into an executable migration or apply it until the current schema, FK dependencies, data mapping, and RLS tests are reviewed.

## Design decisions

- Keep `profiles` as the global authenticated identity anchor during the first migration stage to avoid breaking existing auth/profile foreign keys.
- Introduce `companies` and `company_memberships` as the tenant boundary.
- A user's role in a company belongs to the membership, not the global profile.
- Platform Super Admin is a separate platform-level grant and is never a company role.
- Employee codes are unique per company membership and have no fixed numeric pattern or upper ceiling.
- Global usernames remain globally unique and are not reused as employee codes.
- Existing C GROUP users are mapped into one C GROUP membership each after owner confirmation and verified data mapping.
- Do not add `company_id` to legacy business tables until each table's ownership mapping has been proven.

## Initial SQL shape (illustrative; not executable as-is)

```sql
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
  updated_at timestamptz not null default now()
);

create table public.company_memberships (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  employee_code text,
  role_key text not null,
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
  unique (company_id, id)
);

create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete restrict,
  status text not null default 'active'
    check (status in ('active','suspended')),
  granted_at timestamptz not null default now(),
  granted_by uuid references auth.users(id) on delete set null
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

create table public.role_permissions (
  company_id uuid not null,
  role_id uuid not null,
  permission_key text not null,
  granted boolean not null default false,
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
  foreign key (company_id, department_id)
    references public.departments(company_id, id) on delete restrict
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  name text not null,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  unique (company_id, id)
);
```

## Required corrections before executable migration

1. Confirm whether `profiles.id` always equals `auth.users.id` and inspect all profile key constraints.
2. Confirm username normalization/indexes and existing employee_code values before moving employee codes into memberships.
3. Add composite tenant-safe foreign keys from memberships to departments/teams/manager membership only after referenced tables exist; ensure manager membership belongs to the same company.
4. Add tenant RLS using vetted security-definer helper functions with fixed search_path and explicit active membership checks. Do not rely on the illustrative schema's default grants.
5. Ensure platform-admin policies expose only company lifecycle and subscription metadata; no access to operational company tables.
6. Design company subscription and signup/contact request tables separately from company operational records.
7. Decide whether a user may hold memberships in multiple companies; current proposal permits it.
8. Decide how employee profile visibility/search works without leaking private fields.
9. Backfill C GROUP using a reviewed explicit mapping, not assumptions based on row order or employee-code prefixes.
10. Use migration rehearsal, rollback/restore plan, and automated policy tests before production.

## Permission matrix (first draft)

| Capability | Platform Super Admin | Company General Manager | Team Leader | Employee |
|---|---|---|---|---|
| Activate/suspend companies | Yes | No | No | No |
| Manage subscription metadata | Yes | View own company plan | No | No |
| Read company operational records | No | According to company permissions | Assigned scope only | Own/authorized scope |
| Manage company profile/settings | No | Yes | Only if granted | No |
| Create/suspend memberships | No | Yes | Only if granted | No |
| Configure departments/projects/teams | No | Yes | Only if granted | No |
| Configure roles/permissions | No | Yes | No by default | No |
| Attendance and leave | No | Company-wide | Assigned team scope if granted | Own records |
| Sales/targets/reports | No | Company-wide | Assigned scope if granted | Own/assigned scope |
| Public social feed | Public content only | Same user privacy rules | Same user privacy rules | Same user privacy rules |
| Private evaluations | No | Authorized manager only | Only if explicitly assigned reviewer | Own evaluation |
| Cross-company contact requests | No special bypass | As a normal user | As a normal user | As a normal user |

This matrix is a starting point, not a final grant. Company owners can configure narrower permissions; no role should receive broader access than the matrix by default.

## Next engineering tasks

- Build a complete schema dependency graph (tables, views, routines, triggers, FKs, policies, storage, realtime).
- Produce a verified C GROUP mapping report.
- Add automated tests for tenant isolation, role escalation, disabled users, social post audiences, and Super Admin separation.
- Convert this proposal into a versioned migration only after review.
