# TEAMHUB PRO — Legacy Frontend Tenant Cutover

Status: inventory and query-policy groundwork only. The production frontend is **not** tenant-enabled by this document.

## Safety gate

- Do not add `company_id` filters to the live legacy frontend until the tenant schema, active-company resolver, RLS policies, and Edge Function contracts have been verified together.
- Do not enable the company-session bridge in `index.html` while any tenant-owned resource is still queried without a validated company context.
- `applyFrontendResourcePolicy()` is a fail-closed query-construction helper. It is not authorization. RLS and trusted server-side checks must independently enforce tenant membership.
- Global identity (`profiles`) must not be treated as globally readable employee data. Access must be explicitly approved per call and backed by membership-aware policies.
- `company_settings` remains a legacy singleton and must be migrated to company-owned workspace settings before multi-company cutover.
- Storage buckets require dedicated path and policy design; they are not supported by the generic table query policy.

## Verified legacy callsite inventory

The static inventory currently records 268 table calls, 9 RPC calls, and 14 Edge Function invocations in `index.html`. Counts are code inventory only; they do not indicate tenant readiness.

### People, attendance, and leave

| Resource | Observed callsites | Required migration treatment |
|---|---:|---|
| `attendance` | 7 | Tenant scope every query and mutation; retain employee/date filters; validate attendance Edge Function company membership server-side |
| `employee_days_off` | 8 | Tenant scope list, insert, delete, and employee self-service reads; preserve employee ownership checks |
| `employee_work_schedules` | observed in attendance flows | Tenant-owned schedule rows; verify manager vs employee read permissions |
| `profiles` | 29 | Global identity only; employee directory and manager lists must be joined/filtered through active company memberships and role policy |

### Reports, sales, and customer records

| Resource | Observed callsites | Required migration treatment |
|---|---:|---|
| `daily_reports` | 8 | Tenant scope all list/detail/insert/update paths; enforce report ownership and manager scope server-side |
| `sales_transactions` | 7 | Tenant scope all reads/writes; verify employee ownership and manager permission |
| `employee_customers` | 16 | Tenant scope every query, mutation, merge, and deduplication workflow; customer identity conflict resolution must never cross tenant boundaries |
| `monthly_company_sales_performance`, `monthly_employee_sales_performance`, targets | multiple | Company aggregates must be tenant-keyed; employee aggregates must be constrained by membership |
| `campaign_summary`, `ad_campaigns` | multiple | Campaign records and report linkage must remain inside the active company |

### Communications and alerts

| Resource | Observed callsites | Required migration treatment |
|---|---:|---|
| `manager_alerts` | 5 | Tenant scope list, unread count, read-all, and per-alert updates; verify recipient/manager authorization |
| `employee_chat_messages`, reactions, preferences | inventory mapped | Tenant scope and validate both sender and recipient membership before read/write |
| `employee_daily_notes`, audience, replies, reactions | inventory mapped | Tenant scope; preserve public/private audience rules without exposing another tenant's people |

## Query-scope policy implemented

`platform/company-query-scope.mjs` now exposes `applyFrontendResourcePolicy(query, resource, companyId, options)`:

1. Resources classified as `tenant_owned` require a non-empty company ID and receive an exact `company_id` equality filter.
2. `profiles`, `app_settings`, and `application_types` require an exact per-call global allowlist entry.
3. `company_settings`, storage buckets, and unknown resources are rejected by the generic policy.
4. The helper is intentionally not wired into `index.html` yet.

Automated tests cover tenant scoping, missing company context, explicit global allowlisting, and rejection of legacy singleton/storage/unknown resources.

## Cutover order

1. Verify the tenant schema and RLS contracts in an isolated test environment without changing production.
2. Complete the active-company session contract and prove it is stable through login, refresh, token renewal, and multi-membership selection.
3. Migrate identity/directory queries using membership joins and explicit profile visibility rules.
4. Migrate attendance and leave reads/writes together with server-side Edge Function authorization.
5. Migrate daily reports, sales, targets, campaigns, and employee customers.
6. Migrate alerts, chat, notes, and push subscriptions, including recipient membership validation.
7. Migrate storage paths/policies and replace the legacy company settings singleton.
8. Run cross-tenant negative tests for every resource and mutation, then enable the bridge behind a controlled rollout flag.

## Not done / blocked intentionally

- No live Supabase schema or data was changed.
- No production Edge Function was deployed.
- No query in `index.html` was rewritten to assume `company_id` exists.
- No tenant bridge was activated.
- No PR merge or production deployment was performed.

## Attendance and leave cutover audit (7 December 2026)

A focused static audit of `index.html` found these direct legacy callsites:

| Resource | Call sites | Current state |
|---|---:|---|
| `attendance` | 7 | Direct reads are not filtered by `company_id` |
| `employee_days_off` | 8 | Direct reads, inserts, and deletes are not tenant-scoped |
| `employee_leave_settings` | 4 | Reads and upserts use employee ID only |
| `employee_deductions` | 1 | Direct history read is not tenant-scoped |
| `employee_work_schedules` | 1 | Direct schedule read uses employee ID only |
| `attendance_deduction_settings` | 1 | Legacy singleton read |
| `daily_report_deduction_settings` | 1 | Legacy singleton read |

The operational migration draft already adds `company_id` and restrictive membership guards for `attendance`, `employee_days_off`, `employee_leave_settings`, `employee_deductions`, and `employee_work_schedules`. The two deduction-settings tables are deliberately not in the operational table loop: their values are copied into `company_workspace_settings` from the old singleton rows.

**Cutover blocker:** the legacy frontend still reads those singleton settings directly and its attendance/leave calls have no active-company filter. Therefore, applying only the database drafts would not complete the frontend migration. The attendance Edge Function has a separate tenant-aware implementation and tests, but the remaining direct leave and settings operations must be moved to company-scoped server paths or updated only after the verified schema and session context exist.

A new offline test, `tests/frontend-attendance-leave-cutover.test.mjs`, locks these callsite counts and verifies the relevant migration/RLS draft coverage. It intentionally prevents this area from being marked cutover-complete while the old frontend calls remain unscoped.

## Sales, reporting, and customer cutover audit (7 December 2026)

A focused static audit records these legacy frontend callsites:

| Resource | Call sites | Migration state |
|---|---:|---|
| `daily_reports` | 8 | Tenant-owned table with draft backfill/RLS; legacy frontend still lacks company filters |
| `sales_transactions` | 7 | Tenant-owned table with draft backfill/RLS; legacy frontend still lacks company filters |
| `employee_customers` | 16 | Tenant-owned table with draft backfill/RLS; legacy frontend still lacks company filters |
| `ad_campaigns` | 8 | Tenant-owned table with draft backfill/RLS; legacy frontend still lacks company filters |
| `employee_sale_requests` | 9 | Tenant-owned table with draft backfill/RLS; all UI paths still require server-side membership checks |
| `customer_assignments` | 7 | Tenant-owned table with draft backfill/RLS |
| `customer_identity_conflicts` | 1 | Tenant-owned table with draft backfill/RLS |
| `customer_sale_executions` | 1 | Tenant-owned table with draft backfill/RLS |

The aggregate views `monthly_company_sales_performance`, `monthly_employee_sales_performance`, and `campaign_summary` are defined as `security_invoker = true` and preserve company-keyed joins. They are views over tenant-owned data, so their safety still depends on the underlying RLS policies and trusted helper-function authorization.

**Cutover blocker:** the direct legacy frontend calls remain unscoped. The existence of company-keyed views and draft RLS does not make those browser callsites tenant-safe by itself. The new offline test `tests/frontend-sales-report-cutover.test.mjs` locks callsite counts, verifies the base-table migration/guard coverage, and checks invoker-security/company-key behavior in the view drafts.
