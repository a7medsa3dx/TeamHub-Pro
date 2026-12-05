-- Multi-company workspace picker tests. Disposable PostgreSQL only.
begin;

insert into auth.users(id) values
  ('ba000000-0000-0000-0000-00000000000a');

insert into public.profiles(id, username) values
  ('ba000000-0000-0000-0000-00000000000a', 'workspace.multi');

insert into public.company_memberships(
  id, company_id, user_id, employee_code, role_id, status, joined_at
) values
  ('ba111111-2000-0000-0000-00000000000a',
   'b1111111-0000-0000-0000-000000000001',
   'ba000000-0000-0000-0000-00000000000a',
   'WORKSPACE001',
   'b1111111-1000-0000-0000-000000000001',
   'active', now()),
  ('ba222222-2000-0000-0000-00000000000a',
   'b2222222-0000-0000-0000-000000000002',
   'ba000000-0000-0000-0000-00000000000a',
   'WORKSPACE001',
   'b2222222-1000-0000-0000-000000000002',
   'active', now());

set local role authenticated;
select set_config('request.jwt.claim.sub', 'ba000000-0000-0000-0000-00000000000a', true);

do $workspace_listing$
declare
  v_count integer;
  v_a integer;
  v_b integer;
begin
  select count(*) into v_count from public.get_my_company_workspaces();
  if v_count <> 2 then
    raise exception 'User with two active memberships must see exactly two workspaces';
  end if;

  select count(*) into v_a
  from public.get_my_company_workspaces()
  where company_id = 'b1111111-0000-0000-0000-000000000001'
    and company_name = 'Attendance A'
    and role_key = 'manager';
  select count(*) into v_b
  from public.get_my_company_workspaces()
  where company_id = 'b2222222-0000-0000-0000-000000000002'
    and company_name = 'Attendance B'
    and role_key = 'manager';
  if v_a <> 1 or v_b <> 1 then
    raise exception 'Workspace list omitted the correct company name or role';
  end if;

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
where id = 'b1111111-0000-0000-0000-000000000001';

set local role authenticated;
do $suspended_company$
begin
  if (select count(*) from public.get_my_company_workspaces()) <> 0 then
    raise exception 'Suspended companies must disappear from the workspace picker';
  end if;
end
$suspended_company$;

rollback;
