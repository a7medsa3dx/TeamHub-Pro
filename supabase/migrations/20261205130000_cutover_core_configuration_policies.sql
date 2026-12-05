-- PROPOSAL ONLY: do not apply to live Supabase without separate explicit approval.
-- Stage 5A: first table-specific membership-role policy cutover.
-- This replaces legacy global profile-role predicates only on six configuration
-- tables whose live policy semantics were reviewed from pg_policies.
-- It does not complete the 192-policy cutover or authorize second-company onboarding.

begin;

-- Replace the global active-account predicate with the selected membership role.
-- This preserves the legacy employee/owner role set while making it tenant-specific.
do $active_membership$
declare
  v_table text;
  v_tables text[] := array[
    'ad_campaigns',
    'application_types',
    'attendance_deduction_settings',
    'daily_report_deduction_settings',
    'monthly_company_targets',
    'work_schedules'
  ];
begin
  foreach v_table in array v_tables loop
    execute format('drop policy if exists active_account_required on public.%I', v_table);
    execute format(
      'create policy active_account_required on public.%I as restrictive for all to authenticated '
      'using (teamhub_private.has_current_company_role(array[''employee'',''owner'']::text[])) '
      'with check (teamhub_private.has_current_company_role(array[''employee'',''owner'']::text[]))',
      v_table
    );
  end loop;
end
$active_membership$;

-- ad_campaigns: preserve employee access to open campaigns; only a selected
-- company owner may manage campaign rows in that company.
drop policy if exists "owner manages campaigns" on public.ad_campaigns;
create policy "owner manages campaigns" on public.ad_campaigns
  for all to authenticated
  using (teamhub_private.has_current_company_role(array['owner']::text[]))
  with check (teamhub_private.has_current_company_role(array['owner']::text[]));

-- application_types: preserve active-type visibility for employees; owner manages.
drop policy if exists "owner manages application types" on public.application_types;
create policy "owner manages application types" on public.application_types
  for all to authenticated
  using (teamhub_private.has_current_company_role(array['owner']::text[]))
  with check (teamhub_private.has_current_company_role(array['owner']::text[]));

-- Attendance deduction settings remain owner-readable only, as in the live policy.
drop policy if exists owner_read_attendance_deduction_settings on public.attendance_deduction_settings;
create policy owner_read_attendance_deduction_settings on public.attendance_deduction_settings
  for select to authenticated
  using (teamhub_private.has_current_company_role(array['owner']::text[]));

-- Daily-report deduction settings remain owner-managed only.
drop policy if exists "owner manages deduction settings" on public.daily_report_deduction_settings;
create policy "owner manages deduction settings" on public.daily_report_deduction_settings
  for all to authenticated
  using (teamhub_private.has_current_company_role(array['owner']::text[]))
  with check (teamhub_private.has_current_company_role(array['owner']::text[]));

-- Company targets remain readable to active employees and owners; only owners manage.
drop policy if exists "Owner manages company targets" on public.monthly_company_targets;
create policy "Owner manages company targets" on public.monthly_company_targets
  for all to authenticated
  using (teamhub_private.has_current_company_role(array['owner']::text[]))
  with check (teamhub_private.has_current_company_role(array['owner']::text[]));

-- Employees still read only their own schedule; company owners read/manage all
-- schedules for the currently selected company.
drop policy if exists "Owner manages schedules" on public.work_schedules;
create policy "Owner manages schedules" on public.work_schedules
  for all to authenticated
  using (teamhub_private.has_current_company_role(array['owner']::text[]))
  with check (teamhub_private.has_current_company_role(array['owner']::text[]));

drop policy if exists "Read own schedule or owner reads all" on public.work_schedules;
create policy "Read own schedule or owner reads all" on public.work_schedules
  for select to authenticated
  using (
    employee_id = (select auth.uid())
    or teamhub_private.has_current_company_role(array['owner']::text[])
  );

commit;
