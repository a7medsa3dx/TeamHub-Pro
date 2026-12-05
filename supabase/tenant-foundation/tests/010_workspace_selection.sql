-- Multi-company workspace picker tests. Disposable PostgreSQL only.
begin;

insert into auth.users(id) values
  ('ba000000-0000-0000-0000-00000000000a');

insert into public.profiles(id, username) values
  ('ba000000-0000-0000-0000-00000000000a', 'workspace.multi');

insert into public.companies(id, slug, legal_name, display_name, status) values
  ('ba111111-0000-0000-0000-00000000000a', 'workspace-company-a', 'Workspace A LLC', 'Workspace A', 'active'),
  ('ba222222-0000-0000-0000-00000000000a', 'workspace-company-b', 'Workspace B LLC', 'Workspace B', 'active');

insert into public.company_roles(id, company_id, role_key, display_name) values
  ('ba111111-1000-0000-0000-00000000000a', 'ba111111-0000-0000-0000-00000000000a', 'manager', 'Manager A'),
  ('ba222222-1000-0000-0000-00000000000a', 'ba222222-0000-0000-0000-00000000000a', 'staff', 'Staff B');

insert into public.company_memberships(
  id, company_id, user_id, employee_code, role_id, status, joined_at
) values
  ('ba111111-2000-0000-0000-00000000000a',
   'ba111111-0000-0000-0000-00000000000a',
   'ba000000-0000-0000-0000-00000000000a',
   'WORKSPACE001',
   'ba111111-1000-0000-0000-00000000000a',
   'active', now()),
  ('ba222222-2000-0000-0000-00000000000a',
   'ba222222-0000-0000-0000-00000000000a',
   'ba000000-0000-0000-0000-00000000000a',
   'WORKSPACE001',
   'ba222222-1000-0000-0000-00000000000a',
   'active', now());

set local role authenticated;
select set_config('request.jwt.claim.sub', 'ba000000-0000-0000-0000-00000000000a', true);

do $workspace_listing$
declare
  v_count integer;
  v_a integer;
  v_b integer;
  v_context jsonb;
begin
  select count(*) into v_count from public.get_my_company_workspaces();
  if v_count <> 2 then
    raise exception 'User with two active memberships must see exactly two workspaces';
  end if;

  select count(*) into v_a
  from public.get_my_company_workspaces()
  where company_id = 'ba111111-0000-0000-0000-00000000000a'
    and company_name = 'Workspace A'
    and role_key = 'manager';
  select count(*) into v_b
  from public.get_my_company_workspaces()
  where company_id = 'ba222222-0000-0000-0000-00000000000a'
    and company_name = 'Workspace B'
    and role_key = 'staff';
  if v_a <> 1 or v_b <> 1 then
    raise exception 'Workspace list omitted the correct company name or role';
  end if;

  v_context := public.get_my_company_controls_context(
    'ba222222-0000-0000-0000-00000000000a'
  );
  if v_context->>'companyId' <> 'ba222222-0000-0000-0000-00000000000a'
     or v_context->>'actorRole' <> 'staff' then
    raise exception 'Selected workspace context did not resolve the signed-in user role';
  end if;

  begin
    perform public.get_my_company_controls_context(
      'ba333333-0000-0000-0000-00000000000a'
    );
    raise exception 'A company without an active membership was accepted';
  exception when insufficient_privilege then
    null;
  end;

  if has_function_privilege('anon', 'public.get_my_company_workspaces()', 'EXECUTE') then
    raise exception 'Anonymous users must not list company workspaces';
  end if;
end
$workspace_listing$;

reset role;
update public.company_memberships
set status = 'suspended'
where id = 'ba222222-2000-0000-0000-00000000000a';

set local role authenticated;
do $suspended_membership$
begin
  if (select count(*) from public.get_my_company_workspaces()) <> 1 then
    raise exception 'Suspended memberships must disappear from the workspace picker';
  end if;
end
$suspended_membership$;

reset role;
update public.companies
set status = 'suspended'
where id = 'ba111111-0000-0000-0000-00000000000a';

set local role authenticated;
do $suspended_company$
begin
  if (select count(*) from public.get_my_company_workspaces()) <> 0 then
    raise exception 'Suspended companies must disappear from the workspace picker';
  end if;
end
$suspended_company$;

rollback;
