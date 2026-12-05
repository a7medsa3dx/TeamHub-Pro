-- PROPOSAL ONLY: list workspaces belonging to the authenticated user.
-- Apply after 001-010 in a disposable database. Never run against production without approval.

begin;

create or replace function public.get_my_company_workspaces()
returns table (
  company_id uuid,
  company_slug text,
  company_name text,
  membership_id uuid,
  role_key text,
  team_id uuid
)
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select
    c.id,
    c.slug,
    c.display_name,
    m.id,
    r.role_key,
    m.team_id
  from public.company_memberships m
  join public.companies c
    on c.id = m.company_id
   and c.status = 'active'
  join public.company_roles r
    on r.company_id = m.company_id
   and r.id = m.role_id
  where m.user_id = (select auth.uid())
    and m.status = 'active'
  order by c.display_name, c.slug;
$$;

revoke all on function public.get_my_company_workspaces() from public, anon;
grant execute on function public.get_my_company_workspaces() to authenticated;

commit;
