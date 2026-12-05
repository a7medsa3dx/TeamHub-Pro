-- Structural contract checks for 001_tenant_core.proposed.sql.
-- Run only after applying the proposal to an isolated Supabase staging database.
-- Requires the Supabase roles (anon, authenticated) and pgTAP is not required.

begin;

do $tenant_contract$
declare
  tbl text;
  rel record;
  fn record;
  def text;
begin
  foreach tbl in array array[
    'companies','company_roles','company_memberships','role_permissions',
    'departments','teams','projects'
  ] loop
    select c.relrowsecurity into rel
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = tbl and c.relkind = 'r';

    if not found then
      raise exception 'Missing tenant foundation table: public.%', tbl;
    end if;
    if rel.relrowsecurity is distinct from true then
      raise exception 'RLS is not enabled on public.%', tbl;
    end if;
    if has_table_privilege('anon', format('public.%I', tbl), 'SELECT') then
      raise exception 'anon unexpectedly has SELECT on public.%', tbl;
    end if;
    if has_table_privilege('authenticated', format('public.%I', tbl), 'INSERT')
       or has_table_privilege('authenticated', format('public.%I', tbl), 'UPDATE')
       or has_table_privilege('authenticated', format('public.%I', tbl), 'DELETE') then
      raise exception 'authenticated unexpectedly has client write access on public.%', tbl;
    end if;
    if not has_table_privilege('authenticated', format('public.%I', tbl), 'SELECT') then
      raise exception 'authenticated is missing SELECT on public.%', tbl;
    end if;
  end loop;

  select pg_get_constraintdef(c.oid) into def
  from pg_constraint c
  join pg_class t on t.oid = c.conrelid
  join pg_namespace n on n.oid = t.relnamespace
  where n.nspname = 'public'
    and t.relname = 'company_memberships'
    and c.contype = 'u'
    and pg_get_constraintdef(c.oid) like 'UNIQUE (company_id, employee_code)%';

  if def is null then
    raise exception 'Missing per-company employee_code uniqueness';
  end if;

  if not exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'company_memberships'
      and c.contype = 'f'
      and pg_get_constraintdef(c.oid) like '%(company_id, role_id)%'
  ) then
    raise exception 'Membership role foreign key is not company-scoped';
  end if;

  if not exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'company_memberships'
      and c.contype = 'f'
      and pg_get_constraintdef(c.oid) like '%(company_id, department_id, team_id)%'
  ) then
    raise exception 'Membership team/department foreign key is not company-scoped';
  end if;

  select p.prosecdef, p.proconfig into fn
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private'
    and p.proname = 'has_company_permission'
    and pg_get_function_identity_arguments(p.oid) = 'p_company_id uuid, p_permission_key text';

  if not found or fn.prosecdef is distinct from true then
    raise exception 'Permission helper missing or not SECURITY DEFINER';
  end if;
  if not coalesce(array_to_string(fn.proconfig, ','), '') like '%search_path=pg_catalog%' then
    raise exception 'Permission helper must pin search_path to pg_catalog';
  end if;
  if has_function_privilege('anon', 'private.has_company_permission(uuid,text)', 'EXECUTE') then
    raise exception 'anon unexpectedly can execute private permission helper';
  end if;
  if not has_function_privilege('authenticated', 'private.has_company_permission(uuid,text)', 'EXECUTE') then
    raise exception 'authenticated cannot execute permission helper required by RLS';
  end if;
end
$tenant_contract$;

rollback;
