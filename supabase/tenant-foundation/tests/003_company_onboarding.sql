-- Company onboarding RPC integration test.
-- Runs only against the disposable PostgreSQL service used by GitHub Actions.
begin;

insert into auth.users(id) values ('50000000-0000-0000-0000-000000000005');
insert into public.profiles(id) values ('50000000-0000-0000-0000-000000000005');

set local role authenticated;
select set_config('request.jwt.claim.sub', '50000000-0000-0000-0000-000000000005', true);

select * from public.request_company_onboarding(
  'new-company', 'New Company LLC', 'New Company',
  'Primary Contact', 'owner@example.test', '+201000000000'
);

do $onboarding_request$
declare
  v_company_id uuid;
begin
  select id into v_company_id
  from public.companies
  where slug = 'new-company';

  if v_company_id is null or not exists (
    select 1 from public.companies
    where id = v_company_id
      and status = 'pending'
      and created_by = auth.uid()
      and contact_email = 'owner@example.test'
  ) then
    raise exception 'Company onboarding record was not created or visible to its requester';
  end if;
  if not exists (
    select 1 from public.company_memberships
    where company_id = v_company_id
      and user_id = auth.uid()
      and status = 'active'
  ) then
    raise exception 'Initial owner membership was not created';
  end if;
  if private.has_company_permission(v_company_id, 'members.read') then
    raise exception 'Pending company must not grant operational tenant permissions';
  end if;
end
$onboarding_request$;

reset role;

do $onboarding_seed$
declare
  v_company_id uuid;
begin
  select id into v_company_id from public.companies where slug = 'new-company';
  if (select count(*) from public.role_permissions where company_id = v_company_id) <> 10 then
    raise exception 'Initial owner permissions were not seeded';
  end if;
end
$onboarding_seed$;

reset role;
set local role anon;
do $anonymous_onboarding_denied$
begin
  begin
    perform * from public.request_company_onboarding(
      'anonymous-company', 'Anonymous LLC', 'Anonymous',
      'Anonymous Contact', 'anon@example.test', null
    );
    raise exception 'Anonymous user was allowed to request company onboarding';
  exception when insufficient_privilege then
    null;
  end;
end
$anonymous_onboarding_denied$;

rollback;
