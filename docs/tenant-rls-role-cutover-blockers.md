# Tenant RLS hardening — role-cutover blockers

Status: design and read-only production policy audit. This is not authorization to apply SQL or onboard another company.
Project: `xksqddhhnrpmutkxjjaj`
Working branch: `feat/platform-expansion-hardening`

## Important distinction

Migration `20261205110000_add_tenant_restrictive_policies.sql` is a **row-company boundary**, not the final role-authorization cutover.

It ensures a request can only read or mutate rows belonging to the one company selected for its authenticated Supabase session. It also applies to `anon`, so a legacy permissive anon policy cannot OR-open a tenant row.

It deliberately retains the old permissive policies. That is useful for a staged boundary but it means the old global role semantics remain in force inside the selected company. Therefore this migration alone must **not** be deployed as the complete multi-company authorization model and must **not** be used to onboard a second company.

## Verified production policy facts (read-only catalog)

The live `pg_policies` inventory contains 192 policies. The policy-expression classification found:

- 124 policies reference `is_owner()`.
- 3 policies reference `is_primary_owner()`.
- 61 policies reference `is_active_employee()` (overlapping policy classes; these counts are not additive).
- 3 policies have unconditional `true` predicates: `app_settings`, `company_settings`, and `monthly_company_targets`.

The live function definitions show:

- `is_owner()` reads `profiles.role = 'owner'` and global `profiles.active = true`.
- `is_active_employee()` reads `profiles.role = 'employee'` and global `profiles.active = true`.
- `is_primary_owner()` compares `auth.uid()` to one hard-coded UUID.

These are legacy single-company assumptions. In the target model, company role and employee status are stored in `company_memberships`, while `profiles` is a global person identity.

## Security consequence

A person may eventually be an owner in Company A and an employee in Company B. If the old `is_owner()` policy remains, selecting Company B still leaves the global profile role as `owner`; the tenant boundary confines the rows to Company B but the old policy can still grant owner-level access to those Company B rows.

Likewise, `is_primary_owner()` is a platform-global hard-coded privilege and must not be mistaken for a company owner role.

The global `profiles` table also has owner-wide legacy read/manage policies. It is not in the 53-table tenant ownership list and needs its own person-identity/member-visibility policy design. The singleton `company_settings` must transition to `company_settings_v2` before multiple companies can use separate settings. The unconditional `app_settings` and `monthly_company_targets` policies need explicit global-versus-tenant classification.

The branch now includes `teamhub_private.has_current_company_role(text[])` as the selected-company role primitive. A first table-specific cutover draft (`20261205130000`) replaces legacy global role checks on six core configuration tables: `ad_campaigns`, `application_types`, `attendance_deduction_settings`, `daily_report_deduction_settings`, `monthly_company_targets`, and `work_schedules`. A second draft (`20261205140000`) covers seven workforce tables: `attendance`, `monthly_employee_targets`, `employee_leave_settings`, `employee_days_off`, `employee_deductions`, `employee_deduction_notifications`, and `employee_work_schedules`. They preserve open/active read rules, owner management, employee self-read, and the employee's own deduction-notification update. The disposable PostgreSQL test deliberately makes a global profile say `owner` while the Company B membership says `employee`, and the inverse for Company A; these six table policies follow the membership. The other legacy policy definitions and RPC/trigger callers remain unchanged.

## Required role-cutover work

Before second-company onboarding:

1. Capture the exact current definitions for all 192 policies and the functions/RPCs called from their predicates.
2. For every tenant table, replace legacy global role checks with membership-role checks scoped to `teamhub_private.current_company_id()`.
3. Preserve employee self-service and workflow predicates (own attendance, own reports, assignments, notes, chat, leave, employment terms, policy votes) while validating all referenced parent rows are in the same company.
4. Replace the hard-coded primary-owner policy with an explicitly designed platform-level permission that cannot grant company-wide data access by accident.
5. Design `profiles` as a global identity: self access plus only the minimum fields visible to people sharing a company; company admins manage membership records, not another person's global identity or global active status.
6. Move all company-specific settings and target data behind the selected company.
7. Test role mismatches explicitly: global legacy role owner + company membership employee, and global legacy role employee + company membership owner.
8. Verify every SELECT/INSERT/UPDATE/DELETE policy, including UPDATE's SELECT path and both USING/WITH CHECK.
9. Only then remove the legacy permissive role policies in a coordinated migration.

## Session-scoped company selection

The current RLS boundary uses the signed JWT `session_id`, checks that it still exists in `auth.sessions`, and stores selection in a private table inaccessible to client roles. A single active membership is selected automatically for compatibility. More than one active membership requires the authenticated `set_current_company(company_id)` RPC, which checks the live profile, company and membership. Client-supplied filters, metadata or a bare company UUID do not establish authority.

The private context lookup is in the non-exposed `teamhub_private` schema. The public RPC is an intentional authenticated endpoint with explicit membership checks.

## Release gate

- [ ] All 192 policies have a documented replacement or explicit global classification.
- [ ] No policy uses global `profiles.role` to authorize company operations.
- [ ] No hard-coded platform owner UUID grants company-level access.
- [ ] `profiles` visibility is tenant-aware without duplicating global person identities.
- [ ] `company_settings_v2` is used for all company-specific settings.
- [ ] The two role-mismatch negative tests pass.
- [ ] All seven service-role Edge Functions enforce selected company membership independently of RLS.
- [ ] Views, triggers, Realtime and Storage have passed cross-company tests.
- [ ] Existing single-company business rules and account statuses are unchanged.

No production policy, function, table, row, Edge Function or deployment was changed during this review.
