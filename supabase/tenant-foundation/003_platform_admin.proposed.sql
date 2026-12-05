-- PROPOSAL ONLY: isolated platform-admin controls.
-- Apply only after 001_tenant_core and 002_company_onboarding proposals in a disposable database.
-- The platform-admin role is separate from company membership and receives no operational-data access.

begin;

create table private.platform_admins (
  user_id uuid primary key references auth.users(id) on delete restrict,
  status text not null default 'active'
    check (status in ('active','revoked')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table private.platform_admin_audit (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  company_id uuid not null references public.companies(id) on delete restrict,
  action text not null
    check (action in ('approve','reject','suspend','reactivate')),
  reason text,
  created_at timestamptz not null default now()
);

alter table private.platform_admins enable row level security;
alter table private.platform_admin_audit enable row level security;

revoke all on table private.platform_admins, private.platform_admin_audit
  from public, anon, authenticated;
grant usage on schema private to service_role;
grant select, insert, update, delete
  on table private.platform_admins, private.platform_admin_audit
  to service_role;

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1
    from private.platform_admins pa
    where pa.user_id = (select auth.uid())
      and pa.status = 'active'
  );
$$;

revoke all on function private.is_platform_admin() from public, anon;
grant execute on function private.is_platform_admin() to authenticated;

create or replace function public.list_company_onboarding_requests(
  p_status text default 'pending'
)
returns table (
  company_id uuid,
  slug text,
  legal_name text,
  display_name text,
  contact_name text,
  contact_email text,
  contact_phone text,
  company_status text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if (select auth.uid()) is null or not private.is_platform_admin() then
    raise exception using errcode = '42501', message = 'Platform administrator access is required';
  end if;

  if p_status is null or p_status not in ('pending','active','suspended','rejected') then
    raise exception using errcode = '22023', message = 'Unsupported company status';
  end if;

  return query
    select c.id, c.slug, c.legal_name, c.display_name,
           c.contact_name, c.contact_email, c.contact_phone,
           c.status, c.created_at
    from public.companies c
    where c.status = p_status
    order by c.created_at asc;
end;
$$;

revoke all on function public.list_company_onboarding_requests(text) from public, anon;
grant execute on function public.list_company_onboarding_requests(text) to authenticated;

create or replace function public.review_company_onboarding(
  p_company_id uuid,
  p_decision text,
  p_reason text default null
)
returns table (
  company_id uuid,
  company_status text
)
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_actor uuid;
  v_current_status text;
  v_next_status text;
begin
  v_actor := (select auth.uid());
  if v_actor is null or not private.is_platform_admin() then
    raise exception using errcode = '42501', message = 'Platform administrator access is required';
  end if;

  if p_reason is not null and length(btrim(p_reason)) > 1000 then
    raise exception using errcode = '22023', message = 'Review reason is too long';
  end if;

  select c.status into v_current_status
  from public.companies c
  where c.id = p_company_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'Company request was not found';
  end if;

  if p_decision = 'approve' and v_current_status = 'pending' then
    v_next_status := 'active';
  elsif p_decision = 'reject' and v_current_status = 'pending' then
    v_next_status := 'rejected';
  elsif p_decision = 'suspend' and v_current_status = 'active' then
    v_next_status := 'suspended';
  elsif p_decision = 'reactivate' and v_current_status = 'suspended' then
    v_next_status := 'active';
  else
    raise exception using errcode = '22023', message = 'Decision is not valid for the current company status';
  end if;

  update public.companies c
  set status = v_next_status,
      approved_at = case
        when p_decision = 'approve' then now()
        else c.approved_at
      end,
      suspended_at = case
        when p_decision = 'suspend' then now()
        when p_decision = 'reactivate' then null
        else c.suspended_at
      end,
      updated_at = now()
  where c.id = p_company_id;

  insert into private.platform_admin_audit(actor_user_id, company_id, action, reason)
  values (v_actor, p_company_id, p_decision, nullif(btrim(p_reason), ''));

  return query select p_company_id, v_next_status;
end;
$$;

revoke all on function public.review_company_onboarding(uuid, text, text) from public, anon;
grant execute on function public.review_company_onboarding(uuid, text, text) to authenticated;

commit;
