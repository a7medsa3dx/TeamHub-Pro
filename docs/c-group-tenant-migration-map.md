# C GROUP tenant backfill and migration mapping (draft)

**Status:** design-only. This is not executable SQL and has not been applied to Supabase.

## Core invariant

Create exactly one initial tenant for the existing C GROUP/TEAMHUB business. Every existing operational row must resolve to that company during the initial backfill. Preserve all existing UUIDs and auth identities. Do not create duplicate auth users or rewrite historical employee IDs.

The company membership model should separate a person's global identity (`profiles` / `auth.users`) from their company-specific employment record (`company_memberships`). Employee code uniqueness moves to `(company_id, employee_code)`; global username remains globally unique. Existing role `owner`/ `employee` is migrated into membership role assignments, not retained as the only authorization source.

## Table-by-table ownership mapping

| Existing table(s) | Tenant ownership/backfill rule | Migration treatment |
|---|---|---|
| `profiles` | Global person identity; existing company users receive membership in C GROUP | Keep IDs; move company-specific role, employee code, status, job/department and employment fields into membership where appropriate. Preserve global username uniqueness. |
| `company_settings` | Existing singleton row → C GROUP | Replace singleton assumption with company FK; preserve settings, location, timezone, hours and logo URLs. |
| `attendance_deduction_settings`, `daily_report_deduction_settings` | Existing singleton rows → C GROUP | Add company ownership and preserve all current values. |
| `app_settings` | Classify keys; company/business keys → C GROUP, truly global keys remain platform-scoped | Explicit key allowlist; do not duplicate secrets or global configuration. |
| `attendance` | Resolve `employee_id` through C GROUP membership | Preserve every row, timestamps, GPS coordinates, status, attendance type and breaks. |
| `employee_days_off`, `employee_leave_settings`, `employee_work_schedules`, `work_schedules`, `leave_requests`, `leaves` | Employee/reviewer/creator references map to C GROUP memberships | Preserve schedules, day-off history, leave rules, approvals and reviewer IDs. |
| `employee_employment_terms`, `employee_employment_acknowledgements`, `employee_employment_responses` | Employee and creator map to C GROUP; parent terms remain same-company | Preserve composite FK semantics and signature artifacts; do not flatten acknowledgement history. |
| `ad_campaigns`, `daily_reports`, `daily_report_customers`, `daily_report_customer_apps` | Campaign/report parent is C GROUP | Backfill parent first, then child rows; keep app type references valid. |
| `daily_report_deferrals`, `daily_report_exemptions` | Employee and creator map to C GROUP | Preserve approval/exemption history and deduplication rules. |
| `sales_transactions`, `employee_sale_requests`, `customer_sale_executions` | Employee/reviewer/creator and all referenced sale/customer rows are C GROUP | Preserve approvals, audit trail, amounts, commissions and links between request/execution/transaction. |
| `monthly_company_targets`, `monthly_employee_targets` | Company target → C GROUP; employee targets → C GROUP membership | Preserve month keys and employee assignment history; validate aggregate totals after backfill. |
| `master_customers`, `master_customer_apps` | Master customer data belongs to C GROUP initially | Keep IDs and identity-deduplication semantics. Later cross-company customer sharing must be a separate explicit feature, not implicit global reuse. |
| `employee_customers`, `employee_customer_apps` | Employee owner, campaign, report and master-customer links all resolve within C GROUP | Preserve source report links, snapshots, status and history. |
| `customer_assignments`, `customer_identity_conflicts` | All assigner/assignee/customer/conflict references must resolve within C GROUP | Preserve assignment ownership and conflict resolution audit; add tenant-safe composite FKs. |
| `employee_daily_notes`, `employee_note_audience`, `employee_note_reactions`, `employee_note_replies` | Note owner, audience users and reply authors map to C GROUP | Preserve visibility scope exactly; convert only explicit user-audience entries to membership IDs. |
| `employee_chat_messages`, `employee_chat_preferences`, `employee_chat_reactions` | Sender, thread participants and reactors belong to C GROUP | Preserve reply-thread composite integrity; future external messaging must use separate cross-company conversation tables. |
| `employee_push_subscriptions`, `employee_smart_messages`, `employee_smart_message_deliveries`, `manager_alerts` | User and recipient membership belongs to C GROUP | Preserve subscriptions/delivery state; later dispatch must filter by tenant and authorized recipient. |
| `employee_deductions`, `employee_deduction_notifications` | Employee and deduction parent belong to C GROUP | Preserve amounts, reasons, notification state and links. |
| `employee_task_settings`, `employee_task_settings_audit` | Employee, creator and changer map to C GROUP | Preserve settings and audit history. |
| `work_policy_releases`, `work_policy_articles`, `work_policy_proposals`, `work_policy_vote_rounds`, `work_policy_round_members`, `work_policy_votes`, `work_policy_acknowledgements` | All policy artifacts and participants belong to C GROUP | Backfill root release/proposal/round first; preserve votes, membership snapshots and acknowledgements. |
| `custom_sections`, `custom_fields`, `custom_records` | Existing custom data belongs to C GROUP | Preserve JSON payloads, field options, sort order and section relationships. |

## Derived views

Rebuild only after base-table ownership and RLS are complete:
- `campaign_summary`
- `master_app_summary`
- `master_customer_employee_apps`
- `monthly_company_sales_performance`
- `monthly_employee_sales_performance`
- `owner_customer_overview`

Each view must filter/derive tenant context from authorized membership, and be configured so querying it cannot bypass the intended tenant RLS boundary.

## Backfill order

1. Create C GROUP company record and immutable tenant identifier.
2. Create memberships for every existing profile; verify one active membership per current C GROUP employee and owner.
3. Populate role/permission assignments from current roles and actual RLS/business behavior.
4. Backfill singleton company settings and app settings using explicit classification.
5. Backfill root business entities: application types, campaigns, master customers, custom sections, policy releases, employment terms.
6. Backfill attendance/schedules/leaves/reports/sales/customer assignments and all dependent child tables.
7. Backfill notes, chat, reactions, notifications, deductions, policy votes and acknowledgements.
8. Rebuild tenant-safe constraints, indexes, triggers, routines and views.
9. Replace all RLS policies with membership-based policies; validate all operations as Super Admin, company manager, Team Leader, employee, inactive member, and non-member.
10. Update Edge Functions and Storage path/policies; verify no cross-tenant reads/writes.
11. Reconcile row counts, FK integrity, monetary aggregates, attendance totals, monthly targets, report totals, leave balances, note/chat counts and storage object access.

## Tenant-safety requirements

- Prefer composite keys/constraints such as `(company_id, id)` and child FKs that include `company_id`, so a valid UUID from another company cannot be linked accidentally.
- For every employee/user FK, validate that the referenced user has a membership in the same company.
- For creator/reviewer fields, decide whether inactive/former members remain valid historical actors; do not delete or invalidate history when membership ends.
- Keep global identity and company membership distinct. A person may belong to multiple companies without sharing their operational data.
- Super Admin platform access must not imply access to attendance, sales, customers, messages, performance or private reviews.
- Private manager evaluations remain private by default and require employee consent before public display.
- Never authorize from editable user metadata. Resolve permissions from trusted database membership/role/permission records.
- Do not rely on CORS, client-side company filters, hidden navigation or URL/path prefixes as tenant security.

## Required pre-migration reconciliation

Before any executable migration is authored, generate and review:
- Exact per-table row counts and null/duplicate checks.
- Exact FK/check/unique constraints and index definitions.
- Membership mapping for every existing profile (including disabled/former users).
- All routines and trigger dependency graph, especially SECURITY DEFINER routines.
- Edge Function source audit and API call matrix.
- Storage object counts and path inventory by bucket.
- Realtime publication membership.
- A rollback plan and tested restore point.

## Acceptance gates

- C GROUP users see exactly the same records and perform the same permitted workflows as before.
- A second test company sees none of C GROUP's private records, including via views, RPCs, Edge Functions, Storage, Realtime, exports and nested relations.
- Cross-company UUID substitution is rejected by database constraints and server authorization.
- Existing historical records, UUIDs, signatures, customer identities and calculations reconcile exactly.
- No production migration/deployment until the user explicitly approves the reviewed plan.
