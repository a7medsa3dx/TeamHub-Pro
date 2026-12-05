-- PROPOSAL ONLY: manager-delegated attendance controls and role-aware UI configuration.
-- Apply after 006 + 007 in disposable PostgreSQL only. Never apply to live Supabase without approval.

begin;

-- Attendance enforcement can be enabled/disabled per membership, including a team leader.
-- New memberships are enforced by default; a manager may explicitly exempt a target leader.
create table public.membership_attendance_controls (
  company_id uuid not null,
  membership_id uuid not null,
  attendance_required boolean not null default true,
  updated_by uuid not null references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now(),
  primary key (company_id, membership_id),
  foreign key (company_id, membership_id)
    references public.company_memberships(company_id, id) on delete cascade
);

alter table public.membership_attendance_controls enable row level security;
create policy attendance_controls_read on public.membership_attendance_controls
for select to authenticated
using (
  exists (
    select 1 from public.company_memberships m
    where m.company_id = membership_attendance_controls.company_id
      and m.id = membership_attendance_controls.membership_id
      and m.user_id = (select auth.uid()) and m.status = 'active'
  )
  or private.has_company_permission(company_id, 'attendance.read')
);
grant select on public.membership_attendance_controls to authenticated;

-- A team leader may change company geofence only if the company owner/manager
-- explicitly grants attendance.policy.manage to that leader's role.
create or replace function public.update_company_attendance_policy(
  p_company_id uuid,
  p_latitude numeric,
  p_longitude numeric,
  p_radius_m integer,
  p_max_accuracy_m integer default 100,
  p_timezone_name text default null
) returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null then
    raise exception using errcode = '28000', message = 'Authentication is required';
  end if;
  if not private.has_company_permission(p_company_id, 'attendance.policy.manage') then
    raise exception using errcode = '42501', message = 'Attendance policy management permission is required';
  end if;
  if p_latitude is null or p_latitude not between -90 and 90
     or p_longitude is null or p_longitude not between -180 and 180
     or p_radius_m not between 10 and 5000
     or p_max_accuracy_m not between 1 and 1000 then
    raise exception using errcode = '22023', message = 'Invalid office location or GPS limits';
  end if;
  if p_timezone_name is not null and not exists (
    select 1 from pg_catalog.pg_timezone_names z where z.name = p_timezone_name
  ) then
    raise exception using errcode = '22023', message = 'Unknown IANA timezone';
  end if;

  update public.company_attendance_policies
  set office_latitude = p_latitude,
      office_longitude = p_longitude,
      office_radius_m = p_radius_m,
      max_gps_accuracy_m = p_max_accuracy_m,
      timezone_name = coalesce(p_timezone_name, timezone_name),
      updated_at = now()
  where company_id = p_company_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Company attendance policy is not configured';
  end if;
end;
$$;

revoke all on function public.update_company_attendance_policy(uuid,numeric,numeric,integer,integer,text)
  from public, anon;
grant execute on function public.update_company_attendance_policy(uuid,numeric,numeric,integer,integer,text)
  to authenticated;

-- Only a manager/owner with attendance.manage may exempt a subordinate.
-- A team leader cannot disable their own attendance or another leader's attendance.
create or replace function public.set_member_attendance_requirement(
  p_company_id uuid,
  p_target_membership_id uuid,
  p_required boolean,
  p_reason text default null
) returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_actor uuid := (select auth.uid());
  v_actor_membership uuid;
  v_actor_role text;
  v_target_user uuid;
  v_target_role text;
  v_target_manager uuid;
begin
  if v_actor is null then
    raise exception using errcode = '28000', message = 'Authentication is required';
  end if;
  select m.id, r.role_key into v_actor_membership, v_actor_role
  from public.company_memberships m
  join public.company_roles r on r.company_id = m.company_id and r.id = m.role_id
  where m.company_id = p_company_id and m.user_id = v_actor and m.status = 'active';

  if not found or v_actor_role not in ('owner','manager') or
     not private.has_company_permission(p_company_id, 'attendance.manage') then
    raise exception using errcode = '42501', message = 'Only an authorized company manager can change attendance requirements';
  end if;

  select m.user_id, r.role_key, m.manager_membership_id
  into v_target_user, v_target_role, v_target_manager
  from public.company_memberships m
  join public.company_roles r on r.company_id = m.company_id and r.id = m.role_id
  where m.company_id = p_company_id and m.id = p_target_membership_id
    and m.status = 'active'
  for update of m;
  if not found then
    raise exception using errcode = 'P0002', message = 'Target active membership was not found';
  end if;
  if v_target_user = v_actor then
    raise exception using errcode = '42501', message = 'Managers cannot exempt themselves through this setting';
  end if;
  if v_target_role = 'owner' then
    raise exception using errcode = '42501', message = 'The company owner attendance policy is controlled separately';
  end if;
  if v_actor_role = 'manager' and v_target_role in ('owner','manager') then
    raise exception using errcode = '42501', message = 'A manager can only change attendance requirements for team leaders and employees below them';
  end if;
  if p_reason is not null and length(btrim(p_reason)) > 500 then
    raise exception using errcode = '22023', message = 'Reason is too long';
  end if;

  insert into public.membership_attendance_controls(
    company_id, membership_id, attendance_required, updated_by, updated_at
  ) values (
    p_company_id, p_target_membership_id, p_required, v_actor, now()
  )
  on conflict (company_id, membership_id) do update
    set attendance_required = excluded.attendance_required,
        updated_by = excluded.updated_by,
        updated_at = now();
end;
$$;

revoke all on function public.set_member_attendance_requirement(uuid,uuid,boolean,text)
  from public, anon;
grant execute on function public.set_member_attendance_requirement(uuid,uuid,boolean,text)
  to authenticated;

-- Configurable UI components: visibility and safe style tokens are per company,
-- with optional role and membership overrides. Never store arbitrary HTML/CSS/JS.
create table public.company_ui_component_settings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  component_key text not null check (component_key ~ '^[a-z][a-z0-9_.-]{1,79}$'),
  role_id uuid,
  membership_id uuid,
  team_id uuid,
  is_enabled boolean not null default true,
  placement text not null default 'dashboard'
    check (placement in ('sidebar','topbar','dashboard','manager_home','employee_home','section')),
  display_order smallint not null default 0 check (display_order between -1000 and 1000),
  layout_variant text not null default 'default'
    check (layout_variant in ('default','compact','comfortable','wide','card','list','table','minimal')),
  style_tokens jsonb not null default '{}'::jsonb
    check (jsonb_typeof(style_tokens) = 'object'
      and style_tokens - array['density','surface','border','radius','columns','accent','text_size'] = '{}'::jsonb),
  updated_by uuid not null references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now(),
  foreign key (company_id, role_id)
    references public.company_roles(company_id, id) on delete cascade,
  foreign key (company_id, membership_id)
    references public.company_memberships(company_id, id) on delete cascade,
  foreign key (company_id, team_id)
    references public.teams(company_id, id) on delete cascade,
  check (num_nonnulls(role_id, membership_id, team_id) <= 1)
);

create unique index company_ui_component_role_uidx
  on public.company_ui_component_settings(company_id, component_key, role_id)
  where role_id is not null;
create unique index company_ui_component_member_uidx
  on public.company_ui_component_settings(company_id, component_key, membership_id)
  where membership_id is not null;
create unique index company_ui_component_team_uidx
  on public.company_ui_component_settings(company_id, component_key, team_id)
  where team_id is not null;
create unique index company_ui_component_default_uidx
  on public.company_ui_component_settings(company_id, component_key)
  where role_id is null and membership_id is null and team_id is null;

alter table public.company_ui_component_settings enable row level security;
create policy company_ui_settings_read on public.company_ui_component_settings
for select to authenticated
using (
  private.has_company_permission(company_id, 'company.ui.configure')
  or exists (
    select 1 from public.company_memberships m
    where m.company_id = company_ui_component_settings.company_id
      and m.user_id = (select auth.uid()) and m.status = 'active'
      and (
        company_ui_component_settings.role_id is null
        or company_ui_component_settings.role_id = m.role_id
      )
      and (
        company_ui_component_settings.membership_id is null
        or company_ui_component_settings.membership_id = m.id
      )
      and (
        company_ui_component_settings.team_id is null
        or company_ui_component_settings.team_id = m.team_id
      )
  )
);
grant select on public.company_ui_component_settings to authenticated;

create or replace function public.set_company_ui_component_setting(
  p_company_id uuid,
  p_component_key text,
  p_is_enabled boolean,
  p_layout_variant text default 'default',
  p_style_tokens jsonb default '{}'::jsonb,
  p_target_role_id uuid default null,
  p_target_membership_id uuid default null,
  p_target_team_id uuid default null,
  p_display_order integer default 0,
  p_placement text default 'dashboard'
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_actor uuid := (select auth.uid());
  v_actor_role text;
  v_actor_team_id uuid;
  v_id uuid;
begin
  if v_actor is null then
    raise exception using errcode = '28000', message = 'Authentication is required';
  end if;
  select r.role_key, m.team_id into v_actor_role, v_actor_team_id
  from public.company_memberships m
  join public.company_roles r on r.company_id = m.company_id and r.id = m.role_id
  where m.company_id = p_company_id and m.user_id = v_actor and m.status = 'active';
  if not found then
    raise exception using errcode = '42501', message = 'Active company membership is required';
  end if;
  if v_actor_role in ('owner','manager') then
    if not private.has_company_permission(p_company_id, 'company.ui.configure') then
      raise exception using errcode = '42501', message = 'Company UI configuration permission is required';
    end if;
  else
    if not private.has_company_permission(p_company_id, 'company.ui.configure_team')
       or p_target_team_id is null or p_target_team_id <> v_actor_team_id
       or p_target_role_id is not null or p_target_membership_id is not null then
      raise exception using errcode = '42501', message = 'Team UI configuration is limited to the leader own team';
    end if;
  end if;
  if p_component_key is null or p_component_key !~ '^[a-z][a-z0-9_.-]{1,79}$'
     or p_layout_variant not in ('default','compact','comfortable','wide','card','list','table','minimal')
     or p_placement not in ('sidebar','topbar','dashboard','manager_home','employee_home','section')
     or p_display_order not between -1000 and 1000
     or jsonb_typeof(coalesce(p_style_tokens, '{}'::jsonb)) <> 'object'
     or coalesce(p_style_tokens, '{}'::jsonb) - array['density','surface','border','radius','columns','accent','text_size'] <> '{}'::jsonb
     or exists (
       select 1 from jsonb_each_text(coalesce(p_style_tokens, '{}'::jsonb)) token
       where not (
         (token.key = 'density' and token.value in ('compact','comfortable'))
         or (token.key = 'surface' and token.value in ('plain','card','raised'))
         or (token.key = 'border' and token.value in ('none','subtle','strong'))
         or (token.key = 'radius' and token.value in ('none','small','medium','large'))
         or (token.key = 'columns' and token.value in ('1','2','3','4'))
         or (token.key = 'accent' and token.value in ('default','turquoise','blue','green','amber'))
         or (token.key = 'text_size' and token.value in ('small','normal','large'))
       )
     )
     or (num_nonnulls(p_target_role_id, p_target_membership_id, p_target_team_id) > 1) then
    raise exception using errcode = '22023', message = 'Invalid UI component configuration';
  end if;
  if p_target_role_id is not null and not exists (
    select 1 from public.company_roles r where r.company_id = p_company_id and r.id = p_target_role_id
  ) then
    raise exception using errcode = '22023', message = 'Target role belongs to another company';
  end if;
  if p_target_team_id is not null and not exists (
    select 1 from public.teams t where t.company_id = p_company_id and t.id = p_target_team_id
  ) then
    raise exception using errcode = '22023', message = 'Target team belongs to another company';
  end if;
  if p_target_membership_id is not null and not exists (
    select 1 from public.company_memberships m where m.company_id = p_company_id
      and m.id = p_target_membership_id and m.status = 'active'
  ) then
    raise exception using errcode = '22023', message = 'Target membership belongs to another company or is inactive';
  end if;

  insert into public.company_ui_component_settings(
    company_id, component_key, role_id, membership_id, team_id, is_enabled,
    placement, display_order, layout_variant, style_tokens, updated_by
  ) values (
    p_company_id, p_component_key, p_target_role_id, p_target_membership_id, p_target_team_id,
    p_is_enabled, p_placement, p_display_order, p_layout_variant, coalesce(p_style_tokens, '{}'::jsonb), v_actor
  )
  on conflict do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id from public.company_ui_component_settings
    where company_id = p_company_id and component_key = p_component_key
      and role_id is not distinct from p_target_role_id
      and membership_id is not distinct from p_target_membership_id
      and team_id is not distinct from p_target_team_id
    limit 1;
    update public.company_ui_component_settings
    set is_enabled = p_is_enabled, placement = p_placement, display_order = p_display_order,
        layout_variant = p_layout_variant, style_tokens = coalesce(p_style_tokens, '{}'::jsonb),
        updated_by = v_actor, updated_at = now()
    where id = v_id;
  end if;
  return v_id;
end;
$$;

revoke all on function public.set_company_ui_component_setting(uuid,text,boolean,text,jsonb,uuid,uuid,uuid,integer,text)
  from public, anon;
grant execute on function public.set_company_ui_component_setting(uuid,text,boolean,text,jsonb,uuid,uuid,uuid,integer,text)
  to authenticated;


-- Delegation is explicit and bounded by the actor's own effective permissions.
create table private.company_permission_audit (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  role_id uuid not null,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  permission_key text not null,
  granted boolean not null,
  created_at timestamptz not null default now(),
  foreign key (company_id, role_id)
    references public.company_roles(company_id, id) on delete restrict
);
alter table private.company_permission_audit enable row level security;
revoke all on table private.company_permission_audit from public, anon, authenticated;
grant select, insert on table private.company_permission_audit to service_role;

create or replace function public.set_company_role_permission(
  p_company_id uuid,
  p_role_id uuid,
  p_permission_key text,
  p_granted boolean
) returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_actor uuid := (select auth.uid());
  v_actor_role text;
  v_target_role text;
begin
  if v_actor is null then
    raise exception using errcode = '28000', message = 'Authentication is required';
  end if;
  select r.role_key into v_actor_role
  from public.company_memberships m
  join public.company_roles r on r.company_id = m.company_id and r.id = m.role_id
  where m.company_id = p_company_id and m.user_id = v_actor and m.status = 'active';
  if not found or v_actor_role not in ('owner','manager')
     or not private.has_company_permission(p_company_id, 'company.permissions.assign') then
    raise exception using errcode = '42501', message = 'Company permission delegation is restricted to authorized managers';
  end if;

  select r.role_key into v_target_role
  from public.company_roles r
  where r.company_id = p_company_id and r.id = p_role_id;
  if not found then
    raise exception using errcode = '22023', message = 'Target role belongs to another company';
  end if;
  if v_target_role = 'owner' or (v_actor_role = 'manager' and v_target_role = 'manager') then
    raise exception using errcode = '42501', message = 'This role cannot be modified by the current manager';
  end if;
  if p_permission_key is null or p_permission_key !~ '^[a-z][a-z0-9_.-]{1,99}$'
     or p_permission_key like 'platform.%' then
    raise exception using errcode = '22023', message = 'Invalid or platform-scoped permission key';
  end if;
  if p_granted and not private.has_company_permission(p_company_id, p_permission_key) then
    raise exception using errcode = '42501', message = 'You cannot delegate a permission you do not hold';
  end if;
  if not exists (
    select 1 from public.role_permissions rp
    where rp.company_id = p_company_id and rp.role_id = p_role_id
      and rp.permission_key = p_permission_key
  ) then
    insert into public.role_permissions(company_id, role_id, permission_key, granted)
    values (p_company_id, p_role_id, p_permission_key, p_granted);
  else
    update public.role_permissions
    set granted = p_granted
    where company_id = p_company_id and role_id = p_role_id
      and permission_key = p_permission_key;
  end if;

  insert into private.company_permission_audit(
    company_id, role_id, actor_user_id, permission_key, granted
  ) values (p_company_id, p_role_id, v_actor, p_permission_key, p_granted);
end;
$$;

revoke all on function public.set_company_role_permission(uuid,uuid,text,boolean)
  from public, anon;
grant execute on function public.set_company_role_permission(uuid,uuid,text,boolean)
  to authenticated;


commit;

     or p_permission_key like 'platform.%' then
    raise exception using errcode = '22023', message = 'Invalid or platform-scoped permission key';
  end if;
  if p_granted and not private.has_company_permission(p_company_id, p_permission_key) then
    raise exception using errcode = '42501', message = 'You cannot delegate a permission you do not hold';
  end if;
  if not exists (
    select 1 from public.role_permissions rp
    where rp.company_id = p_company_id and rp.role_id = p_role_id
      and rp.permission_key = p_permission_key
  ) then
    insert into public.role_permissions(company_id, role_id, permission_key, granted)
    values (p_company_id, p_role_id, p_permission_key, p_granted);
  else
    update public.role_permissions
    set granted = p_granted
    where company_id = p_company_id and role_id = p_role_id
      and permission_key = p_permission_key;
  end if;

  insert into private.company_permission_audit(
    company_id, role_id, actor_user_id, permission_key, granted
  ) values (p_company_id, p_role_id, v_actor, p_permission_key, p_granted);
end;
$;

revoke all on function public.set_company_role_permission(uuid,uuid,text,boolean)
  from public, anon;
grant execute on function public.set_company_role_permission(uuid,uuid,text,boolean)
  to authenticated;


commit;
