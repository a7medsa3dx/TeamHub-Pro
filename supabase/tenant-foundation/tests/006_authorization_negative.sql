-- Negative authorization tests: least privilege, no client writes, and composite tenant boundaries.
-- Disposable PostgreSQL only.
begin;

insert into auth.users(id) values
  ('91000000-0000-0000-0000-000000000001'),
  ('92000000-0000-0000-0000-000000000002');
insert into public.profiles(id, username) values
  ('91000000-0000-0000-0000-000000000001', 'least.viewer.a'),
  ('92000000-0000-0000-0000-000000000002', 'least.viewer.b');

insert into public.companies(id, slug, legal_name, display_name, status) values
  ('dddddddd-0000-0000-0000-000000000004', 'least-privilege-a', 'Least Privilege A', 'LP A', 'active'),
  ('eeeeeeee-0000-0000-0000-000000000005', 'least-privilege-b', 'Least Privilege B', 'LP B', 'active');

insert into public.company_roles(id, company_id, role_key, display_name) values
  ('dddddddd-1000-0000-0000-000000000004', 'dddddddd-0000-0000-0000-000000000004', 'viewer', 'Viewer'),
  ('eeeeeeee-1000-0000-0000-000000000005', 'eeeeeeee-0000-0000-0000-000000000005', 'viewer', 'Viewer');

insert into public.departments(id, company_id, name) values
  ('dddddddd-2000-0000-0000-000000000004', 'dddddddd-0000-0000-0000-000000000004', 'Dept A'),
  ('eeeeeeee-2000-0000-0000-000000000005', 'eeeeeeee-0000-0000-0000-000000000005', 'Dept B');

insert into public.teams(id, company_id, department_id, name) values
  ('dddddddd-3000-0000-0000-000000000004', 'dddddddd-0000-0000-0000-000000000004', 'dddddddd-2000-0000-0000-000000000004', 'Team A'),
  ('eeeeeeee-3000-0000-0000-000000000005', 'eeeeeeee-0000-0000-0000-000000000005', 'eeeeeeee-2000-0000-0000-000000000005', 'Team B');

insert into public.company_memberships(company_id, user_id, employee_code, role_id, status, department_id, team_id)
values
  ('dddddddd-0000-0000-0000-000000000004', '91000000-0000-0000-0000-000000000001', 'EMP001', 'dddddddd-1000-0000-0000-000000000004', 'active', 'dddddddd-2000-0000-0000-000000000004', 'dddddddd-3000-0000-0000-000000000004'),
  ('eeeeeeee-0000-0000-0000-000000000005', '92000000-0000-0000-0000-000000000002', 'EMP001', 'eeeeeeee-1000-0000-0000-000000000005', 'active', 'eeeeeeee-2000-0000-0000-000000000005', 'eeeeeeee-3000-0000-0000-000000000005');

insert into public.role_permissions(company_id, role_id, permission_key, granted)
values
  ('dddddddd-0000-0000-0000-000000000004', 'dddddddd-1000-0000-0000-000000000004', 'members.read', true),
  ('eeeeeeee-0000-0000-0000-000000000005', 'eeeeeeee-1000-0000-0000-000000000005', 'projects.read', true);

insert into public.projects(id, company_id, name) values
  ('dddddddd-5000-0000-0000-000000000004', 'dddddddd-0000-0000-0000-000000000004', 'Secret Project A'),
  ('eeeeeeee-5000-0000-0000-000000000005', 'eeeeeeee-0000-0000-0000-000000000005', 'Secret Project B');

-- The same employee code is valid in different companies, but not twice in one company.
do $employee_code_scope$
begin
  if (select count(*) from public.company_memberships where employee_code = 'EMP001') <> 2 then
    raise exception 'Same employee code was not accepted in two different companies';
  end if;

  begin
    insert into public.company_memberships(company_id, user_id, employee_code, role_id, status)
    values (
      'dddddddd-0000-0000-0000-000000000004',
      '92000000-0000-0000-0000-000000000002',
      'EMP001',
      'dddddddd-1000-0000-0000-000000000004',
      'active'
    );
    raise exception 'Duplicate employee code within one company was accepted';
  exception when unique_violation then
    null;
  end;
end
$employee_code_scope$;

-- Even privileged setup cannot attach a team from another tenant to a membership.
do $cross_tenant_team$
begin
  begin
    insert into public.company_memberships(company_id, user_id, employee_code, role_id, status, department_id, team_id)
    values (
      'dddddddd-0000-0000-0000-000000000004',
      '92000000-0000-0000-0000-000000000002',
      'CROSS-TEAM',
      'dddddddd-1000-0000-0000-000000000004',
      'active',
      'dddddddd-2000-0000-0000-000000000004',
      'eeeeeeee-3000-0000-0000-000000000005'
    );
    raise exception 'Cross-company team assignment was accepted';
  exception when foreign_key_violation then
    null;
  end;
end
$cross_tenant_team$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000001', true);

do $least_privilege$
begin
  if not private.has_company_permission('dddddddd-0000-0000-0000-000000000004', 'members.read') then
    raise exception 'Explicitly granted permission was denied';
  end if;
  if private.has_company_permission('dddddddd-0000-0000-0000-000000000004', 'projects.read') then
    raise exception 'Unassigned project permission was granted';
  end if;
  if (select count(*) from public.projects) <> 0 then
    raise exception 'Role without projects.read can see project records';
  end if;
  if (select count(*) from public.company_memberships) <> 1 then
    raise exception 'Granted members.read did not expose only same-company memberships';
  end if;

  begin
    insert into public.projects(company_id, name)
    values ('dddddddd-0000-0000-0000-000000000004', 'Client forged project');
    raise exception 'Authenticated user inserted a project directly';
  exception when insufficient_privilege then
    null;
  end;

  begin
    update public.company_memberships set role_id = 'eeeeeeee-1000-0000-0000-000000000005'
    where user_id = auth.uid();
    raise exception 'Authenticated user changed their role directly';
  exception when insufficient_privilege then
    null;
  end;
end
$least_privilege$;

select set_config('request.jwt.claim.sub', '92000000-0000-0000-0000-000000000002', true);
do $other_tenant$
begin
  if (select count(*) from public.projects) <> 1
     or not exists (select 1 from public.projects where name = 'Secret Project B') then
    raise exception 'Second tenant cannot see its own project';
  end if;
  if exists (select 1 from public.projects where name = 'Secret Project A') then
    raise exception 'Second tenant can see first tenant project';
  end if;
end
$other_tenant$;

rollback;
