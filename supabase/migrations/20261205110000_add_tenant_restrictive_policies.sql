-- PROPOSAL ONLY: do not apply to live Supabase without separate explicit approval.
-- Stage 3: tenant isolation as RESTRICTIVE policies layered on top of the existing
-- policies. Existing permissive policies are not edited or removed, so a user can
-- only ever see/write rows that the old rules allowed AND that belong to one of the
-- user's active company memberships.
--
-- Behaviour with the single existing company: unchanged. Every active profile has
-- an active membership in it, and every row was backfilled/tagged by Stage 2.
-- Behaviour once a second company exists: rows of other companies are invisible
-- and unwritable through the data API, even if an old policy would have allowed it.
-- Service-role code (Edge Functions) bypasses RLS and still needs the explicit
-- membership checks described in docs/tenant-edge-function-auth-contract.md.

begin;

create or replace function public.my_company_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
set row_security = off
as $
  -- Fail closed for multi-company people until an explicit, server-validated
  -- selected-company context is implemented. Returning every membership here
  -- would silently mix two tenants in one browser session.
  with active_memberships as (
    select m.company_id
    from public.company_memberships m
    join public.companies c on c.id = m.company_id
    join public.profiles p on p.id = m.profile_id
    where m.profile_id = (select auth.uid())
      and m.status = 'active'
      and c.status = 'active'
      and p.active is true
  )
  select company_id
  from active_memberships
  where (select count(*) from active_memberships) = 1
$;

revoke all on function public.my_company_ids() from public, anon;
grant execute on function public.my_company_ids() to authenticated;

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
      'create policy tenant_isolation on public.%I as restrictive for all to authenticated '
      'using (company_id in (select public.my_company_ids())) '
      'with check (company_id in (select public.my_company_ids()))',
      v_table
    );

    -- Explicitly deny the anonymous API role even if a legacy permissive anon
    -- policy exists. Restrictive policies are OR-combined only within their
    -- policy class; this restrictive false predicate closes that path.
    execute format('drop policy if exists tenant_deny_anon on public.%I', v_table);
    execute format(
      'create policy tenant_deny_anon on public.%I as restrictive for all to anon '
      'using (false) with check (false)',
      v_table
    );
  end loop;
end
$policies$;

commit;
