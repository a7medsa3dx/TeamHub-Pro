-- RLS tenant-isolation integration test.
-- Runs only in the disposable PostgreSQL service used by GitHub Actions.
begin;

insert into auth.users(id) values
  ('10000000-0000-0000-0000-000000000001'),
  ('20000000-0000-0000-0000-000000000002'),
  ('30000000-0000-0000-0000-000000000003'),
  ('40000000-0000-0000-0000-000000000004');
insert into public.profiles(id) values
  ('10000000-0000-0000-0000-000000000001'),
  ('20000000-0000-0000-0000-000000000002'),
  ('30000000-0000-0000-0000-000000000003'),
  ('40000000-0000-0000-0000-000000000004');

insert into public.companies(id, slug, legal_name, display_name, status) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'company-a', 'Company A LLC', 'Company A', 'active'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'company-b', 'Company B LLC', 'Company B', 'active');

insert into public.company_roles(id, company_id, role_key, display_name, is_system_role) values
  ('aaaaaaaa-1000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'owner', 'Owner', true),
  ('bbbbbbbb-1000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'owner', 'Owner', true);

insert into public.departments(id, company_id, name) values
  ('aaaaaaaa-2000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Operations A'),
  ('bbbbbbbb-2000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'Operations B');

insert into public.teams(id, company_id, department_id, name) values
  ('aaaaaaaa-3000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-2000-0000-0000-000000000001', 'Team A'),
  ('bbbbbbbb-3000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'bbbbbbbb-2000-0000-0000-000000000002', 'Team B');

insert into public.company_memberships(
  id, company_id, user_id, employee_code, role_id, status, department_id, team_id, joined_at
) values
  ('aaaaaaaa-4000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'EMP006', 'aaaaaaaa-1000-0000-0000-000000000001', 'active', 'aaaaaaaa-2000-0000-0000-000000000001', 'aaaaaaaa-3000-0000-0000-000000000001', now()),
  ('bbbbbbbb-4000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 'EMP006', 'bbbbbbbb-1000-0000-0000-000000000002', 'active', 'bbbbbbbb-2000-0000-0000-000000000002', 'bbbbbbbb-3000-0000-0000-000000000002', now()),
  ('bbbbbbbb-4000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003', 'STAFF-ALPHA', 'bbbbbbbb-1000-0000-0000-000000000002', 'active', 'bbbbbbbb-2000-0000-0000-000000000002', 'bbbbbbbb-3000-0000-0000-000000000002', now());

insert into public.role_permissions(company_id, role_id, permission_key, granted)
select c.company_id, c.role_id, p.permission_key, true
from (values
  ('aaaaaaaa-0000-0000-0000-000000000001'::uuid, 'aaaaaaaa-1000-0000-0000-000000000001'::uuid),
  ('bbbbbbbb-0000-0000-0000-000000000002'::uuid, 'bbbbbbbb-1000-0000-0000-000000000002'::uuid)
) as c(company_id, role_id)
cross join (values
  ('members.read'), ('roles.read'), ('departments.read'), ('teams.read'), ('projects.read')
) as p(permission_key);

insert into public.projects(id, company_id, name) values
  ('aaaaaaaa-5000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Project A'),
  ('bbbbbbbb-5000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'Project B');

-- The same employee code is valid in different companies, while arbitrary codes are accepted.
do $tenant_constraint_tests$
begin
  begin
    insert into public.company_memberships(
      company_id, user_id, employee_code, role_id, status
    ) values (
      'bbbbbbbb-0000-0000-0000-000000000002',
      '40000000-0000-0000-0000-000000000004',
      'EMP006',
      'bbbbbbbb-1000-0000-0000-000000000002',
      'active'
    );
    raise exception 'Duplicate employee code was accepted within one company';
  exception when unique_violation then
    null;
  end;

  begin
    insert into public.company_memberships(
      company_id, user_id, employee_code, role_id, status
    ) values (
      'aaaaaaaa-0000-0000-0000-000000000001',
      '30000000-0000-0000-0000-000000000003',
      'CROSS-COMPANY-ROLE',
      'bbbbbbbb-1000-0000-0000-000000000002',
      'active'
    );
    raise exception 'Cross-company role reference was accepted';
  exception when foreign_key_violation then
    null;
  end;
end
$tenant_constraint_tests$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);

do $test_company_a$
begin
  if (select count(*) from public.companies) <> 1
     or not exists (select 1 from public.companies where slug = 'company-a') then
    raise exception 'Company A user can see an incorrect company set';
  end if;
  if (select count(*) from public.company_memberships) <> 1
     or not exists (select 1 from public.company_memberships where employee_code = 'EMP006') then
    raise exception 'Company A membership isolation failed';
  end if;
  if (select count(*) from public.company_roles) <> 1
     or (select count(*) from public.role_permissions) <> 5
     or (select count(*) from public.departments) <> 1
     or (select count(*) from public.teams) <> 1
     or (select count(*) from public.projects) <> 1 then
    raise exception 'Company A resource isolation failed';
  end if;
end
$test_company_a$;

select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000002', true);

do $test_company_b$
begin
  if (select count(*) from public.companies) <> 1
     or not exists (select 1 from public.companies where slug = 'company-b') then
    raise exception 'Company B user can see an incorrect company set';
  end if;
  if (select count(*) from public.company_memberships) <> 2
     or not exists (select 1 from public.company_memberships where employee_code = 'EMP006')
     or not exists (select 1 from public.company_memberships where employee_code = 'STAFF-ALPHA') then
    raise exception 'Company B membership isolation or arbitrary code acceptance failed';
  end if;
  if (select count(*) from public.company_roles) <> 1
     or (select count(*) from public.role_permissions) <> 5
     or (select count(*) from public.departments) <> 1
     or (select count(*) from public.teams) <> 1
     or (select count(*) from public.projects) <> 1 then
    raise exception 'Company B resource isolation failed';
  end if;
end
$test_company_b$;

reset role;
update public.company_memberships
set status = 'suspended'
where id = 'bbbbbbbb-4000-0000-0000-000000000002';

set local role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000002', true);

do $test_suspended_membership$
begin
  if (select count(*) from public.companies) <> 0
     or (select count(*) from public.company_roles) <> 0
     or (select count(*) from public.departments) <> 0
     or (select count(*) from public.teams) <> 0
     or (select count(*) from public.projects) <> 0 then
    raise exception 'Suspended membership retained tenant access';
  end if;
end
$test_suspended_membership$;

reset role;
update public.company_memberships
set status = 'active'
where id = 'bbbbbbbb-4000-0000-0000-000000000002';
update public.companies
set status = 'suspended'
where id = 'bbbbbbbb-0000-0000-0000-000000000002';

set local role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000002', true);

do $test_suspended_company$
begin
  if (select count(*) from public.companies) <> 0
     or (select count(*) from public.company_roles) <> 0
     or (select count(*) from public.departments) <> 0
     or (select count(*) from public.teams) <> 0
     or (select count(*) from public.projects) <> 0 then
    raise exception 'Suspended company retained tenant access';
  end if;
end
$test_suspended_company$;

rollback;
