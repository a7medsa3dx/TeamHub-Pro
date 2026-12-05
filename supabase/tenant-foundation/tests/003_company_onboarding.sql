-- Company onboarding RPC integration test.
-- Runs only against the disposable PostgreSQL service used by GitHub Actions.
begin;

insert into auth.users(id) values ('50000000-0000-0000-0000-000000000005');
insert into public.profiles(id) values ('50000000-0000-0000-0000-000000000005');

set local role authenticated;
select set_config('request.jwt.claim.sub', '50000000-0000-0000-0000-000000000005', true);

do $onboarding_request$
declare
  v_company_id uuid;
  v_membership_id uuid;
  v_status text;
begin
  select r.company_id, r.membership_id, r.request_status
    into v_company_id, v_membership_id, v_status
  from public.request_company_onboarding(
    'new-company', 'New Company LLC', 'New Company',
    'Primary Contact', 'owner@example.test', '+201000000000'
  ) r;

  if v_status <> 'pending' then
    raise exception 'Company onboarding request should begin pending';
  end if;
  if not exists (
    select 1 from public.companies
    where id = v_company_id
      and status = 'pending'
      and created_by = auth.uid()
      and contact_email = 'owner@example.test'
  ) then
    raise exception 'Company onboarding record was not created correctly';
  end if;
  if not exists (
    select 1 from public.company_memberships
    where id = v_membership_id
      and company_id = v_company_id
      and user_id = auth.uid()
      and status = 'active'
  ) then
    raise exception 'Initial owner membership was not created';
  end if;
  if (select count(*) from public.role_permissions where company_id = v_company_id) <> 10 then
    raise exception 'Initial owner permissions were not seeded';
  end if;
  if (select count(*) from public.companies where id = v_company_id) <> 1 then
    raise exception 'Creator cannot read their pending onboarding request';
  end if;
  if private.has_company_permission(v_company_id, 'members.read') then
    raise exception 'Pending company must not grant operational tenant permissions';
  end if;
end
$onboarding_request$;

rollback;
