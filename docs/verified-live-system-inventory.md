# Verified live-system inventory (read-only snapshot)

**Project:** `xksqddhhnrpmutkxjjaj`  
**Snapshot date:** 2026-12-05  
**Scope:** Catalog metadata and deployed Edge Function metadata/source headers queried read-only. No live objects were changed.

## Verified counts

| Object | Count |
|---|---:|
| Public base tables | 58 |
| Public views | 6 |
| Public routines | 64 |
| Public RLS policies | 192 |
| Storage RLS policies | 10 |
| Public triggers | 47 |
| Public foreign-key constraints | 94 |
| Public indexes | 150 |
| Storage buckets | 3 |
| Deployed Edge Functions | 7 |

Counts are catalog counts at snapshot time. Routine count includes overloaded signatures (the routine-name listing showed an overloaded `employee_sales_contribution`).

## Public base tables by domain

- **Identity and configuration:** `profiles`, `app_settings`, `company_settings`, `application_types`, `attendance_deduction_settings`, `daily_report_deduction_settings`.
- **Attendance, schedules, leave and employment:** `attendance`, `employee_days_off`, `employee_leave_settings`, `employee_work_schedules`, `work_schedules`, `leave_requests`, `leaves`, `employee_employment_terms`, `employee_employment_acknowledgements`, `employee_employment_responses`.
- **Sales, campaigns, reporting and targets:** `ad_campaigns`, `daily_reports`, `daily_report_customers`, `daily_report_customer_apps`, `daily_report_deferrals`, `daily_report_exemptions`, `sales_transactions`, `employee_sale_requests`, `customer_sale_executions`, `monthly_company_targets`, `monthly_employee_targets`.
- **Customers and assignments:** `master_customers`, `master_customer_apps`, `employee_customers`, `employee_customer_apps`, `customer_assignments`, `customer_identity_conflicts`.
- **Messaging, notes and notifications:** `employee_chat_messages`, `employee_chat_preferences`, `employee_chat_reactions`, `employee_daily_notes`, `employee_note_audience`, `employee_note_reactions`, `employee_note_replies`, `employee_push_subscriptions`, `employee_smart_messages`, `employee_smart_message_deliveries`, `manager_alerts`.
- **Deductions and task configuration:** `employee_deductions`, `employee_deduction_notifications`, `employee_task_settings`, `employee_task_settings_audit`.
- **Policy governance/voting:** `work_policy_releases`, `work_policy_articles`, `work_policy_proposals`, `work_policy_vote_rounds`, `work_policy_round_members`, `work_policy_votes`, `work_policy_acknowledgements`.
- **Custom data:** `custom_sections`, `custom_fields`, `custom_records`.

## Views

`campaign_summary`, `master_app_summary`, `master_customer_employee_apps`, `monthly_company_sales_performance`, `monthly_employee_sales_performance`, `owner_customer_overview`.

All six are derived/read models, not migration source-of-truth tables. Their definitions and security-invoker behavior must be reviewed and recreated after tenant scoping; views can bypass RLS unless deliberately configured.

## Relationship map (94 FK constraints)

The largest relationship hubs are:
- `profiles.id` is referenced by user-owned business rows including attendance, schedules, leave, reports, sales, customers, notes, deductions, employment terms, policy acknowledgements/votes, and chat senders.
- Customer graph: `master_customers` ↔ `master_customer_apps`; `employee_customers` ↔ `employee_customer_apps`; assignments and sale executions reference master customers; employee customer rows can reference campaign and source daily report.
- Reporting graph: `ad_campaigns` → `daily_reports` → `daily_report_customers` → `daily_report_customer_apps`.
- Sales graph: `employee_sale_requests`, `sales_transactions`, and `customer_sale_executions`.
- Notes graph: `employee_daily_notes` → audience/reactions/replies.
- Chat graph: `employee_chat_messages` self-references reply thread and references profile sender/employee; reactions reference messages.
- Work policy graph: releases → articles/proposals → vote rounds → members/votes; acknowledgements reference releases.
- Custom data graph: sections → fields/records.

The complete FK list should be re-exported as part of the migration test artifact. Special composite FKs exist for chat reply-thread consistency and employment-term acknowledgement/response integrity; preserve these semantics, not just individual columns.

## Important FK observations to resolve

- `profiles.id` references `auth.users.id`; this is the current authentication identity anchor.
- `employee_chat_reactions.user_id` and `employee_leave_settings.updated_by` reference `auth.users` directly in the catalog rather than `profiles`; confirm intended lifecycle and ensure tenant membership authorization still applies.
- `employee_employment_acknowledgements` and `employee_employment_responses` use composite references into `employee_employment_terms`. Keep composite integrity when redesigning.
- Chat replies have a composite self-FK tying `reply_to` to the same thread identifier. This is intentional data integrity and must survive any thread-to-company conversion.

## Tenant-boundary assessment

The live schema is single-company at this snapshot. No `company_id` or `tenant_id` columns were found in the existing public table inventory during the earlier architecture audit. The current model centers authorization on `profiles`, `is_owner()`, `is_active_employee()`, and employee/profile IDs. Therefore, adding a tenant column alone is not sufficient: every read/write policy, SECURITY DEFINER routine, view, trigger, Edge Function, Storage object path/policy, and Realtime subscription must derive and enforce company membership.

### Singleton/global configuration candidates

- `company_settings`: currently singleton (boolean primary key pattern observed in schema); convert to one row per company, with a stable company FK.
- `attendance_deduction_settings`, `daily_report_deduction_settings`: currently singleton-style policy/configuration tables; scope by company and preserve per-company overrides.
- `app_settings`: classify each key as platform-wide or company-scoped before migration. Do not blindly copy all keys into every tenant.

### Data requiring company ownership

All operational domains above must become company-scoped either directly or through a validated parent relationship. For security and query clarity, high-volume/root tables should carry explicit `company_id`; child tables should either carry it too (with composite tenant-safe FKs) or enforce company consistency through composite foreign keys to tenant-owned parents. A parent-only join is not enough if a child can be re-parented across tenants.

## Storage

| Bucket | Public | Limit | Current purpose inferred from name/policies |
|---|---|---:|---|
| `company-media` | Yes | 4 MiB | Branding/profile images |
| `employee-chat-files` | No | 15 MiB | Chat attachments |
| `employee-signatures` | No | Unspecified | Employment signatures |

Storage object authorization currently includes owner/self folder checks and an active-account restrictive policy. Multi-tenant paths should become company-aware (e.g. company and user segments), with authorization based on membership and resource visibility, not path strings alone. Keep signatures private.

## Deployed Edge Functions (metadata snapshot)

| Function | Version | verify_jwt |
|---|---:|---|
| `admin-create-employee` | 3 | false |
| `admin-reset-employee-password` | 3 | false |
| `employee-account-update` | 4 | false |
| `employee-login` | 7 | false |
| `employee-attendance` | 17 | false |
| `push-dispatch` | 2 | false |
| `send-chat-push` | 3 | true |

All seven functions were retrieved read-only for source inspection during this review. Three account-management functions and login/attendance use custom authentication paths and must be audited for explicit caller authorization, tenant context, membership state, and disabled-user behavior. `verify_jwt=false` is not itself an authorization check. Push endpoints require recipient and company isolation. The two push functions have wildcard or constrained CORS behavior; CORS is not an authorization boundary.

## RLS and privileged-code implications

- 192 policies cover the 58 public tables. A restrictive `active_account_required` policy appears across operational tables and is currently expressed in terms of active employee / owner, not company membership.
- 64 public routines include many `SECURITY DEFINER` functions. Prioritize review of ownership checks, customer assignment/sales operations, attendance, deductions, notes visibility, messaging, and voting. A SECURITY DEFINER routine must validate the active company membership and tenant ownership internally.
- 47 triggers include business-rule and cross-table synchronization/notification logic. Trigger functions must preserve tenant IDs and reject cross-company references.
- 6 views need tenant-aware definitions and explicit RLS-safe behavior.

## Verification gaps before executable migration

1. Export full table DDL and exact constraint definitions, including check/unique/exclusion constraints and column-level defaults.
2. Review all 64 routine bodies, signatures, grants and search_path settings; the count alone is not a security audit.
3. Review all 47 trigger definitions and dependency order.
4. Capture all policy expressions and table RLS/force-RLS flags in a machine-readable artifact.
5. Inspect Edge Function source line-by-line and enumerate secrets/env vars, auth flow and database calls.
6. Inventory Realtime publications and Storage object counts/paths; neither is covered by table FK metadata.
7. Profile row counts and orphan/integrity checks before defining backfill batches.
8. Validate all existing IDs and preserve auth.users/profile identities during company membership conversion.

**Status:** verified catalog snapshot, not a complete executable migration specification. No production schema, data, policies, functions, buckets, or deployments were modified.
