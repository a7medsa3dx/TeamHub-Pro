# TEAMHUB PRO — Staging & Safe Release Runbook

> Status: preparation only. This document does not create a Supabase branch, run SQL, change Auth settings, deploy Edge Functions, or modify production data.

## 1. Current environment inventory

- Supabase production project: `xksqddhhnrpmutkxjjaj` (El-lithy Group).
- Supabase development branches: none currently exist.
- Git working branch: `feat/teamhub-pro-social-expansion`.
- Production branch: `main`.
- The repository is a mostly single-file PWA (`index.html`) with Supabase Edge Functions under `supabase/functions/`.
- The existing quality workflow runs static JavaScript validation and Edge Function type checks. Production browser smoke tests are restricted to `main`.

**Do not use the production project as a staging target.** A staging project/branch must be explicitly identified and verified before any migration or write operation.

## 2. Staging prerequisites

Before the first database migration:

1. Create/identify a dedicated Supabase development branch or separate staging project.
2. Confirm its project ref is not `xksqddhhnrpmutkxjjaj`.
3. Confirm billing/compute implications before creating a Supabase branch; branch creation may incur charges.
4. Use synthetic test identities and synthetic customer/sales data only. Do not copy production personal data into staging.
5. Configure staging-only secrets for Auth, Edge Functions, push, and storage. Never reuse production service-role keys or dispatch secrets.
6. Point a separate preview deployment at staging credentials. Do not change the production Cloudflare Pages variables.

## 3. Baseline and recovery checkpoint

Record before each migration batch:

- Staging project ref and region.
- Current migration list and latest migration version.
- Schema-only backup/export and a verified restore point.
- Edge Function names and deployed versions.
- Auth URL configuration and redirect allow-list.
- Storage bucket names, privacy, and policy inventory.
- Realtime publication membership.
- Current Git commit SHA and deployment URL.

A backup is not considered verified until a restore has been tested in an isolated database. Keep the previous application build available for rollback.

## 4. Synthetic tenant fixture

Create two isolated test companies in staging only:

| Fixture | Company | Owner | Employees |
|---|---|---|---|
| Tenant A | Example North | owner-a | employee-a1, employee-a2 |
| Tenant B | Example South | owner-b | employee-b1 |

Also create:
- One authenticated user with no company membership.
- One suspended membership in each tenant.
- One platform moderator identity, only if the moderator role is implemented.
- Customers, assignments, attendance, reports, notes, tasks, sales, and chat records whose foreign keys remain within their own tenant.

Use reserved test email domains and generated IDs. Never use real employee names, phone numbers, customer data, or production credentials.

## 5. Migration execution protocol

Migrations must be small, ordered, idempotent where practical, and independently reversible.

For each batch:

1. Review SQL and its rollback plan.
2. Confirm the target project ref is staging.
3. Capture the baseline checkpoint.
4. Apply the migration to staging only.
5. Run schema, RLS, RPC, Edge Function, and browser tests.
6. Verify both positive access and cross-tenant denial.
7. Record migration version, test output, and commit SHA.
8. Stop immediately on unexpected row counts, policy errors, data drift, or failed rollback.

Never run a production migration automatically from a feature-branch workflow.

## 6. Required security test matrix

| Actor | Own tenant | Other tenant | No membership | Suspended membership |
|---|---|---|---|---|
| Anonymous | Public data only | Public data only | No private access | No private access |
| Employee | Allowed by permission | Denied | Denied | Denied |
| Company owner/admin | Own company only | Denied | Denied | Denied |
| Platform moderator | Explicit moderation scope only | Explicit moderation scope only | No implicit access | No implicit access |

Test every table, view, RPC, Edge Function, Storage bucket, Realtime channel, and push path. Include:
- SELECT/INSERT/UPDATE/DELETE with both allowed and forbidden tenant IDs.
- Forged `company_id`, `employee_id`, `parent_id`, sender, and recipient values.
- Cross-tenant foreign-key combinations.
- Username normalization, case-insensitive uniqueness, and whitespace normalization.
- Username collision attempts under concurrent requests.
- Employee-code uniqueness within a company.
- Search/discovery, follow/connect/block/report, and direct-message authorization.
- Storage object listing, upload, download, and signed URL leakage.
- Realtime subscription filters and push recipient derivation.
- Edge Function authorization when the caller is inactive, suspended, or belongs to another company.

A UI filter is never accepted as an authorization control; the database and server functions must enforce tenant boundaries.

## 7. Regression and release gates

Do not proceed to production until all gates pass:

- Existing single-company TEAMHUB workflows continue to work.
- Login, password reset, username update, and account suspension are tested.
- Attendance, schedules, leave, reports, deductions, sales, commissions, targets, customer assignment, notes, tasks, and chat pass regression tests.
- Arabic/English, RTL/LTR, mobile/desktop, dark/light, and PWA offline/update behavior pass.
- No uncaught browser errors or horizontal overflow.
- All tenant-isolation tests pass with zero cross-tenant reads or writes.
- Security-definer functions, views, grants, and RLS policies have explicit reviewed scopes.
- A tested rollback restores both schema and application compatibility.
- Production backup and release window are confirmed.

## 8. Rollback strategy

- **Application-only failure:** revert the preview deployment to the previous known-good build.
- **Additive schema failure:** apply the reviewed down migration only after confirming no dependent writes rely on the new objects.
- **Backfill failure:** stop writers for the affected staging feature, restore the checkpoint, and rerun after fixing the mapping.
- **RLS/function regression:** restore the prior policy/function definition from the recorded migration; verify with the full access matrix.
- **Production incident:** do not improvise a destructive rollback. Stop rollout, preserve logs, and use the approved production recovery plan.

Prefer expand → backfill → verify → switch reads/writes → contract. Destructive column/table removal is a separate release after a compatibility window.

## 9. Production change approval boundary

Production database changes, including DDL, data backfills, RLS policies, grants, functions, Auth configuration, Storage policies, and Realtime publication changes, require the owner's explicit approval after the exact change and impact are presented. Approval to continue general development is not approval to mutate the live database.

Production deployment or merge to `main` is a separate release action and must not be inferred from staging approval.


## 10. Verified production tenant baseline (read-only, 2026-12-05)

The current production inventory was rechecked without writes:

- 58 public base tables, 0 columns named `company_id`, `tenant_id`, or `organization_id`.
- 192 public RLS policies and 94 foreign-key constraints.
- 44 public `SECURITY DEFINER` functions in the current catalog inventory.
- `profiles` still contains global account and employee fields, with legacy roles `owner | employee` and a global employee-code unique constraint.
- `company_settings` remains a singleton row; current workspace display name is WANEES, Alexandria, Egypt.
- Existing migration history ends with `20261205061036_enforce_global_unique_usernames`.
- The current profile RLS includes owner-wide profile access, self-profile access, and an active-account guard. Company settings are readable by every authenticated user under the existing policy.

The Security Advisor currently reports warnings including 10 SECURITY DEFINER signatures executable by `anon`, 22 executable by `authenticated`, leaked-password protection disabled, and `pg_net` in `public`. These require function-body/caller review; do not blanket-revoke or move extensions.

## 11. Phase-1 additive migration draft

A review-only draft exists at `supabase/drafts/20261205_workspace_membership_foundation.sql.draft`. It proposes:

1. Add a `companies` registry and a `company_memberships` table.
2. Add a separate global `profiles.account_status` while retaining legacy `profiles.active` for compatibility.
3. Backfill the existing singleton workspace and the six existing profiles, preserving every profile UUID and current operational foreign key.
4. Map legacy `owner` to company owner and legacy `employee` to company member; copy active/inactive state to membership status.
5. Enforce employee-code uniqueness within a company while deliberately retaining the existing global unique constraint until a later verified cutover.
6. Enable RLS on the new tables with no policies, so API access fails closed until the policy phase is separately reviewed.

The file is deliberately suffixed `.sql.draft`; it is not in the Supabase migration history and has not been applied. The draft must first be tested against a disposable schema clone, then revised for exact slug/backfill mapping, RLS helper design, and rollback before any staging application. No production or staging writes have been made.

The first additive phase intentionally does **not** add tenant IDs to all 58 operational tables. That is a separate, table-by-table expansion after ownership mapping for every foreign-key chain, view, RPC, Edge Function, Storage object, and Realtime publication is documented. Do not turn on multi-company reads until that work is complete.


### Backfill status reconciliation required

A read-only grouped query found six profiles: one legacy owner with `active = true` and five legacy employees with `active = false`. The draft intentionally preserves those values by creating five suspended memberships and one active owner membership. This is a data-preservation rule, not a claim that the five employees should remain suspended. Before any staging migration, reconcile the intended account states with the product owner and verify why all five employee rows are currently inactive. Do not silently flip them to active during migration.


### RLS and server resolver draft

A second review-only SQL artifact exists at `supabase/drafts/20261205_workspace_membership_rls.sql.draft`. It defines private SECURITY DEFINER membership predicates with an empty search_path and row_security=off, grants execution only to authenticated users, allows only membership-scoped reads of companies/memberships, and deliberately omits client-side membership write policies. This is a design draft; its function ownership, schema privileges, behavior under PostgREST, and RLS bypass assumptions must be verified in staging.

The server-side resolver scaffold is `supabase/functions/_shared/tenant-auth.ts`. It is Deno-tested and type-checked, but not yet imported by the legacy account Edge Functions. Do not treat the scaffold as active authorization until those functions are migrated and integration-tested.
