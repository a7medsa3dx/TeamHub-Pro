-- PROPOSAL ONLY: audited membership lifecycle operations.
-- Apply after 001_tenant_core and 004_global_username_identity in disposable PostgreSQL.
-- No production migration or deployment.

begin;

create table private.company_membership_audit (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  membership_id uuid not null,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('invite','status_change','role_change')),
  old_status text,
  new_status text,
  old_role_id uuid,
  new_role_id uuid,
  reason text check (reason is null or length(btrim(reason)) <= 1000),
  created_at timestamptz not null default now(),
  foreign key (company_id, membership_id)
    references public.company_memberships(company_id, id) on delete restrict
);

alter table private.company_membership_audit enable row level security;
revoke all on table private.company_membership_audit from public, anon, authenticated;
grant select, insert on table private.company_membership_audit to service_role;

create index company_membership_audit_company_created_idx
  on private.company_membership_audit(company_id, created_at desc);

create or replace function public.invite_company_member(
  p_company_id uuid,
  p_user_id uuid,
  p_employee_code text,
  p_role_id uuid,
  p_department_id uuid default null,
  p_team_id uuid default null,
  p_manager_membership_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_actor uuid := (select auth.uid());
  v_employee_code text := nullif(upper(btrim(p_employee_code)), '');
  v_membership_id uuid;
begin
  if v_actor is null then
    raise exception using errcode = '28000', message = 'Authentication is required';
  end if;
  if not private.has_company_permission(p_company_id, 'members.manage') then
    raise exception using errcode = '42501', message = 'Company member-management permission is required';
  end if;
  if p_user_id is null or not exists (
    select 1 from public.profiles p where p.id = p_user_id
  ) then
    raise exception using errcode = '22023', message = 'Target global user was not found';
  end if;
  if v_employee_code is not null and v_employee_code !~ '^[A-Z0-9_-]{3,20}$' then
    raise exception using errcode = '22023', message = 'Employee code must be 3-20 letters, numbers, underscore, or hyphen';
  end if;
  if not exists (
    select 1 from public.company_roles r
    where r.company_id = p_company_id and r.id = p_role_id
  ) then
    raise exception using errcode = '22023', message = 'Role does not belong to this company';
  end if;
  if exists (
    select 1 from public.company_memberships m
    where m.company_id = p_company_id and m.user_id = p_user_id
  ) then
    raise exception using errcode = '23505', message = 'This user already has a membership in the company; use the membership lifecycle action instead';
  end if;

  insert into public.company_memberships(
    company_id, user_id, employee_code, role_id, status,
    department_id, team_id, manager_membership_id
  ) values (
    p_company_id, p_user_id, v_employee_code, p_role_id, 'invited',
    p_department_id, p_team_id, p_manager_membership_id
  )
  returning id into v_membership_id;

  insert into private.company_membership_audit(
    company_id, membership_id, actor_user_id, action,
    old_status, new_status, new_role_id, reason
  ) values (
    p_company_id, v_membership_id, v_actor, 'invite',
    null, 'invited', p_role_id, 'Membership invitation created'
  );

  return v_membership_id;
end;
$$;

revoke all on function public.invite_company_member(uuid, uuid, text, uuid, uuid, uuid, uuid)
  from public, anon;
grant execute on function public.invite_company_member(uuid, uuid, text, uuid, uuid, uuid, uuid)
  to authenticated;

create or replace function public.change_company_membership_status(
  p_company_id uuid,
  p_membership_id uuid,
  p_new_status text,
  p_reason text default null
)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_actor uuid := (select auth.uid());
  v_target_user_id uuid;
  v_target_role_id uuid;
  v_target_role_key text;
  v_old_status text;
begin
  if v_actor is null then
    raise exception using errcode = '28000', message = 'Authentication is required';
  end if;
  if not private.has_company_permission(p_company_id, 'members.manage') then
    raise exception using errcode = '42501', message = 'Company member-management permission is required';
  end if;
  if p_new_status is null or p_new_status not in ('invited','active','suspended','left') then
    raise exception using errcode = '22023', message = 'Unsupported membership status';
  end if;
  if p_reason is not null and length(btrim(p_reason)) > 1000 then
    raise exception using errcode = '22023', message = 'Reason is too long';
  end if;

  select m.user_id, m.role_id, r.role_key, m.status
    into v_target_user_id, v_target_role_id, v_target_role_key, v_old_status
  from public.company_memberships m
  join public.company_roles r
    on r.company_id = m.company_id and r.id = m.role_id
  where m.company_id = p_company_id and m.id = p_membership_id
  for update of m;

  if not found then
    raise exception using errcode = 'P0002', message = 'Company membership was not found';
  end if;
  if v_target_user_id = v_actor then
    raise exception using errcode = '42501', message = 'You cannot change your own company membership status';
  end if;
  if not (
    (v_old_status = 'invited' and p_new_status in ('active','suspended','left'))
    or (v_old_status = 'active' and p_new_status in ('suspended','left'))
    or (v_old_status = 'suspended' and p_new_status in ('active','left'))
    or (v_old_status = 'left' and p_new_status = 'invited')
  ) then
    raise exception using errcode = '22023', message = 'Membership status transition is not allowed';
  end if;

  if v_target_role_key = 'owner' and v_old_status = 'active' and p_new_status <> 'active'
     and (
       select count(*)
       from public.company_memberships m
       join public.company_roles r
         on r.company_id = m.company_id and r.id = m.role_id
       where m.company_id = p_company_id
         and m.status = 'active'
         and r.role_key = 'owner'
     ) <= 1 then
    raise exception using errcode = '42501', message = 'The last active company owner cannot be suspended or removed';
  end if;

  update public.company_memberships
  set status = p_new_status,
      joined_at = case when p_new_status = 'active' then coalesce(joined_at, now()) else joined_at end,
      updated_at = now()
  where company_id = p_company_id and id = p_membership_id;

  insert into private.company_membership_audit(
    company_id, membership_id, actor_user_id, action,
    old_status, new_status, old_role_id, new_role_id, reason
  ) values (
    p_company_id, p_membership_id, v_actor, 'status_change',
    v_old_status, p_new_status, v_target_role_id, v_target_role_id,
    nullif(btrim(p_reason), '')
  );

  return p_new_status;
end;
$$;

revoke all on function public.change_company_membership_status(uuid, uuid, text, text)
  from public, anon;
grant execute on function public.change_company_membership_status(uuid, uuid, text, text)
  to authenticated;

create or replace function public.change_company_member_role(
  p_company_id uuid,
  p_membership_id uuid,
  p_new_role_id uuid,
  p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_actor uuid := (select auth.uid());
  v_actor_role_id uuid;
  v_actor_role_key text;
  v_target_user_id uuid;
  v_old_role_id uuid;
  v_old_role_key text;
  v_target_status text;
  v_new_role_key text;
begin
  if v_actor is null then
    raise exception using errcode = '28000', message = 'Authentication is required';
  end if;
  if not private.has_company_permission(p_company_id, 'roles.manage') then
    raise exception using errcode = '42501', message = 'Company role-management permission is required';
  end if;
  if p_reason is not null and length(btrim(p_reason)) > 1000 then
    raise exception using errcode = '22023', message = 'Reason is too long';
  end if;

  select m.role_id, r.role_key
    into v_actor_role_id, v_actor_role_key
  from public.company_memberships m
  join public.company_roles r
    on r.company_id = m.company_id and r.id = m.role_id
  where m.company_id = p_company_id
    and m.user_id = v_actor
    and m.status = 'active';

  if not found then
    raise exception using errcode = '42501', message = 'Active company membership is required';
  end if;

  select m.user_id, m.role_id, old_role.role_key, m.status
    into v_target_user_id, v_old_role_id, v_old_role_key, v_target_status
  from public.company_memberships m
  join public.company_roles old_role
    on old_role.company_id = m.company_id and old_role.id = m.role_id
  where m.company_id = p_company_id and m.id = p_membership_id
  for update of m;

  if not found then
    raise exception using errcode = 'P0002', message = 'Company membership was not found';
  end if;
  if v_target_user_id = v_actor then
    raise exception using errcode = '42501', message = 'You cannot change your own company role';
  end if;

  select r.role_key into v_new_role_key
  from public.company_roles r
  where r.company_id = p_company_id and r.id = p_new_role_id;
  if not found then
    raise exception using errcode = '22023', message = 'New role does not belong to this company';
  end if;

  if v_new_role_key = 'owner' and v_actor_role_key <> 'owner' then
    raise exception using errcode = '42501', message = 'Only an active company owner can assign the owner role';
  end if;

  if exists (
    select 1
    from public.role_permissions desired
    where desired.company_id = p_company_id
      and desired.role_id = p_new_role_id
      and desired.granted = true
      and not exists (
        select 1
        from public.role_permissions actor_permission
        where actor_permission.company_id = p_company_id
          and actor_permission.role_id = v_actor_role_id
          and actor_permission.permission_key = desired.permission_key
          and actor_permission.granted = true
      )
  ) then
    raise exception using errcode = '42501', message = 'You cannot assign permissions you do not hold yourself';
  end if;

  if v_old_role_key = 'owner' and v_target_status = 'active' and v_new_role_key <> 'owner'
     and (
       select count(*)
       from public.company_memberships m
       join public.company_roles r
         on r.company_id = m.company_id and r.id = m.role_id
       where m.company_id = p_company_id
         and m.status = 'active'
         and r.role_key = 'owner'
     ) <= 1 then
    raise exception using errcode = '42501', message = 'The last active company owner cannot be demoted';
  end if;

  update public.company_memberships
  set role_id = p_new_role_id, updated_at = now()
  where company_id = p_company_id and id = p_membership_id;

  insert into private.company_membership_audit(
    company_id, membership_id, actor_user_id, action,
    old_status, new_status, old_role_id, new_role_id, reason
  ) values (
    p_company_id, p_membership_id, v_actor, 'role_change',
    null, null, v_old_role_id, p_new_role_id,
    nullif(btrim(p_reason), '')
  );

  return p_new_role_id;
end;
$$;

revoke all on function public.change_company_member_role(uuid, uuid, uuid, text)
  from public, anon;
grant execute on function public.change_company_member_role(uuid, uuid, uuid, text)
  to authenticated;

commit;
