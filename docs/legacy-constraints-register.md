# Legacy limits register and expansion conversion

**Branch:** `feature/social-platform-foundation`  
**Status:** active engineering register. Changes here are proposals or feature-branch code only; nothing in this document authorizes a production migration or deployment.

## Confirmed legacy constraints

| Area | Verified legacy behavior | Expansion-safe target | Current handling |
|---|---|---|---|
| Employee creation | Deployed `admin-create-employee` v3 accepts only `EMP001`–`EMP005`; global profile employee-code uniqueness | Arbitrary company-scoped codes, unique only within each company | New tenant schema uses `UNIQUE(company_id, employee_code)`; membership invitation accepts generic 3–20 character codes. Legacy deployed function remains unchanged until coordinated cutover. |
| Employee ordering | Frontend had a fixed five-person Arabic-name ordering list | All current and future employees are discovered and sorted from their actual records | Removed the fixed list from `index.html`; sorting now uses employee code naturally, then name. |
| Attendance schedules | Deployed `employee-attendance` v17 has a Friday schedule map keyed to EMP001–EMP005 | Schedules belong to a company membership and weekday, not a hard-coded employee code | Confirmed as a cutover blocker. The deployed function is not in this repository snapshot. Added a company-scoped policy/schedule/exception/record/break schema proposal with RLS, plus an atomic authenticated attendance-action RPC proposal for check-in/offsite/check-out/break transitions. It validates active company membership, timezone, schedule and day-off/leave exceptions, GPS accuracy/radius, offsite permission, and serializes transitions. Disposable PostgreSQL tests cover GPS and state transitions. The deployed function still requires a coordinated replacement and full C GROUP leave/attendance regression tests. |
| Attendance radius | Deployed function uses a hard-coded 70m radius in at least one path | Per-company attendance policy with configured office radius, GPS accuracy, and offsite rules | Must be moved to company policy; preserve C GROUP's current 70m setting during a reviewed backfill. |
| Login identity | Deployed login v7 has legacy employee-code/Auth-email coupling and a special ADMIN001 email path | One global username identity; selected active company membership is checked server-side | New username-only resolver exists as a proposed Edge Function. Do not deploy separately from membership-aware login/session flow. |
| Account authorization | Current functions authorize by legacy `profiles.role` and `profiles.active` | Company membership status plus server-controlled permission keys | Proposed membership permission helper and audited lifecycle RPCs are tested in disposable PostgreSQL. |
| Single-company database routines | Existing SECURITY DEFINER routines, triggers, policies, and singleton settings assume one company | Every operational query/write resolves and enforces a company context; cross-company FKs and RLS | Tracked in the C GROUP migration map and security audit. Must be converted domain-by-domain, not with a blind global column addition. |
| Reporting / sales / customers | Several routines aggregate global profiles and customer tables | Company- and permission-scoped aggregates, assignments, and customer identities | Conversion required before onboarding a second company. Preserve C GROUP history and current report rules. |
| Chat, notes, tasks, push | Existing audience and recipient resolution uses global profiles | Tenant-scoped internal features; separate consent/connection-gated cross-company social conversations | Conversion required before enabling cross-company social features. |

## Implemented on the feature branch

- Frontend employee creation already validates a generic employee-code format rather than an EMP001–EMP005 list.
- Tenant membership schema makes employee codes unique per company and allows the same code in different companies.
- Membership invitation validates a generic 3–20 character code, with no five-user ceiling.
- Membership lifecycle operations require company permissions, record an audit trail, and protect the last active owner.
- The fixed five-person frontend sort order was removed. Employee lists now sort dynamically by employee code and name.
- Added company-scoped attendance policy and membership-based weekday schedule proposals, per-date exceptions, tenant attendance records and breaks, with tests for seven employees, all seven weekdays, independent company geofences, and own-record/manager read boundaries.
- Disposable PostgreSQL tests now verify that `EMP001` can exist in two different companies while duplicate `EMP001` inside one company is rejected.

## Required next conversions

1. **Attendance:** complete the server-side attendance RPC/Edge Function against proposal 006, then replace the legacy Edge Function. Test every weekday, overnight shifts, grace periods, leave/day-off, GPS accuracy, radius, offsite eligibility, check-in/out and break transitions. The schema layer, tenant isolation tests, and staging-only atomic action RPC are now in place. Production replacement remains blocked until existing leave records are mapped, legacy attendance history is reconciled, and all C GROUP regression tests pass.
2. **Login and account lifecycle:** replace employee-code-derived Auth identity with global username resolution plus explicit company selection and active membership validation. Test suspended account/company/membership, multi-company identities, duplicate usernames, password reset, and rate limiting.
3. **Operational database:** export exact DDL and definitions; map every table, view, trigger, RLS policy, Storage path, Realtime publication, cron job and SECURITY DEFINER routine to its tenant key and permission.
4. **Sales and reporting:** scope campaigns, daily reports, transactions, targets, commissions, customer assignments, and all totals by company. Add regression checks for C GROUP's current totals before and after a staging backfill.
5. **People and collaboration:** scope notes, tasks, internal chat, reactions, push subscriptions and manager alerts by membership. Keep public/private note semantics; cross-company chat must require accepted connections.
6. **Scale and reliability:** add cursor pagination, server-side filtering, indexed company keys, background jobs, per-tenant quotas and rate limits. Never impose a global five-employee ceiling.

## Cutover safety

- The deployed legacy attendance/login/employee functions are not replaced by this documentation or by a partial Edge Function deployment.
- Keep all proposals outside `supabase/migrations/` until the isolated staging rehearsal is complete.
- Preserve all C GROUP UUIDs, Auth identities, schedules, leave, attendance, sales, reports, customer history, approvals and audit trails.
- Reconcile row counts, foreign keys, attendance totals, sales totals, commission totals and report totals.
- Require explicit approval before any live database change or production deployment.
