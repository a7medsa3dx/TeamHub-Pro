-- Membership lifecycle integration and negative authorization tests.
-- Runs only against disposable PostgreSQL after proposal 005.
begin;

insert into auth.users(id) values
  ('a1000000-0000-0000-0000-000000000001'),
  ('a2000000-0000-0000-0000-000000000002'),
  ('a3000000-0000-0000-0000-000000000003'),
  ('a4000000-0000-0000-0000-000000000004'),
  ('a5000000-0000-0000-0000-000000000005');
insert into public.profiles(id, username) values
  ('a1000000-0000-0000-0000-000000000001', 'membership.owner'),
  ('a2000000-0000-0000-0000-000000000002', 'membership.manager'),
  ('a3000000-0000-0000-0000-000000000003', 'membership.staff'),
  ('a4000000-0000-0000-0000-000000000004', 'membership.target'),
  ('a5000000-0000-0000-0000-000000000005', 'membership.unprivileged');

insert into public.companies(id, slug, legal_name, display_name, status) values
  ('a1111111-0000-0000-0000-000000000001', 'membership-lifecycle', 'Membership Lifecycle LLC', 'Membership Lifecycle', 'active');

insert into public.company_roles(id, company_id, role_key, display_name, is_system_role) values
  ('a1111111-1000-0000-0000-000000000001', 'a1111111-0000-0000-0000-000000000001', 'owner', 'Owner', true),
  ('a1111111-1000-0000-0000-000000000002', 'a1111111-0000-0000-0000-000000000001', 'manager', 'Manager', false),
  ('a1111111-1000-0000-0000-000000000003', 'a1111111-0000-0000-0000-000000000001', 'staff', 'Staff', false),
  ('a1111111-1000-0000-0000-000000000004', 'a1111111-0000-0000-0000-000000000001', 'restricted', 'Restricted', false),
  ('a1111111-1000-0000-0000-000000000005', 'a1111111-0000-0000-0000-000000000001', 'finance-admin', 'Finance Admin', false);

insert into public.role_permissions(company_id, role_id, permission_key, granted) values
  ('a1111111-0000-0000-0000-000000000001', 'a1111111-1000-0000-0000-000000000001', 'members.manage', true),
  ('a1111111-0000-0000-0000-000000000001', 'a1111111-1000-0000-0000-000000000001', 'members.read', true),
  ('a1111111-0000-0000-0000-000000000001', 'a1111111-1000-0000-0000-000000000001', 'roles.manage', true),
  ('a1111111-0000-0000-0000-000000000001', 'a1111111-1000-0000-0000-000000000001', 'projects.read', true),
  ('a1111111-0000-0000-0000-000000000001', 'a1111111-1000-0000-0000-000000000002', 'members.manage', true),
  ('a1111111-0000-0000-0000-000000000001', 'a1111111-1000-0000-0000-000000000002', 'members.read', true),
  ('a1111111-0000-0000-0000-000000000001', 'a1111111-1000-0000-0000-000000000002', 'roles.manage', true),
  ('a1111111-0000-0000-0000-000000000001', 'a1111111-1000-0000-0000-000000000002', 'projects.read', true),
  ('a1111111-0000-0000-0000-000000000001', 'a1111111-1000-0000-0000-000000000003', 'projects.read', true),
  ('a1111111-0000-0000-0000-000000000001', 'a1111111-1000-0000-0000-000000000001', 'finance.read', true),
  ('a1111111-0000-0000-0000-000000000001', 'a1111111-1000-0000-0000-000000000005', 'finance.read', true);

insert into public.company_memberships(id, company_id, user_id, employee_code, role_id, status, joined_at)
values
  ('a1111111-2000-0000-0000-000000000001', 'a1111111-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'OWNER-1', 'a1111111-1000-0000-0000-000000000001', 'active', now()),
  ('a1111111-2000-0000-0000-000000000002', 'a1111111-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000002', 'MGR-1', 'a1111111-1000-0000-0000-000000000002', 'active', now()),
  ('a1111111-2000-0000-0000-000000000003', 'a1111111-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000003', 'STAFF-1', 'a1111111-1000-0000-0000-000000000003', 'invited', null);

insert into public.projects(id, company_id, name) values
  ('a1111111-5000-0000-0000-000000000001', 'a1111111-0000-0000-0000-000000000001', 'Membership Project');

-- Invited users do not receive permission-gated tenant access.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a3000000-0000-0000-0000-000000000003', true);
do $invited_user$
begin
  if private.has_company_permission('a1111111-0000-0000-0000-000000000001', 'projects.read') then
    raise exception 'Invited membership received active permissions';
  end if;
  if (select count(*) from public.projects) <> 0 then
    raise exception 'Invited user can read company projects';
  end if;
end
$invited_user$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-000000000001', true);

do $owner_lifecycle$
declare
  v_new_membership uuid;
begin
  v_new_membership := public.invite_company_member(
    'a1111111-0000-0000-0000-000000000001',
    'a4000000-0000-0000-0000-000000000004',
    'EMP006',
    'a1111111-1000-0000-0000-000000000004'
  );

  if not exists (
    select 1 from public.company_memberships
    where id = v_new_membership and status = 'invited' and employee_code = 'EMP006'
  ) then
    raise exception 'New company member was not created as invited';
  end if;

  if public.change_company_membership_status(
    'a1111111-0000-0000-0000-000000000001',
    v_new_membership, 'active', 'Invitation accepted'
  ) <> 'active' then
    raise exception 'Invited membership could not be activated';
  end if;

  perform set_config('request.jwt.claim.sub', 'a4000000-0000-0000-0000-000000000004', true);
  if private.has_company_permission('a1111111-0000-0000-0000-000000000001', 'projects.read') then
    raise exception 'Restricted role unexpectedly received project permission';
  end if;
  perform set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-000000000001', true);

  perform public.change_company_member_role(
    'a1111111-0000-0000-0000-000000000001',
    v_new_membership,
    'a1111111-1000-0000-0000-000000000003',
    'Assign staff role'
  );

  perform set_config('request.jwt.claim.sub', 'a4000000-0000-0000-0000-000000000004', true);
  if not private.has_company_permission('a1111111-0000-0000-0000-000000000001', 'projects.read') then
    raise exception 'Assigned staff permission was not activated';
  end if;
  perform set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-000000000001', true);

  perform public.change_company_membership_status(
    'a1111111-0000-0000-0000-000000000001',
    v_new_membership, 'suspended', 'Access paused'
  );

  perform set_config('request.jwt.claim.sub', 'a4000000-0000-0000-0000-000000000004', true);
  if private.has_company_permission('a1111111-0000-0000-0000-000000000001', 'projects.read') then
    raise exception 'Suspended member retained project permission';
  end if;
  perform set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-000000000001', true);

  begin
    perform public.invite_company_member(
      'a1111111-0000-0000-0000-000000000001',
      'a4000000-0000-0000-0000-000000000004',
      'EMP007',
      'a1111111-1000-0000-0000-000000000003'
    );
    raise exception 'Duplicate company membership was accepted';
  exception when unique_violation then
    null;
  end;

  begin
    perform public.invite_company_member(
      'a1111111-0000-0000-0000-000000000001',
      'a5000000-0000-0000-0000-000000000005',
      'INVALID CODE!',
      'a1111111-1000-0000-0000-000000000003'
    );
    raise exception 'Malformed employee code was accepted';
  exception when invalid_parameter_value then
    null;
  end;

  begin
    perform public.change_company_membership_status(
      'a1111111-0000-0000-0000-000000000001',
      'a1111111-2000-0000-0000-000000000001',
      'suspended',
      'Self suspend attempt'
    );
    raise exception 'Owner changed their own membership status';
  exception when insufficient_privilege then
    null;
  end;
end
$owner_lifecycle$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a2000000-0000-0000-0000-000000000002', true);

do $manager_boundaries$
begin
  begin
    perform public.change_company_member_role(
      'a1111111-0000-0000-0000-000000000001',
      'a1111111-2000-0000-0000-000000000003',
      'a1111111-1000-0000-0000-000000000005',
      'Attempt privilege escalation'
    );
    raise exception 'Manager assigned permissions they do not hold';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform public.change_company_member_role(
      'a1111111-0000-0000-0000-000000000001',
      'a1111111-2000-0000-0000-000000000001',
      'a1111111-1000-0000-0000-000000000002',
      'Attempt to demote last owner'
    );
    raise exception 'Last active owner was demoted';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform public.change_company_member_role(
      'a1111111-0000-0000-0000-000000000001',
      'a1111111-2000-0000-0000-000000000003',
      'a1111111-1000-0000-0000-000000000001',
      'Attempt to assign owner role'
    );
    raise exception 'Non-owner assigned owner role';
  exception when insufficient_privilege then
    null;
  end;
end
$manager_boundaries$;

reset role;
do $audit_contract$
begin
  if (select count(*) from private.company_membership_audit
      where company_id = 'a1111111-0000-0000-0000-000000000001') <> 4 then
    raise exception 'Membership lifecycle actions were not fully audited';
  end if;
end
$audit_contract$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a5000000-0000-0000-0000-000000000005', true);
do $no_privileges$
begin
  begin
    perform public.invite_company_member(
      'a1111111-0000-0000-0000-000000000001',
      'a3000000-0000-0000-0000-000000000003',
      'NO-PRIV',
      'a1111111-1000-0000-0000-000000000003'
    );
    raise exception 'Non-member invited a company user';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform count(*) from private.company_membership_audit;
    raise exception 'Authenticated user read private membership audit directly';
  exception when insufficient_privilege then
    null;
  end;
end
$no_privileges$;

rollback;
