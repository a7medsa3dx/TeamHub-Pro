-- PROPOSAL ONLY: do not apply to live Supabase without separate explicit approval.
-- Stage 3: restrictive tenant isolation for the 53 company-owned operational tables.
--
-- IMPORTANT: a person with memberships in multiple companies must see only the
-- company selected for the current Supabase Auth session. Returning every active
-- membership here would silently expose all of that person's companies together.
-- A single-membership account keeps backward compatibility without a selector.
--
-- Session selection is stored server-side, keyed by the signed JWT session_id.
-- The browser cannot write the private context table or choose a company by
-- changing a client-side filter. set_current_company() validates membership.
-- Existing permissive policies are intentionally retained and ANDed with this
-- restrictive row-company boundary. The policy applies to anon as well, so legacy
-- anon permissive policies cannot bypass the company boundary.
--
-- RELEASE BLOCKER: this does NOT replace legacy global is_owner()/is_primary_owner()
-- policy semantics. It confines rows to one company, but old global owner predicates
-- may still overgrant owner actions inside that selected company. Do not onboard a
-- second company or treat this as final authorization until all 192 legacy policies
-- have membership-role replacements (see docs/tenant-rls-role-cutover-blockers.md).
-- Service-role Edge Functions bypass RLS and still require explicit checks.

begin;

create schema if not exists teamhub_private;
revoke all on schema teamhub_private from public, anon, authenticated;

create table if not exists teamhub_private.company_session_contexts (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  selected_at timestamptz not null default now()
);
alter table teamhub_private.company_session_contexts enable row level security;
revoke all on teamhub_private.company_session_contexts from public, anon, authenticated;

create or replace function teamhub_private.current_company_id()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
set row_security = off
as $function$
declare
  v_profile_id uuid := (select auth.uid());
  v_session_text text := (select auth.jwt() ->> 'session_id');
  v_session_id uuid;
  v_company_id uuid;
  v_context_exists boolean := false;
  v_membership_count integer;
begin
  if v_profile_id is null then
    return null;
  end if;

  if v_session_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_session_id := v_session_text::uuid;
  end if;

  if v_session_id is null or not exists (
    select 1 from auth.sessions s
    where s.id = v_session_id and s.user_id = v_profile_id
  ) then
    return null;
  end if;

  if v_session_id is not null then
    select true, x.company_id
      into v_context_exists, v_company_id
    from teamhub_private.company_session_contexts x
    where x.session_id = v_session_id
      and x.profile_id = v_profile_id;

    if v_context_exists then
      if exists (
        select 1
        from public.company_memberships m
        join public.companies c on c.id = m.company_id
        join public.profiles p on p.id = m.profile_id
        where m.profile_id = v_profile_id
          and m.company_id = v_company_id
          and m.status = 'active'
          and c.status = 'active'
          and p.active is true
      ) then
        return v_company_id;
      end if;
      return null;
    end if;
  end if;

  -- Backward compatibility: auto-select only when exactly one active
  -- membership exists. Multi-company users must call set_current_company().
  select count(*), min(m.company_id::text)::uuid
    into v_membership_count, v_company_id
  from public.company_memberships m
  join public.companies c on c.id = m.company_id
  join public.profiles p on p.id = m.profile_id
  where m.profile_id = v_profile_id
    and m.status = 'active'
    and c.status = 'active'
    and p.active is true;

  if v_membership_count = 1 then
    return v_company_id;
  end if;

  return null;
end
$function$;

create or replace function teamhub_private.has_current_company_role(p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
set row_security = off
as $function$
  select exists (
    select 1
    from public.company_memberships m
    join public.companies c on c.id = m.company_id
    join public.profiles p on p.id = m.profile_id
    where m.profile_id = (select auth.uid())
      and m.company_id = (select teamhub_private.current_company_id())
      and m.status = 'active'
      and c.status = 'active'
      and p.active is true
      and m.role = any(coalesce(p_roles, array[]::text[]))
  )
$function$;

create or replace function public.set_current_company(p_company_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
set row_security = off
as $function$
declare
  v_profile_id uuid := (select auth.uid());
  v_session_text text := (select auth.jwt() ->> 'session_id');
  v_session_id uuid;
begin
  if v_profile_id is null then
    raise exception 'Authentication required';
  end if;

  if v_session_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'A valid authenticated session is required';
  end if;
  v_session_id := v_session_text::uuid;

  if not exists (
    select 1 from auth.sessions s
    where s.id = v_session_id and s.user_id = v_profile_id
  ) then
    raise exception 'The authenticated session is no longer active';
  end if;

  if not exists (
    select 1
    from public.company_memberships m
    join public.companies c on c.id = m.company_id
    join public.profiles p on p.id = m.profile_id
    where m.profile_id = v_profile_id
      and m.company_id = p_company_id
      and m.status = 'active'
      and c.status = 'active'
      and p.active is true
  ) then
    raise exception 'Active membership in the selected company is required';
  end if;

  insert into teamhub_private.company_session_contexts(session_id, profile_id, company_id, selected_at)
  values (v_session_id, v_profile_id, p_company_id, now())
  on conflict (session_id) do update
    set profile_id = excluded.profile_id,
        company_id = excluded.company_id,
        selected_at = excluded.selected_at;

  return p_company_id;
end
$function$;

revoke all on function teamhub_private.current_company_id() from public;
revoke all on function public.set_current_company(uuid) from public, anon;
grant usage on schema teamhub_private to anon, authenticated;
grant execute on function teamhub_private.current_company_id() to anon, authenticated;
revoke all on function teamhub_private.has_current_company_role(text[]) from public, anon;
grant execute on function teamhub_private.has_current_company_role(text[]) to authenticated;
grant execute on function public.set_current_company(uuid) to authenticated;

-- A user may inspect their own memberships across companies to choose a tenant.
-- Admins may inspect other members only in the currently selected company.
drop policy if exists company_memberships_selected_context on public.company_memberships;
create policy company_memberships_selected_context
  on public.company_memberships as restrictive
  for select to authenticated
  using (
    profile_id = (select auth.uid())
    or company_id = (select teamhub_private.current_company_id())
  );

-- Foundation settings and company metadata also need the selected session context.
-- Membership lists remain readable across a user's own memberships for the selector,
-- but company settings and company mutations are confined to the selected tenant.
drop policy if exists companies_selected_context_update on public.companies;
create policy companies_selected_context_update
  on public.companies as restrictive
  for update to authenticated
  using (id = (select teamhub_private.current_company_id()))
  with check (id = (select teamhub_private.current_company_id()));

drop policy if exists company_settings_v2_selected_context on public.company_settings_v2;
create policy company_settings_v2_selected_context
  on public.company_settings_v2 as restrictive
  for all to authenticated
  using (company_id = (select teamhub_private.current_company_id()))
  with check (company_id = (select teamhub_private.current_company_id()));

do $policies$
declare
  v_table text;
  v_tables text[] := array[
    'ad_campaigns',
    'application_types',
    'attendance',
    'attendance_deduction_settings',
    'custom_fields',
    'custom_records',
    'custom_sections',
    'customer_assignments',
    'customer_identity_conflicts',
    'customer_sale_executions',
    'daily_report_customer_apps',
    'daily_report_customers',
    'daily_report_deduction_settings',
    'daily_report_deferrals',
    'daily_report_exemptions',
    'daily_reports',
    'employee_chat_messages',
    'employee_chat_reactions',
    'employee_customer_apps',
    'employee_customers',
    'employee_daily_notes',
    'employee_days_off',
    'employee_deduction_notifications',
    'employee_deductions',
    'employee_employment_acknowledgements',
    'employee_employment_responses',
    'employee_employment_terms',
    'employee_leave_settings',
    'employee_note_audience',
    'employee_note_reactions',
    'employee_note_replies',
    'employee_sale_requests',
    'employee_smart_message_deliveries',
    'employee_smart_messages',
    'employee_task_settings',
    'employee_task_settings_audit',
    'employee_work_schedules',
    'leave_requests',
    'leaves',
    'manager_alerts',
    'master_customer_apps',
    'master_customers',
    'monthly_company_targets',
    'monthly_employee_targets',
    'sales_transactions',
    'work_policy_acknowledgements',
    'work_policy_articles',
    'work_policy_proposals',
    'work_policy_releases',
    'work_policy_round_members',
    'work_policy_vote_rounds',
    'work_policy_votes',
    'work_schedules'
  ];
begin
  foreach v_table in array v_tables loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('drop policy if exists tenant_isolation on public.%I', v_table);
    execute format(
      'create policy tenant_isolation on public.%I as restrictive for all to anon, authenticated '
      'using (company_id = (select teamhub_private.current_company_id())) '
      'with check (company_id = (select teamhub_private.current_company_id()))',
      v_table
    );
  end loop;
end
$policies$;

commit;
