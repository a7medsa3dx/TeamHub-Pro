-- PROPOSAL ONLY: do not apply to live Supabase without separate explicit approval.
-- Stage 5B: membership-role cutover for attendance, employee targets, workforce
-- settings and employee self-service rows. Self-owned row predicates are preserved.

begin;

do $active_membership$
declare
  v_table text;
  v_tables text[] := array[
    'attendance',
    'monthly_employee_targets',
    'employee_leave_settings',
    'employee_days_off',
    'employee_deductions',
    'employee_deduction_notifications',
    'employee_work_schedules'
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

-- Attendance: employee reads own attendance; selected-company owner manages all.
drop policy if exists "Owner manages attendance" on public.attendance;
create policy "Owner manages attendance" on public.attendance
  for all to authenticated
  using (teamhub_private.has_current_company_role(array['owner']::text[]))
  with check (teamhub_private.has_current_company_role(array['owner']::text[]));

drop policy if exists "Read own attendance or owner reads all" on public.attendance;
create policy "Read own attendance or owner reads all" on public.attendance
  for select to authenticated
  using (
    employee_id = (select auth.uid())
    or teamhub_private.has_current_company_role(array['owner']::text[])
  );

-- Monthly employee targets: preserve employee self-read; owner manages target rows.
drop policy if exists "Owner manages employee targets" on public.monthly_employee_targets;
create policy "Owner manages employee targets" on public.monthly_employee_targets
  for all to authenticated
  using (teamhub_private.has_current_company_role(array['owner']::text[]))
  with check (teamhub_private.has_current_company_role(array['owner']::text[]));

drop policy if exists "Employee reads own target" on public.monthly_employee_targets;
create policy "Employee reads own target" on public.monthly_employee_targets
  for select to authenticated
  using (employee_id = (select auth.uid()));

-- Employee leave settings are owner-managed only, preserving current policy scope.
drop policy if exists "Owner manages employee leave settings" on public.employee_leave_settings;
create policy "Owner manages employee leave settings" on public.employee_leave_settings
  for all to authenticated
  using (teamhub_private.has_current_company_role(array['owner']::text[]))
  with check (teamhub_private.has_current_company_role(array['owner']::text[]));

-- Days off: employee self-read; owner manages company rows.
drop policy if exists "Owner manages employee days off" on public.employee_days_off;
create policy "Owner manages employee days off" on public.employee_days_off
  for all to authenticated
  using (teamhub_private.has_current_company_role(array['owner']::text[]))
  with check (teamhub_private.has_current_company_role(array['owner']::text[]));

drop policy if exists "Employee reads own days off" on public.employee_days_off;
create policy "Employee reads own days off" on public.employee_days_off
  for select to authenticated
  using (employee_id = (select auth.uid()));

-- Deductions: employee self-read; owner manages and can read all in the selected company.
drop policy if exists "Owner manages employee deductions" on public.employee_deductions;
create policy "Owner manages employee deductions" on public.employee_deductions
  for all to authenticated
  using (teamhub_private.has_current_company_role(array['owner']::text[]))
  with check (teamhub_private.has_current_company_role(array['owner']::text[]));

drop policy if exists employee_read_own_deductions on public.employee_deductions;
create policy employee_read_own_deductions on public.employee_deductions
  for select to authenticated
  using (
    employee_id = (select auth.uid())
    or teamhub_private.has_current_company_role(array['owner']::text[])
  );

-- Deduction notifications: keep employee self-update; owner can read all selected-company rows.
drop policy if exists employee_read_own_deduction_notifications on public.employee_deduction_notifications;
create policy employee_read_own_deduction_notifications on public.employee_deduction_notifications
  for select to authenticated
  using (
    employee_id = (select auth.uid())
    or teamhub_private.has_current_company_role(array['owner']::text[])
  );

-- Employee work schedules: employee self-read; owner manages company schedules.
drop policy if exists "Owner manages employee schedules" on public.employee_work_schedules;
create policy "Owner manages employee schedules" on public.employee_work_schedules
  for all to authenticated
  using (teamhub_private.has_current_company_role(array['owner']::text[]))
  with check (teamhub_private.has_current_company_role(array['owner']::text[]));

drop policy if exists "Read own schedule or owner reads all" on public.employee_work_schedules;
create policy "Read own schedule or owner reads all" on public.employee_work_schedules
  for select to authenticated
  using (
    employee_id = (select auth.uid())
    or teamhub_private.has_current_company_role(array['owner']::text[])
  );

commit;
