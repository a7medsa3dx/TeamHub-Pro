-- Platform-admin boundary and lifecycle integration test.
-- Runs only against the disposable PostgreSQL service used by GitHub Actions.
begin;

insert into auth.users(id) values
  ('60000000-0000-0000-0000-000000000006'),
  ('70000000-0000-0000-0000-000000000007');
insert into public.profiles(id) values
  ('60000000-0000-0000-0000-000000000006'),
  ('70000000-0000-0000-0000-000000000007');

insert into private.platform_admins(user_id, status, created_by)
values (
  '60000000-0000-0000-0000-000000000006',
  'active',
  '60000000-0000-0000-0000-000000000006'
);

insert into public.companies(
  id, slug, legal_name, display_name, status, created_by,
  contact_name, contact_email, contact_phone
) values (
  'cccccccc-0000-0000-0000-000000000003',
  'review-target', 'Review Target LLC', 'Review Target',
  'pending', '70000000-0000-0000-0000-000000000007',
  'Company Contact', 'contact@example.test', '+201111111111'
);

insert into public.company_roles(id, company_id, role_key, display_name, is_system_role)
values (
  'cccccccc-1000-0000-0000-000000000003',
  'cccccccc-0000-0000-0000-000000000003',
  'owner', 'Owner', true
);

insert into public.company_memberships(
  company_id, user_id, employee_code, role_id, status
) values (
  'cccccccc-0000-0000-0000-000000000003',
  '70000000-0000-0000-0000-000000000007',
  null,
  'cccccccc-1000-0000-0000-000000000003',
  'active'
);

insert into public.projects(id, company_id, name)
values (
  'cccccccc-5000-0000-0000-000000000003',
  'cccccccc-0000-0000-0000-000000000003',
  'Private Project'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '60000000-0000-0000-0000-000000000006', true);

do $platform_admin_boundary$
declare
  v_company_id uuid;
begin
  if not private.is_platform_admin() then
    raise exception 'Seeded platform administrator was not recognized';
  end if;

  if (select count(*) from public.companies) <> 0
     or (select count(*) from public.company_memberships) <> 0
     or (select count(*) from public.company_roles) <> 0
     or (select count(*) from public.projects) <> 0 then
    raise exception 'Platform administrator received direct tenant operational-data access';
  end if;

  if (select count(*) from public.list_company_onboarding_requests('pending')) <> 1 then
    raise exception 'Platform administrator cannot list onboarding metadata';
  end if;

  select r.company_id into v_company_id
  from public.list_company_onboarding_requests('pending') r
  where r.slug = 'review-target';

  if v_company_id is null then
    raise exception 'Onboarding metadata result is incomplete';
  end if;

  if (select company_status from public.review_company_onboarding(
      v_company_id, 'approve', 'Verified company request'
    )) <> 'active' then
    raise exception 'Company approval failed';
  end if;

  if (select company_status from public.review_company_onboarding(
      v_company_id, 'suspend', 'Compliance review'
    )) <> 'suspended' then
    raise exception 'Company suspension failed';
  end if;

  if (select company_status from public.review_company_onboarding(
      v_company_id, 'reactivate', 'Issue resolved'
    )) <> 'active' then
    raise exception 'Company reactivation failed';
  end if;
end
$platform_admin_boundary$;

reset role;

do $platform_admin_audit$
begin
  if (select count(*) from private.platform_admin_audit
      where company_id = 'cccccccc-0000-0000-0000-000000000003') <> 3 then
    raise exception 'Platform-admin lifecycle actions were not audited';
  end if;
end
$platform_admin_audit$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '70000000-0000-0000-0000-000000000007', true);

do $non_admin_denied$
begin
  if private.is_platform_admin() then
    raise exception 'Ordinary user was incorrectly recognized as platform administrator';
  end if;

  begin
    perform count(*) from public.list_company_onboarding_requests('pending');
    raise exception 'Ordinary user was allowed to list platform onboarding requests';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform * from public.review_company_onboarding(
      'cccccccc-0000-0000-0000-000000000003', 'suspend', 'not authorized'
    );
    raise exception 'Ordinary user was allowed to review a company';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform count(*) from private.platform_admins;
    raise exception 'Ordinary user directly read the platform-admin registry';
  exception when insufficient_privilege then
    null;
  end;
end
$non_admin_denied$;

rollback;
