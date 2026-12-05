-- Membership suspension, company suspension, and revoked platform-admin authorization.
-- Disposable PostgreSQL only. Runs after the global username proposal.
begin;

insert into auth.users(id) values
  ('93000000-0000-0000-0000-000000000003'),
  ('94000000-0000-0000-0000-000000000004'),
  ('95000000-0000-0000-0000-000000000005');
insert into public.profiles(id, username) values
  ('93000000-0000-0000-0000-000000000003', 'lifecycle.member'),
  ('94000000-0000-0000-0000-000000000004', 'lifecycle.platform'),
  ('95000000-0000-0000-0000-000000000005', 'metadata.attacker');

insert into public.companies(id, slug, legal_name, display_name, status) values
  ('ffffffff-0000-0000-0000-000000000006', 'lifecycle-tenant', 'Lifecycle Tenant', 'Lifecycle', 'active');
insert into public.company_roles(id, company_id, role_key, display_name) values
  ('ffffffff-1000-0000-0000-000000000006', 'ffffffff-0000-0000-0000-000000000006', 'member', 'Member');
insert into public.company_memberships(company_id, user_id, employee_code, role_id, status)
values ('ffffffff-0000-0000-0000-000000000006',
        '93000000-0000-0000-0000-000000000003',
        'LIFE-1',
        'ffffffff-1000-0000-0000-000000000006',
        'active');
insert into public.role_permissions(company_id, role_id, permission_key, granted)
values ('ffffffff-0000-0000-0000-000000000006',
        'ffffffff-1000-0000-0000-000000000006',
        'projects.read', true);
insert into public.projects(id, company_id, name) values
  ('ffffffff-5000-0000-0000-000000000006',
   'ffffffff-0000-0000-0000-000000000006',
   'Lifecycle confidential project');

insert into private.platform_admins(user_id, status)
values ('94000000-0000-0000-0000-000000000004', 'active');

set local role authenticated;
select set_config('request.jwt.claim.sub', '93000000-0000-0000-0000-000000000003', true);
do $active_member$
begin
  if (select count(*) from public.projects) <> 1 then
    raise exception 'Active member with projects.read cannot see same-company project';
  end if;
end
$active_member$;

reset role;
update public.company_memberships
set status = 'suspended'
where user_id = '93000000-0000-0000-0000-000000000003'
  and company_id = 'ffffffff-0000-0000-0000-000000000006';

set local role authenticated;
select set_config('request.jwt.claim.sub', '93000000-0000-0000-0000-000000000003', true);
do $suspended_member$
begin
  if private.has_company_permission('ffffffff-0000-0000-0000-000000000006', 'projects.read') then
    raise exception 'Suspended membership retained company permission';
  end if;
  if (select count(*) from public.projects) <> 0 then
    raise exception 'Suspended member can still read protected company projects';
  end if;
end
$suspended_member$;

reset role;
update public.company_memberships
set status = 'active'
where user_id = '93000000-0000-0000-0000-000000000003'
  and company_id = 'ffffffff-0000-0000-0000-000000000006';
update public.companies
set status = 'suspended'
where id = 'ffffffff-0000-0000-0000-000000000006';

set local role authenticated;
select set_config('request.jwt.claim.sub', '93000000-0000-0000-0000-000000000003', true);
do $suspended_company$
begin
  if private.has_company_permission('ffffffff-0000-0000-0000-000000000006', 'projects.read') then
    raise exception 'Suspended company retained tenant permissions';
  end if;
  if (select count(*) from public.projects) <> 0 then
    raise exception 'Member can read protected data from a suspended company';
  end if;
end
$suspended_company$;

reset role;
update private.platform_admins
set status = 'revoked', revoked_at = now()
where user_id = '94000000-0000-0000-0000-000000000004';

set local role authenticated;
select set_config('request.jwt.claim.sub', '94000000-0000-0000-0000-000000000004', true);
do $revoked_platform_admin$
begin
  if private.is_platform_admin() then
    raise exception 'Revoked platform administrator remains authorized';
  end if;
  begin
    perform count(*) from public.list_company_onboarding_requests('pending');
    raise exception 'Revoked platform administrator can list onboarding requests';
  exception when insufficient_privilege then
    null;
  end;
end
$revoked_platform_admin$;

-- A forged user_metadata role/company claim must not create any authority.
select set_config('request.jwt.claim.sub', '95000000-0000-0000-0000-000000000005', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"95000000-0000-0000-0000-000000000005","user_metadata":{"role":"owner","company_id":"ffffffff-0000-0000-0000-000000000006","is_platform_admin":true}}',
  true
);
do $forged_metadata$
begin
  if private.has_company_permission('ffffffff-0000-0000-0000-000000000006', 'projects.read') then
    raise exception 'User-editable metadata granted tenant permission';
  end if;
  if private.is_platform_admin() then
    raise exception 'User-editable metadata granted platform-admin authority';
  end if;
  if (select count(*) from public.companies) <> 0 then
    raise exception 'Forged user metadata exposed company data';
  end if;
end
$forged_metadata$;

rollback;
