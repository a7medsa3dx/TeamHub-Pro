-- Attendance policy and schedule tests. Disposable PostgreSQL only.
begin;

insert into auth.users(id) values
  ('b1000000-0000-0000-0000-000000000001'),
  ('b2000000-0000-0000-0000-000000000002'),
  ('b3000000-0000-0000-0000-000000000003'),
  ('b4000000-0000-0000-0000-000000000004'),
  ('b5000000-0000-0000-0000-000000000005'),
  ('b6000000-0000-0000-0000-000000000006'),
  ('b7000000-0000-0000-0000-000000000007'),
  ('b8000000-0000-0000-0000-000000000008'),
  ('b9000000-0000-0000-0000-000000000009');

insert into public.profiles(id, username) values
  ('b1000000-0000-0000-0000-000000000001', 'attendance.manager.a'),
  ('b2000000-0000-0000-0000-000000000002', 'attendance.staff.a1'),
  ('b3000000-0000-0000-0000-000000000003', 'attendance.staff.a2'),
  ('b4000000-0000-0000-0000-000000000004', 'attendance.staff.a3'),
  ('b5000000-0000-0000-0000-000000000005', 'attendance.staff.a4'),
  ('b6000000-0000-0000-0000-000000000006', 'attendance.staff.a5'),
  ('b7000000-0000-0000-0000-000000000007', 'attendance.staff.a6'),
  ('b8000000-0000-0000-0000-000000000008', 'attendance.manager.b'),
  ('b9000000-0000-0000-0000-000000000009', 'attendance.leader.a');

insert into public.companies(id, slug, legal_name, display_name, status) values
  ('b1111111-0000-0000-0000-000000000001', 'attendance-company-a', 'Attendance A LLC', 'Attendance A', 'active'),
  ('b2222222-0000-0000-0000-000000000002', 'attendance-company-b', 'Attendance B LLC', 'Attendance B', 'active');

insert into public.company_roles(id, company_id, role_key, display_name) values
  ('b1111111-1000-0000-0000-000000000001', 'b1111111-0000-0000-0000-000000000001', 'manager', 'Manager'),
  ('b1111111-1000-0000-0000-000000000002', 'b1111111-0000-0000-0000-000000000001', 'staff', 'Staff'),
  ('b2222222-1000-0000-0000-000000000002', 'b2222222-0000-0000-0000-000000000002', 'manager', 'Manager'),
  ('b1111111-1000-0000-0000-000000000003', 'b1111111-0000-0000-0000-000000000001', 'team_leader', 'Team Leader');

insert into public.role_permissions(company_id, role_id, permission_key, granted) values
  ('b1111111-0000-0000-0000-000000000001', 'b1111111-1000-0000-0000-000000000001', 'attendance.read', true),
  ('b1111111-0000-0000-0000-000000000001', 'b1111111-1000-0000-0000-000000000001', 'attendance.manage', true),
  ('b1111111-0000-0000-0000-000000000001', 'b1111111-1000-0000-0000-000000000001', 'attendance.policy.manage', true),
  ('b1111111-0000-0000-0000-000000000001', 'b1111111-1000-0000-0000-000000000001', 'company.ui.configure', true),
  ('b1111111-0000-0000-0000-000000000001', 'b1111111-1000-0000-0000-000000000001', 'company.ui.configure_team', true),
  ('b1111111-0000-0000-0000-000000000001', 'b1111111-1000-0000-0000-000000000001', 'company.permissions.assign', true),
  ('b2222222-0000-0000-0000-000000000002', 'b2222222-1000-0000-0000-000000000002', 'attendance.read', true);

insert into public.departments(id, company_id, name) values
  ('b1111111-4000-0000-0000-000000000001', 'b1111111-0000-0000-0000-000000000001', 'Operations');
insert into public.teams(id, company_id, department_id, name) values
  ('b1111111-3000-0000-0000-000000000001', 'b1111111-0000-0000-0000-000000000001', 'b1111111-4000-0000-0000-000000000001', 'Team Alpha');

insert into public.company_memberships(id, company_id, user_id, employee_code, role_id, status, joined_at)
values
  ('b1111111-2000-0000-0000-000000000001', 'b1111111-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'ADMIN001', 'b1111111-1000-0000-0000-000000000001', 'active', now()),
  ('b1111111-2000-0000-0000-000000000002', 'b1111111-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000002', 'EMP001', 'b1111111-1000-0000-0000-000000000002', 'active', now()),
  ('b1111111-2000-0000-0000-000000000003', 'b1111111-0000-0000-0000-000000000001', 'b3000000-0000-0000-0000-000000000003', 'EMP002', 'b1111111-1000-0000-0000-000000000002', 'active', now()),
  ('b1111111-2000-0000-0000-000000000004', 'b1111111-0000-0000-0000-000000000001', 'b4000000-0000-0000-0000-000000000004', 'EMP003', 'b1111111-1000-0000-0000-000000000002', 'active', now()),
  ('b1111111-2000-0000-0000-000000000005', 'b1111111-0000-0000-0000-000000000001', 'b5000000-0000-0000-0000-000000000005', 'EMP004', 'b1111111-1000-0000-0000-000000000002', 'active', now()),
  ('b1111111-2000-0000-0000-000000000006', 'b1111111-0000-0000-0000-000000000001', 'b6000000-0000-0000-0000-000000000006', 'EMP005', 'b1111111-1000-0000-0000-000000000002', 'active', now()),
  ('b1111111-2000-0000-0000-000000000007', 'b1111111-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000007', 'EMP006', 'b1111111-1000-0000-0000-000000000002', 'active', now()),
  ('b2222222-2000-0000-0000-000000000008', 'b2222222-0000-0000-0000-000000000002', 'b8000000-0000-0000-0000-000000000008', 'EMP001', 'b2222222-1000-0000-0000-000000000002', 'active', now()),
  ('b1111111-2000-0000-0000-000000000009', 'b1111111-0000-0000-0000-000000000001', 'b9000000-0000-0000-0000-000000000009', 'LEAD001', 'b1111111-1000-0000-0000-000000000003', 'active', now());

update public.company_memberships set department_id = 'b1111111-4000-0000-0000-000000000001',
  team_id = 'b1111111-3000-0000-0000-000000000001'
where company_id = 'b1111111-0000-0000-0000-000000000001'
  and id = 'b1111111-2000-0000-0000-000000000009';

insert into public.company_attendance_policies(
  company_id, office_latitude, office_longitude, office_radius_m, max_gps_accuracy_m, allow_offsite_check_in
) values
  ('b1111111-0000-0000-0000-000000000001', 31.201088, 29.902312, 70, 100, true),
  ('b2222222-0000-0000-0000-000000000002', 30.044420, 31.235712, 250, 50, false);

-- Seven weekdays for every membership: no employee-code map and no five-person ceiling.
insert into public.membership_work_schedules(
  company_id, membership_id, weekday, is_workday, start_time, end_time, grace_minutes, break_minutes
)
select
  m.company_id,
  m.id,
  days.weekday::smallint,
  days.weekday <> 0,
  case when days.weekday = 0 then null::time when days.weekday = 5 then time '13:00' else time '10:00' end,
  case when days.weekday = 0 then null::time when days.weekday = 5 then time '19:00' else time '18:00' end,
  15,
  60
from public.company_memberships m
cross join generate_series(0, 6) as days(weekday)
where m.company_id = 'b1111111-0000-0000-0000-000000000001'
   or m.company_id = 'b2222222-0000-0000-0000-000000000002';

insert into public.membership_schedule_exceptions(
  company_id, membership_id, work_date, exception_type, note
) values (
  'b1111111-0000-0000-0000-000000000001',
  'b1111111-2000-0000-0000-000000000002',
  date '2026-12-11',
  'day_off',
  'Approved day off'
);

insert into public.company_attendance_records(
  company_id, membership_id, work_date, check_in_at, check_in_mode,
  check_in_latitude, check_in_longitude, check_in_accuracy_m, status
) values
  ('b1111111-0000-0000-0000-000000000001', 'b1111111-2000-0000-0000-000000000002', date '2026-12-05', timestamptz '2026-12-05 08:00:00+00', 'office', 31.201088, 29.902312, 12, 'present'),
  ('b2222222-0000-0000-0000-000000000002', 'b2222222-2000-0000-0000-000000000008', date '2026-12-05', timestamptz '2026-12-05 08:00:00+00', 'office', 30.044420, 31.235712, 10, 'present');

insert into public.company_attendance_breaks(company_id, attendance_id, started_at, ended_at)
values (
  'b1111111-0000-0000-0000-000000000001',
  (select id from public.company_attendance_records where membership_id = 'b1111111-2000-0000-0000-000000000002'),
  timestamptz '2026-12-05 12:00:00+00',
  timestamptz '2026-12-05 12:30:00+00'
);

do $attendance_schema_contract$
begin
  if (select count(*) from public.company_memberships where company_id = 'b1111111-0000-0000-0000-000000000001') <> 8 then
    raise exception 'Attendance model does not support extended memberships';
  end if;
  if (select count(*) from public.membership_work_schedules where company_id = 'b1111111-0000-0000-0000-000000000001') <> 56 then
    raise exception 'Attendance schedules are not independently stored for all seven weekdays and memberships';
  end if;
  if (select office_radius_m from public.company_attendance_policies where company_id = 'b1111111-0000-0000-0000-000000000001') <> 70
     or (select office_radius_m from public.company_attendance_policies where company_id = 'b2222222-0000-0000-0000-000000000002') <> 250 then
    raise exception 'Attendance radius is not independently configurable per company';
  end if;
  if has_table_privilege('authenticated', 'public.company_attendance_records', 'INSERT') then
    raise exception 'Clients have direct attendance write privileges';
  end if;
end
$attendance_schema_contract$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-000000000002', true);

do $staff_isolation$
begin
  if (select count(*) from public.membership_work_schedules) <> 7 then
    raise exception 'Employee must read only their own schedule without attendance.read';
  end if;
  if (select count(*) from public.company_attendance_records) <> 1 then
    raise exception 'Employee must read only their own attendance record';
  end if;
  if (select count(*) from public.company_attendance_policies) <> 0 then
    raise exception 'Employee without attendance.read must not read office policy';
  end if;
  if (select count(*) from public.company_attendance_breaks) <> 1 then
    raise exception 'Employee must read own attendance breaks';
  end if;
end
$staff_isolation$;

select set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-000000000001', true);
do $manager_scope$
begin
  if (select count(*) from public.membership_work_schedules) <> 56 then
    raise exception 'Attendance manager must read all schedules in own company';
  end if;
  if (select count(*) from public.company_attendance_records) <> 1 then
    raise exception 'Attendance manager must read all attendance records in own company only';
  end if;
  if (select count(*) from public.company_attendance_policies) <> 1 then
    raise exception 'Attendance manager must read only their company attendance policy';
  end if;
end
$manager_scope$;

select set_config('request.jwt.claim.sub', 'b8000000-0000-0000-0000-000000000008', true);
do $second_company_scope$
begin
  if (select count(*) from public.membership_work_schedules) <> 7 then
    raise exception 'Second company cannot read its own schedules';
  end if;
  if (select count(*) from public.company_attendance_policies) <> 1
     or (select office_radius_m from public.company_attendance_policies) <> 250 then
    raise exception 'Second company attendance policy is not isolated';
  end if;
  if exists (select 1 from public.membership_work_schedules where company_id = 'b1111111-0000-0000-0000-000000000001') then
    raise exception 'Second company can read first company schedules';
  end if;
end
$second_company_scope$;


-- Atomic attendance actions: no client table writes, validated GPS, schedule, and state transitions.
reset role;
update public.company_attendance_policies
set timezone_name = 'Africa/Cairo'
where company_id = 'b1111111-0000-0000-0000-000000000001';

insert into public.role_permissions(company_id, role_id, permission_key, granted)
values ('b1111111-0000-0000-0000-000000000001',
        'b1111111-1000-0000-0000-000000000002',
        'attendance.offsite', true);

update public.membership_work_schedules
set is_workday = true, start_time = time '00:00', end_time = time '23:59'
where company_id = 'b1111111-0000-0000-0000-000000000001'
  and membership_id = 'b1111111-2000-0000-0000-000000000007'
  and weekday = extract(dow from (now() at time zone 'Africa/Cairo'))::smallint;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'b7000000-0000-0000-0000-000000000007', true);
do $attendance_action_contract$
declare
  v_result jsonb;
begin
  begin
    perform public.perform_company_attendance_action(
      'b1111111-0000-0000-0000-000000000001',
      'check_in', 31.30, 29.902312, 10
    );
    raise exception 'Out-of-radius check-in was accepted';
  exception when invalid_parameter_value then
    null;
  end;

  v_result := public.perform_company_attendance_action(
    'b1111111-0000-0000-0000-000000000001',
    'check_in', 31.201088, 29.902312, 10
  );
  if v_result->>'ok' <> 'true' then
    raise exception 'Valid office check-in failed';
  end if;

  perform public.perform_company_attendance_action(
    'b1111111-0000-0000-0000-000000000001', 'break_start'
  );
  begin
    perform public.perform_company_attendance_action(
      'b1111111-0000-0000-0000-000000000001', 'check_out'
    );
    raise exception 'Check-out was allowed during an active break';
  exception when invalid_parameter_value then
    null;
  end;
  perform public.perform_company_attendance_action(
    'b1111111-0000-0000-0000-000000000001', 'break_end'
  );
  perform public.perform_company_attendance_action(
    'b1111111-0000-0000-0000-000000000001', 'check_out'
  );

  begin
    perform public.perform_company_attendance_action(
      'b1111111-0000-0000-0000-000000000001', 'check_out'
    );
    raise exception 'Duplicate check-out was accepted';
  exception when invalid_parameter_value then
    null;
  end;
end
$attendance_action_contract$;

select set_config('request.jwt.claim.sub', 'b8000000-0000-0000-0000-000000000008', true);
do $offsite_permission_contract$
begin
  begin
    perform public.perform_company_attendance_action(
      'b2222222-0000-0000-0000-000000000002',
      'offsite_check_in', 30.044420, 31.235712, 10
    );
    raise exception 'Offsite check-in was allowed without company and membership permission';
  exception when insufficient_privilege then
    null;
  end;
end
$offsite_permission_contract$;

reset role;
do $attendance_audit_contract$
begin
  if (select count(*) from public.company_attendance_records
      where company_id = 'b1111111-0000-0000-0000-000000000001'
        and membership_id = 'b1111111-2000-0000-0000-000000000007') <> 1 then
    raise exception 'Attendance action RPC did not create exactly one attendance record';
  end if;
  if (select count(*) from public.company_attendance_breaks b
      join public.company_attendance_records a
        on a.company_id = b.company_id and a.id = b.attendance_id
      where a.membership_id = 'b1111111-2000-0000-0000-000000000007'
        and b.ended_at is not null) <> 1 then
    raise exception 'Break start/end transitions were not persisted correctly';
  end if;
end
$attendance_audit_contract$;



-- Manager explicitly delegates only permissions already held by the manager.
select set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-000000000001', true);
select public.set_company_role_permission(
  'b1111111-0000-0000-0000-000000000001',
  'b1111111-1000-0000-0000-000000000003', 'attendance.policy.manage', true
);
select public.set_company_role_permission(
  'b1111111-0000-0000-0000-000000000001',
  'b1111111-1000-0000-0000-000000000003', 'company.ui.configure_team', true
);
do $permission_delegation_contract$
begin
  if not exists (select 1 from private.company_permission_audit
      where role_id = 'b1111111-1000-0000-0000-000000000003'
        and permission_key = 'company.ui.configure_team' and granted) then
    raise exception 'Team leader permission delegation was not audited';
  end if;
  begin
    perform public.set_company_role_permission(
      'b1111111-0000-0000-0000-000000000001',
      'b1111111-1000-0000-0000-000000000003', 'company.settings.update', true
    );
    raise exception 'Manager delegated a permission they do not hold';
  exception when insufficient_privilege then
    null;
  end;
end
$permission_delegation_contract$;

-- Team leader receives only explicitly delegated policy/team UI controls.
select set_config('request.jwt.claim.sub', 'b9000000-0000-0000-0000-000000000009', true);
select public.update_company_attendance_policy(
  'b1111111-0000-0000-0000-000000000001', 31.201088, 29.902312, 135, 90, null
);
select public.set_company_ui_component_setting(
  'b1111111-0000-0000-0000-000000000001',
  'team.tasks-panel', true, 'card',
  '{"density":"comfortable","surface":"card"}'::jsonb,
  null, null, 'b1111111-3000-0000-0000-000000000001'
);
do $team_leader_scope_contract$
begin
  if (select office_radius_m from public.company_attendance_policies
      where company_id = 'b1111111-0000-0000-0000-000000000001') <> 135 then
    raise exception 'Delegated team leader could not update company geofence';
  end if;
  if not exists (select 1 from public.company_ui_component_settings
      where component_key = 'team.tasks-panel'
        and team_id = 'b1111111-3000-0000-0000-000000000001') then
    raise exception 'Team leader could not save team-only UI configuration';
  end if;
  begin
    perform public.set_company_ui_component_setting(
      'b1111111-0000-0000-0000-000000000001',
      'team.other-panel', true, 'default', '{}'::jsonb,
      null, null, 'b1111111-3000-0000-0000-000000000099'
    );
    raise exception 'Team leader changed UI outside assigned team';
  exception when insufficient_privilege or invalid_parameter_value then
    null;
  end;
end
$team_leader_scope_contract$;

-- Manager-controlled location/radius, optional attendance requirement, and UI layout.
reset role;
select set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-000000000001', true);
select public.update_company_attendance_policy(
  'b1111111-0000-0000-0000-000000000001', 31.201088, 29.902312, 120, 80, 'Africa/Cairo'
);
select public.set_member_attendance_requirement(
  'b1111111-0000-0000-0000-000000000001',
  'b1111111-2000-0000-0000-000000000006', false, 'Manager opted out team member attendance'
);
select public.set_member_attendance_requirement(
  'b1111111-0000-0000-0000-000000000001',
  'b1111111-2000-0000-0000-000000000009', false, 'Manager opted out team leader attendance'
);
select public.set_company_ui_component_setting(
  'b1111111-0000-0000-0000-000000000001',
  'dashboard.sales-summary', false, 'compact',
  '{"density":"compact","surface":"card"}'::jsonb,
  null, null, null, 10, 'manager_home'
);
do $manager_controls_contract$
begin
  if (select office_radius_m from public.company_attendance_policies
      where company_id = 'b1111111-0000-0000-0000-000000000001') <> 120 then
    raise exception 'Manager did not update company geofence radius';
  end if;
  if (select attendance_required from public.membership_attendance_controls
      where membership_id = 'b1111111-2000-0000-0000-000000000006') is distinct from false then
    raise exception 'Manager could not exempt a selected membership from attendance';
  end if;
  if (select attendance_required from public.membership_attendance_controls
      where membership_id = 'b1111111-2000-0000-0000-000000000009') is distinct from false then
    raise exception 'Manager could not optionally exempt the team leader from attendance';
  end if;
  if not exists (select 1 from public.company_ui_component_settings
      where company_id = 'b1111111-0000-0000-0000-000000000001'
        and component_key = 'dashboard.sales-summary'
        and not is_enabled and layout_variant = 'compact'
        and placement = 'manager_home' and display_order = 10) then
    raise exception 'Manager UI visibility/layout setting was not saved';
  end if;
end
$manager_controls_contract$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'b6000000-0000-0000-0000-000000000006', true);
do $attendance_exemption_contract$
declare v_result jsonb;
begin
  v_result := public.perform_company_attendance_action(
    'b1111111-0000-0000-0000-000000000001', 'check_in', 31.201088, 29.902312, 10
  );
  if v_result->>'skipped' <> 'true' or v_result->>'attendance_required' <> 'false' then
    raise exception 'Attendance exemption was not honored by the server-side action';
  end if;
end
$attendance_exemption_contract$;

do $employee_ui_denial$
begin
  begin
    perform public.set_company_ui_component_setting(
      'b1111111-0000-0000-0000-000000000001',
      'dashboard.sales-summary', true, 'default', '{}'::jsonb
    );
    raise exception 'Employee changed company UI settings without permission';
  exception when insufficient_privilege then
    null;
  end;
end
$employee_ui_denial$;



-- Server-derived manager controls bootstrap never trusts client-supplied role/company claims.
reset role;
select set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-000000000001', true);
do $manager_bootstrap_contract$
declare v_context jsonb;
begin
  v_context := public.get_my_company_controls_context();
  if v_context->>'ready' <> 'true'
     or v_context->>'companyId' <> 'b1111111-0000-0000-0000-000000000001'
     or v_context->>'actorRole' <> 'manager' then
    raise exception 'Bootstrap did not return the authenticated manager company context';
  end if;
  if jsonb_array_length(v_context->'permissions') < 4
     or jsonb_array_length(v_context->'members') <> 7
     or jsonb_array_length(v_context->'teams') <> 1
     or jsonb_array_length(v_context->'roles') <> 3 then
    raise exception 'Manager bootstrap returned incomplete or over-broad company controls data';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_context->'members') m
    where m->>'id' = 'b1111111-2000-0000-0000-000000000006'
      and m->>'attendance_required' = 'false'
  ) then
    raise exception 'Bootstrap did not expose the manager-set attendance exemption';
  end if;
end
$manager_bootstrap_contract$;

-- A regular employee receives their own verified membership and no manager-control targets.
select set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-000000000002', true);
do $employee_bootstrap_contract$
declare v_context jsonb;
begin
  v_context := public.get_my_company_controls_context();
  if v_context->>'actorRole' <> 'staff'
     or jsonb_array_length(v_context->'members') <> 0
     or jsonb_array_length(v_context->'teams') <> 0
     or jsonb_array_length(v_context->'roles') <> 0 then
    raise exception 'Employee bootstrap exposed manager-only controls data';
  end if;
end
$employee_bootstrap_contract$;

-- Team leaders receive only their own team scope after explicit permission delegation.
reset role;
select set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-000000000001', true);
select public.set_company_role_permission(
  'b1111111-0000-0000-0000-000000000001',
  'b1111111-1000-0000-0000-000000000003', 'company.ui.configure_team', true
);
select set_config('request.jwt.claim.sub', 'b9000000-0000-0000-0000-000000000009', true);
do $team_leader_bootstrap_contract$
declare v_context jsonb;
begin
  v_context := public.get_my_company_controls_context();
  if v_context->>'actorRole' <> 'team_leader'
     or jsonb_array_length(v_context->'teams') <> 1
     or v_context->'teams'->0->>'is_mine' <> 'true'
     or jsonb_array_length(v_context->'roles') <> 0 then
    raise exception 'Team leader bootstrap did not remain within own team scope';
  end if;
  if jsonb_array_length(v_context->'members') <> 1
     or v_context->'members'->0->>'id' <> 'b1111111-2000-0000-0000-000000000009' then
    raise exception 'Team leader bootstrap exposed memberships outside their own team';
  end if;
end
$team_leader_bootstrap_contract$;

rollback;
