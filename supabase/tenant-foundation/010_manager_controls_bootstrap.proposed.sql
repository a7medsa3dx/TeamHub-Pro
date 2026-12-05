-- PROPOSAL ONLY: authenticated, server-derived company controls bootstrap.
-- Apply after 001-008 in a disposable database. Never run against production without approval.

begin;

create or replace function public.get_my_company_controls_context(
  p_company_id uuid default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  v_actor uuid := (select auth.uid());
  v_company_id uuid;
  v_membership_id uuid;
  v_role_id uuid;
  v_role_key text;
  v_team_id uuid;
  v_company_status text;
  v_membership_count integer;
  v_permissions jsonb;
  v_members jsonb;
  v_teams jsonb;
  v_roles jsonb;
  v_can_manage_members boolean;
  v_can_configure_company_ui boolean;
  v_can_configure_team_ui boolean;
begin
  if v_actor is null then
    raise exception using errcode = '28000', message = 'Authentication is required';
  end if;

  if p_company_id is null then
    select count(*) into v_membership_count
    from public.company_memberships m
    join public.companies c on c.id = m.company_id and c.status = 'active'
    where m.user_id = v_actor and m.status = 'active';
    if v_membership_count = 0 then
      raise exception using errcode = '42501', message = 'No active company membership was found';
    elsif v_membership_count > 1 then
      raise exception using errcode = '22023', message = 'Choose a company workspace before loading its controls';
    end if;
    select m.company_id into v_company_id
    from public.company_memberships m
    join public.companies c on c.id = m.company_id and c.status = 'active'
    where m.user_id = v_actor and m.status = 'active'
    limit 1;
  else
    v_company_id := p_company_id;
  end if;

  select m.id, m.role_id, r.role_key, m.team_id, c.status
    into v_membership_id, v_role_id, v_role_key, v_team_id, v_company_status
  from public.company_memberships m
  join public.company_roles r on r.company_id = m.company_id and r.id = m.role_id
  join public.companies c on c.id = m.company_id
  where m.company_id = v_company_id
    and m.user_id = v_actor
    and m.status = 'active';

  if not found or v_company_status <> 'active' then
    raise exception using errcode = '42501', message = 'An active membership in an active company is required';
  end if;

  select coalesce(jsonb_agg(rp.permission_key order by rp.permission_key), '[]'::jsonb)
    into v_permissions
  from public.role_permissions rp
  where rp.company_id = v_company_id
    and rp.role_id = v_role_id
    and rp.granted;

  v_can_manage_members := v_role_key in ('owner','manager')
    and private.has_company_permission(v_company_id, 'attendance.manage');
  v_can_configure_company_ui := private.has_company_permission(v_company_id, 'company.ui.configure');
  v_can_configure_team_ui := private.has_company_permission(v_company_id, 'company.ui.configure_team');

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id,
    'full_name', coalesce(p.username, 'Team member'),
    'username', p.username,
    'role', r.role_key,
    'status', m.status,
    'team_id', m.team_id,
    'attendance_required', coalesce(ac.attendance_required, true)
  ) order by p.username), '[]'::jsonb)
    into v_members
  from public.company_memberships m
  join public.company_roles r on r.company_id = m.company_id and r.id = m.role_id
  join public.profiles p on p.id = m.user_id
  left join public.membership_attendance_controls ac
    on ac.company_id = m.company_id and ac.membership_id = m.id
  where m.company_id = v_company_id
    and m.status = 'active'
    and (
      ((v_can_manage_members or v_can_configure_company_ui) and r.role_key <> 'owner'
        and not (v_role_key = 'manager' and r.role_key = 'manager'))
      or (v_can_configure_team_ui and m.team_id = v_team_id)
    );

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'name', t.name, 'is_mine', t.id = v_team_id
  ) order by t.name), '[]'::jsonb)
    into v_teams
  from public.teams t
  where t.company_id = v_company_id
    and (v_can_configure_company_ui or (v_can_configure_team_ui and t.id = v_team_id));

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'name', r.display_name, 'role_key', r.role_key
  ) order by r.display_name), '[]'::jsonb)
    into v_roles
  from public.company_roles r
  where r.company_id = v_company_id
    and v_can_configure_company_ui;

  return jsonb_build_object(
    'ready', true,
    'companyId', v_company_id,
    'membershipId', v_membership_id,
    'roleId', v_role_id,
    'teamId', v_team_id,
    'actorRole', v_role_key,
    'permissions', v_permissions,
    'members', v_members,
    'teams', v_teams,
    'roles', v_roles,
    'components', '[]'::jsonb
  );
end;
$$;

revoke all on function public.get_my_company_controls_context(uuid) from public, anon;
grant execute on function public.get_my_company_controls_context(uuid) to authenticated;

commit;
