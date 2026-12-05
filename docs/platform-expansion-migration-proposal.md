# TEAMHUB PRO — Multi-tenant and professional-network migration proposal

Status: **Design only — not applied to Supabase**
Date: 2026-12-05
Working branch: `feat/platform-expansion-foundation`

## 1. Decision requested

Approve the *design direction* and then, in a separate explicit step, approve the exact production migration SQL before it is run. This document itself changes no production data or schema. The current TEAMHUB company and all of its existing records remain the first tenant.

The rollout is intentionally additive and staged. There will be no destructive table replacement, no bulk account recreation, and no production deployment as part of this proposal.

## 2. Verified baseline

Read-only inspection of project `xksqddhhnrpmutkxjjaj` and repository `a7medsa3dx/TeamHub-Pro` found:

| Area | Verified state |
|---|---:|
| Public base tables | 58 |
| Public foreign-key constraints | 94 |
| Public views | 6 |
| Public non-internal triggers | 34 |
| Public SQL functions | 65 |
| Public SECURITY DEFINER functions | 44 |
| Public RLS policies | 192 across 58 tables |
| Storage buckets | 3 |
| Applied migration history | 78 |
| Migration files in this repository branch | 7 (including two proposal-only tenant drafts) |
| Deployed Edge Functions | 7 |
| Edge Function source directories tracked in Git | 7 after recovery on the working branch |

No public base table currently has a `company_id` column. All 58 public base tables have RLS enabled, but their current policies and helper functions largely express a single-company model. RLS being enabled is not equivalent to tenant isolation.

There is migration-history drift: Supabase reports the latest migration as `20261205061036 enforce_global_unique_usernames`, while the checked-in migration file is named `20261205040000_enforce_global_unique_usernames.sql`. The repository initially contained five migration files while the database reports 78 applied migrations; this working branch now includes two proposal-only tenant migrations (seven tracked migration files total). The migration-history/source reconciliation remains unresolved; the full 78-record ledger is in `docs/applied-supabase-migrations-manifest.md`. This must be reconciled before treating Git migrations as a reproducible schema history.

The deployed functions are `employee-login`, `employee-account-update`, `admin-create-employee`, `admin-reset-employee-password`, `employee-attendance`, `push-dispatch`, and `send-chat-push`. The last three were missing from the initial Git tree; their live source has now been exported into this working branch. The CI workflow now includes this branch and type-checks all seven.

## 3. Target identity and membership model

### 3.1 Global person identity

Keep `public.profiles` as the global person/account identity:
- `id` remains the Supabase Auth user UUID.
- `username` remains required and globally unique, case-insensitive, and never scoped to a company.
- Public professional identity fields are explicitly allow-listed and have per-field visibility controls.
- Do not expose `employee_code`, role, account-active state, salary, attendance, customer or sales records through public profile lookup.

### 3.2 Companies and memberships

Add:
- `public.companies`: stable company UUID, public slug, display name, logo, description, verification state, visibility and timestamps.
- `public.company_memberships`: UUID, `company_id`, `profile_id`, company-scoped `employee_code`, membership role, status, joined/ended timestamps and optional title.
- A unique index on `(company_id, lower(employee_code))`.
- A unique active-membership constraint or equivalent transaction-safe rule preventing duplicate active membership for the same person/company.
- A controlled active-company context, validated against the caller's membership on every request. Never trust a browser-supplied company ID on its own.

The existing owner/employee role moves to membership scope. A person may hold different roles in different companies. Global platform administration, if introduced, is a separate role and is not inferred from company ownership.

### 3.3 Existing-company backfill

Create one initial company representing the existing TEAMHUB company. Backfill all six existing profiles into memberships, preserving their UUIDs, usernames, Auth identities, employee codes, current role, active state, and all historical relationships. Backfill all current operational data to this company.

The backfill must use the existing profile-to-employee foreign keys and known singleton configuration, not guessed IDs. Preflight assertions must stop the migration if any row cannot be mapped unambiguously. Record before/after counts for every affected table.

## 4. Tenant data classification

The 58 current public tables are not all independent tenant roots. The implementation must classify each as one of:
1. company-owned root row (direct tenant key),
2. child row (tenant inherited through a validated parent FK, or direct tenant key where that makes RLS safer),
3. global platform configuration/identity,
4. derived view (rebuild from tenant-scoped source tables).

### Company-owned operational domains

- Workforce and access: `profiles` identity (global), `work_schedules`, `employee_work_schedules`, `employee_leave_settings`, `employee_task_settings`, `employee_task_settings_audit`, `employee_employment_terms`, `employee_employment_acknowledgements`, `employee_employment_responses`.
- Attendance and leave: `attendance`, `employee_days_off`, `leave_requests`, `leaves`.
- Sales, targets and reporting: `sales_transactions`, `monthly_company_targets`, `monthly_employee_targets`, `daily_reports`, `daily_report_customers`, `daily_report_customer_apps`, `daily_report_deferrals`, `daily_report_exemptions`, `employee_deductions`, `employee_deduction_notifications`, `attendance_deduction_settings`, `daily_report_deduction_settings`.
- Campaigns and customer data: `ad_campaigns`, `application_types`, `employee_customers`, `employee_customer_apps`, `master_customers`, `master_customer_apps`, `customer_assignments`, `customer_identity_conflicts`, `customer_sale_executions`.
- Internal collaboration: `employee_chat_messages`, `employee_chat_preferences`, `employee_chat_reactions`, `employee_push_subscriptions`, `employee_daily_notes`, `employee_note_audience`, `employee_note_reactions`, `employee_note_replies`, `employee_smart_messages`, `employee_smart_message_deliveries`, `manager_alerts`.
- Company workspaces and policy: `custom_sections`, `custom_fields`, `custom_records`, `work_policy_releases`, `work_policy_articles`, `work_policy_proposals`, `work_policy_vote_rounds`, `work_policy_round_members`, `work_policy_votes`, `work_policy_acknowledgements`.

### Global, singleton or derived objects requiring explicit redesign

- `profiles`: global account identity; company role/code/status belong to memberships.
- `company_settings`: currently a singleton row keyed by boolean `id=true`; do not simply add a company ID and assume it supports multiple companies. Introduce a tenant-aware settings structure and a compatibility bridge for the first company.
- `app_settings`: classify each key as platform-global or company-scoped before migration; do not blindly tenant-scope all keys.
- `campaign_summary`, `master_app_summary`, `master_customer_employee_apps`, `monthly_company_sales_performance`, `monthly_employee_sales_performance`, `owner_customer_overview`: six derived views; rebuild with tenant-scoped joins and invoker security. Never expose them as global aggregates.
- `employee_chat_preferences`: decide whether preferences are global per person or company-specific per membership; its current primary key is `user_id`.
- `employee_push_subscriptions`: device endpoints are global to a user/device, but delivery must resolve company authorization for the event before dispatch.
- Storage buckets are separate from these tables and need their own tenant authorization.

This is a first-pass classification. The migration authoring step must verify every FK path and every column-level dependency before adding or inheriting tenant keys.

The read-only profile snapshot shows one active owner and five employee profiles currently marked inactive. The foundation seed preserves the current flags (inactive profiles become suspended memberships); it does not reactivate accounts. Current sampled row counts include 66 attendance rows, 75 sales transactions, 6 daily reports, 799 employee customer records, 674 master customers and 75 chat messages. See `tenant-data-ownership-matrix.md` for the complete first-pass ownership mapping and additional schema edge cases.

## 5. Migration stages

### Stage 0 — schema source reconciliation (no production mutation)

- Export all 78 migration records and recover the missing migration SQL/source from the repository's history or Supabase migration source where available.
- [x] Export all seven deployed Edge Function sources and check them into Git on the working branch.
- [ ] Reconcile the 78-entry applied migration history with the seven migration files currently tracked in this branch; recover or formally document the missing migration source history.
- Record exact view definitions, trigger/function definitions, RLS policies, grants, Realtime publication membership, storage bucket policies, and table row counts.
- Reconcile the username migration timestamp discrepancy. Do not rewrite applied history.
- Produce a schema snapshot and a reproducible migration baseline.

### Stage 1 — additive tenant foundation

The first SQL draft is `supabase/migrations/20261205090000_add_company_membership_foundation.sql`. It creates only `companies`, `company_memberships`, and `company_settings_v2`, copies the existing singleton WANEES settings, and backfills the six current profiles as memberships while preserving their active/inactive states. It does not alter any existing operational table, profile, Auth user, or legacy settings row.

The second SQL draft is `supabase/migrations/20261205100000_add_company_ownership_columns.sql`. It adds nullable `company_id` to the 53 company-owned operational tables, backfills the existing rows to the one initial tenant, validates company foreign keys, adds indexes, and attaches a temporary trigger that tags legacy single-company writes while failing closed if more than one company exists. It does not yet change existing RLS policies or make columns NOT NULL. Global `profiles`, key-classified `app_settings`, the legacy singleton `company_settings`, user-level chat preferences and global device push endpoints are intentionally excluded pending their dedicated designs.

Both files are proposal-only and have not been applied. Static safety checks for both run through `scripts/validate-tenant-migration.mjs`. The complete first-pass table ownership map is `docs/tenant-data-ownership-matrix.md`.

Proposed new objects:
- `companies`
- `company_memberships`
- `company_settings_v2` (or a clearly named tenant settings table)
- `company_invites` only if invite-based onboarding is included in the first release
- `current_company_id()`, `is_company_member(uuid)`, `has_company_role(uuid, text[])` helpers with fixed safe search paths and narrowly granted execution rights.

Add nullable tenant keys to company-owned roots and child tables where required for safe direct RLS. Add indexes and FK constraints as NOT VALID where supported, then validate after backfill. Do not drop existing policies in this stage.

### Stage 2 — deterministic backfill and validation

- Create the first company record.
- Create memberships from existing profiles.
- Backfill company ownership for every company-owned row using direct ownership or its verified parent relationship.
- Keep all existing primary keys and foreign keys.
- Assert zero unassigned rows, zero cross-company parent/child mismatches, no duplicate company employee codes, and unchanged row counts.
- Create a backup/export checkpoint before any constraint enforcement.

### Stage 3 — tenant-aware authorization

The current 44-function privileged inventory is documented in `docs/security-definer-function-inventory.md`. Only two functions currently use an empty search path; review the remaining function definitions, extension schemas and grants individually before rewriting them.

- Add tenant-scoped restrictive policies to every company-owned table.
- Rewrite all 44 SECURITY DEFINER functions to verify the caller's membership and company scope; review grants and safe `search_path` for every function.
- Rewrite the six views with `security_invoker = true` and company-scoped joins.
- Update all 34 triggers and trigger functions that read/write company data to carry tenant context and reject cross-company references.
- Keep global username lookup intentionally global, but return only public allow-listed profile fields.
- Validate tenant checks in RPCs even when the service-role client bypasses RLS.

### Stage 4 — Edge Functions and Storage

- Update login to resolve a global username to an account, then require a valid active company membership before company operations.
- Update create employee/reset password/account update to operate within the authenticated owner's company membership. Enforce employee-code uniqueness inside that company and username uniqueness globally.
- Update attendance to load the selected company's schedule, location, grace and radius settings; remove assumptions tied to a single `company_settings.id=true` row and hard-coded employee-code schedule maps.
- Update chat and push functions to verify both sender and recipient belong to the same company conversation before using service-role reads/writes or sending a push.
- Move new media to tenant-prefixed object paths. Keep public profile media separate from private company files. Never make internal files public by relying on the existing public `company-media` bucket.
- Keep signed URL generation and object policies membership-aware.

### Stage 5 — frontend compatibility and social foundation

- Load memberships after authentication and require an explicit active-company context when a person belongs to multiple companies.
- Add company switcher without silently changing the current company's data context.
- Update all current `index.html` table/RPC/storage/function call paths before adding social features.
- Keep attendance, sales, customer records, salary/terms, internal notes and internal chat tenant-private.
- Add separate social tables only after the tenant foundation passes isolation tests: professional profile extensions, posts/media, reactions/comments, connections, company follows, jobs/applications, reviews/publication consent, and notifications.
- Search endpoints return only public fields and never query private operational tables.

## 6. Required security and regression tests

Use at least two test companies and users with overlapping employee codes but globally distinct usernames.

1. Company A owner and employee cannot SELECT, INSERT, UPDATE or DELETE Company B rows in any operational table.
2. Company A cannot reference Company B employee/customer/sale/note/message IDs through FKs or RPC parameters.
3. A user who belongs to both companies sees only the explicitly selected company context; switching context does not leak cached records or Realtime events.
4. Public profile search exposes only opted-in fields; it never exposes username/password metadata beyond intended lookup, employee code, salary, attendance, sales, customers, notes, chat or device tokens.
5. Global usernames remain case-insensitively unique across companies; the same employee code may exist in two different companies.
6. Suspended membership blocks company access without disabling the person's global profile in unrelated memberships.
7. Service-role Edge Functions enforce membership checks explicitly.
8. Push dispatch, attachments, signed URLs and Storage list/download/upload/delete are tenant-isolated.
9. All existing first-company flows pass: login, owner dashboard, employee Today, attendance/offsite attendance, leave, reports, sales, targets, customer assignment, notes/tasks, chat, employment terms and notifications.
10. Existing row counts, primary keys, historical timestamps, and usernames remain unchanged after migration.

## 7. Rollback and release plan

- No destructive cutover in the first deployment. New tenant objects and columns are additive.
- Take a restorable backup and record counts before backfill.
- Run migrations transactionally where possible; split only when size/locking requires it.
- Keep old application behavior available behind a compatibility layer until tenant-aware clients are verified.
- If validation fails, stop before enabling new tenant policies or onboarding another company. Roll back the uncommitted migration transaction or apply a separately reviewed compensating migration; never delete backfilled rows as a shortcut.
- Deploy application and Edge Function changes only after schema compatibility is confirmed.
- Enable company registration only after two-company isolation tests pass.
- Merge to `main` and deploy Cloudflare Pages only after a separate release approval.

## 8. Explicit non-goals for this approval

This proposal does not authorize:
- applying any SQL/migration to live Supabase,
- changing or deleting current production records,
- deploying or replacing Edge Functions,
- changing the live Cloudflare Pages deployment,
- merging this branch to `main`,
- enabling public access to internal company information.

All of those remain separate approval gates.
