-- PROPOSAL ONLY: authenticated company onboarding request.
-- Apply only after 001_tenant_core.proposed.sql in a disposable test database.
-- Never execute against production without explicit approval and a reviewed migration.

begin;

alter table public.companies
  add column contact_name text,
  add column contact_email text,
  add column contact_phone text;

create or replace function public.request_company_onboarding(
  p_slug text,
  p_legal_name text,
  p_display_name text,
  p_contact_name text,
  p_contact_email text,
  p_contact_phone text default null
)
returns table (
  company_id uuid,
  membership_id uuid,
  request_status text
)
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_actor uuid;
  v_company_id uuid;
  v_role_id uuid;
  v_membership_id uuid;
begin
  v_actor := (select auth.uid());
  if v_actor is null then
    raise exception using errcode = '28000', message = 'Authentication is required';
  end if;

  if p_slug is null
     or p_slug <> lower(btrim(p_slug))
     or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
     or length(p_slug) > 80 then
    raise exception using errcode = '22023', message = 'Company slug is invalid';
  end if;

  if p_legal_name is null or length(btrim(p_legal_name)) not between 2 and 180
     or p_display_name is null or length(btrim(p_display_name)) not between 2 and 100
     or p_contact_name is null or length(btrim(p_contact_name)) not between 2 and 100
     or p_contact_email is null
     or length(btrim(p_contact_email)) not between 5 and 254
     or position('@' in btrim(p_contact_email)) < 2 then
    raise exception using errcode = '22023', message = 'Company and contact details are incomplete or invalid';
  end if;

  if p_contact_phone is not null and length(btrim(p_contact_phone)) > 40 then
    raise exception using errcode = '22023', message = 'Contact phone is too long';
  end if;

  insert into public.companies(
    slug, legal_name, display_name, status, created_by,
    contact_name, contact_email, contact_phone
  ) values (
    btrim(p_slug), btrim(p_legal_name), btrim(p_display_name), 'pending', v_actor,
    btrim(p_contact_name), lower(btrim(p_contact_email)), nullif(btrim(p_contact_phone), '')
  )
  returning id into v_company_id;

  insert into public.company_roles(company_id, role_key, display_name, is_system_role)
  values (v_company_id, 'owner', 'Owner', true)
  returning id into v_role_id;

  insert into public.company_memberships(
    company_id, user_id, employee_code, role_id, status, joined_at
  ) values (
    v_company_id, v_actor, null, v_role_id, 'active', now()
  )
  returning id into v_membership_id;

  insert into public.role_permissions(company_id, role_id, permission_key, granted)
  values
    (v_company_id, v_role_id, 'members.read', true),
    (v_company_id, v_role_id, 'members.manage', true),
    (v_company_id, v_role_id, 'roles.read', true),
    (v_company_id, v_role_id, 'roles.manage', true),
    (v_company_id, v_role_id, 'departments.read', true),
    (v_company_id, v_role_id, 'departments.manage', true),
    (v_company_id, v_role_id, 'teams.read', true),
    (v_company_id, v_role_id, 'teams.manage', true),
    (v_company_id, v_role_id, 'projects.read', true),
    (v_company_id, v_role_id, 'projects.manage', true);

  return query select v_company_id, v_membership_id, 'pending'::text;
end;
$$;

revoke all on function public.request_company_onboarding(text, text, text, text, text, text)
  from public, anon;
grant execute on function public.request_company_onboarding(text, text, text, text, text, text)
  to authenticated;

commit;
