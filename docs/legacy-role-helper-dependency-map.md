# Legacy role-helper dependency map

Status: read-only production function inventory. No live function was changed.
Project: `xksqddhhnrpmutkxjjaj`

## Why changing a helper alone is unsafe

The live `is_owner()`, `is_active_employee()` and `is_primary_owner()` helpers are used by both RLS policies and database functions/triggers. Updating one helper would therefore change more than table access: it can change SECURITY DEFINER RPC behavior and trigger side effects. Each caller must be checked for company_id propagation, referenced-row validation and service-role behavior before a helper is replaced.

## Functions found referencing the legacy helpers

Read-only catalog inspection found these 19 public functions:

| Function | Current purpose / tenant migration concern |
|---|---|
| `add_customer_to_master` | Owner RPC; customer/master lookup and merge must be scoped to one company |
| `admin_add_employee_deduction` | Primary-owner RPC; employee target and deduction row need same-company membership |
| `alert_on_assignment_result` | Trigger; manager alert must inherit source company_id |
| `alert_on_daily_report` | Trigger; report notification must inherit report company_id |
| `approve_employee_sale_request` | Owner RPC; request, customer, execution and sales transaction must all belong to selected company |
| `assign_customers` | Owner RPC; customer, application types, assignment and target employee membership must align |
| `can_see_note` | SECURITY DEFINER visibility helper; note audience and owner visibility must be company-scoped |
| `customer_assignments_before_update` | Trigger; uses owner status to decide which fields employees may change |
| `daily_reports_before_write` | Trigger; campaign and report eligibility must be same-company |
| `employee_customers_before_write` | Trigger; customer registration, source report, campaign and master-customer synchronization need tenant propagation |
| `employee_sales_contribution` | Employee RPC; both employee and company sales totals must use selected company |
| `get_monthly_commissions` | Owner RPC; targets, employee settings and sales must be selected-company data |
| `mark_employee_deduction_notification_seen` | Employee RPC; own notification and active membership must be validated |
| `notify_missing_checkout` | Employee RPC; attendance, schedule and manager alert must use the same company settings |
| `set_deduction_policy_settings` | Owner RPC; singleton deduction settings must move to tenant settings |
| `set_employee_task_setting` | Primary-owner RPC; target employee must be a member of the selected company |
| `set_my_avatar_url` | Self-service RPC; global identity image update must not be confused with company membership |
| `start_work_policy_vote` | Owner RPC; proposal, release, vote round and members must all be in the same company |
| `team_sales_overview` | Owner RPC; profile, employee target and sales joins must be membership-scoped |

## Verified legacy helper semantics

- `public.is_owner()` checks the global `profiles.role='owner'` and global `profiles.active=true`.
- `public.is_active_employee()` checks the global `profiles.role='employee'` and global `profiles.active=true`.
- `public.is_primary_owner()` compares `auth.uid()` with one hard-coded UUID.

The new Stage 3 draft adds `teamhub_private.has_current_company_role(text[])`, which resolves the authenticated session's selected company and checks the matching active membership role. Its scratch tests deliberately create mismatches between global profile role and company membership role to prove that the new helper follows the membership.

This helper is only a foundation. The legacy functions and 192 policies are not yet switched to it.

## First policy cutover slice

The branch now drafts a table-specific policy replacement for six configuration tables: `ad_campaigns`, `application_types`, `attendance_deduction_settings`, `daily_report_deduction_settings`, `monthly_company_targets`, and `work_schedules`. Their restrictive active-account gates and owner policies now use `teamhub_private.has_current_company_role(text[])` in the draft. Existing open-campaign, active-application-type, company-target read and own-schedule rules are retained. The PGlite scratch test includes opposite global-profile/membership-role combinations to catch regression.

A second cutover draft `20261205140000` extends membership-role checks to `attendance`, `monthly_employee_targets`, `employee_leave_settings`, `employee_days_off`, `employee_deductions`, `employee_deduction_notifications`, and `employee_work_schedules`. It preserves employee self-read predicates and the employee's own deduction-notification update rule.

Together these drafts cover 13 tables. The remaining policy and function callers in this document are still legacy and remain a release blocker.

## Required migration treatment

1. Review full function source and trigger attachment for each caller, including every SECURITY DEFINER function.
2. Add company_id filters and same-company checks to every privileged read/write.
3. Ensure trigger-generated rows inherit the trusted source row's company_id; do not rely on browser-provided values.
4. For RPCs, validate `auth.uid()`, live Auth session, active profile, selected company and active membership before any service-role or SECURITY DEFINER mutation.
5. Keep truly global person-identity operations separate from company-scoped employee administration.
6. Replace the hard-coded primary-owner behavior with an explicitly approved platform-vs-company permission model.
7. Test each function with global role / membership role mismatches and with cross-company UUID substitution.

Do not replace the legacy helpers globally until this caller-by-caller work and the policy cutover are complete.
