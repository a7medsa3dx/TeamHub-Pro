# TEAMHUB PRO Multi-Tenant Expansion — Initial Architecture Assessment

Date: 2026-12-05
Status: Read-only production audit completed; no production schema or data changes made.

## Scope and safeguards
- Repository: `a7medsa3dx/TeamHub-Pro`, base branch `main`.
- Working branch: `feat/multi-tenant-foundation`.
- Production Supabase project was inspected using read-only catalog/schema queries and metadata tools.
- No production migration, table write, Edge Function deployment, Pages deployment, or merge was performed.
- Existing attendance, reports, sales, customer, leave, notes, chat, targets, and employment features must remain operational and retain their existing records.

## Verified current state
- The app is a PWA whose production entry point is a single large `index.html`; service worker and manifest are separate files.
- The current database has 58 public tables and all 58 report RLS enabled.
- The current database has one singleton `company_settings` row (boolean primary key constrained to true).
- `profiles` is a global-looking account table today, but has no `company_id`; it contains `employee_code`, `role`, `active`, and globally unique `username`.
- Existing employee-owned operational tables commonly reference `profiles(id)`; nested report/customer/application records often inherit ownership through parent rows.
- Company-wide policies and helper functions currently use global `is_owner()` / `is_active_employee()` checks. These are not sufficient to isolate multiple tenants.
- Current database has a substantial existing RLS policy set; it must be migrated table-by-table, not replaced with a generic policy.
- Seven active Edge Functions were listed: `employee-login`, `admin-create-employee`, `employee-account-update`, `admin-reset-employee-password`, `employee-attendance`, `send-chat-push`, and `push-dispatch`.
- Current login resolves a global username to a profile, then derives the Auth email from `employee_code` (with a special hard-coded owner email). That derivation becomes unsafe once employee codes are only unique inside a company.
- Employee creation and password-reset functions currently authorize a single global `owner` role, not an owner scoped to a company.
- All 58 public tables have RLS enabled, but RLS enabled alone does not prove tenant isolation. Existing policy predicates need tenant-aware review.
- The repository contains migration `20261205040000_enforce_global_unique_usernames.sql`; the production migration history lists the matching migration name at version `20261205061036`. Reconcile this timestamp difference before relying on migration replay/order.

## Proposed target identity and tenancy model
1. `profiles` remains the global person/account identity. Keep global unique username normalization and uniqueness here.
2. Add `companies` for company identity, public page fields, verification state, and company-level metadata.
3. Add `company_memberships` joining a global profile to one or more companies. Put company-specific role, employee code, active/suspended state, title, and membership dates here.
4. Enforce `UNIQUE(company_id, employee_code)`; do not make employee_code globally unique.
5. Keep username globally unique and independent of company membership. A person may have one global identity and potentially multiple company memberships.
6. Add company-scoped settings (one row per company) and retain the current company settings as the legacy company's settings during migration.
7. Keep professional profiles and the social graph global, with explicit privacy and audience rules. Company operational records remain tenant-scoped.
8. Use membership-aware authorization helpers in a non-exposed/private schema where justified, with strict caller checks and fixed search_path. Do not authorize from user-editable user_metadata.
9. Scope every company operational query, Edge Function, RLS policy, storage path, and realtime channel to a verified company membership.
10. Use security-invoker views where supported and re-audit grants/RLS for every exposed view/table.

## Legacy data preservation and migration approach
- Create one initial company representing the current TEAMHUB company.
- Backfill all existing profiles into that company's membership table, preserving current role, employee code, active state, and profile IDs.
- Backfill company ownership onto operational root tables first, then derive tenant ownership for child tables through validated parent relationships.
- Add tenant columns as nullable, backfill and validate, then add NOT NULL and tenant-aware indexes/constraints only after every row has a valid company.
- Convert the singleton company settings row into the initial company's settings without changing its values.
- Keep global catalogs and explicitly public social data separate from tenant-owned operational data.
- Update all RLS policies, views, triggers, RPCs, and Edge Functions in the same staged rollout before enabling new-company onboarding.
- Preserve existing auth user IDs and sessions where possible. Replace employee-code-derived synthetic Auth email lookup with a stable identity-based mapping; never assume employee_code is globally unique.
- Use additive migrations first. No destructive table/column removal until the old and new paths have been verified and a separate approval is obtained.

## Table classification to complete before writing the production migration
- Identity / tenancy: `profiles`, future `companies`, `company_memberships`, `company_settings`.
- Operational roots: attendance, schedules, leave, sales, daily reports, campaigns, employee notes/tasks, customer intake/assignment, deductions, employment terms, policy releases/votes, alerts, and chat.
- Child/detail tables: report customers/apps, customer apps, note audience/reactions/replies, employment acknowledgements/responses, sale executions, chat reactions, and other rows whose tenant must be inherited from a parent.
- Views/materialized summaries: campaign summary, master app summary, owner customer overview, monthly company/employee performance. Rebuild or update these with tenant-aware joins and security-invoker behavior.
- Global reference catalogs: application types and any truly shared immutable lookup data. Confirm ownership and whether each catalog is global or company-specific before deciding.
- Settings/singletons: app settings, attendance deduction settings, report deduction settings. Determine which are platform-global versus company-scoped.

## Blocking design checks before production migration
- Inspect every existing RLS policy, view definition, trigger, SQL function, and storage policy and map it to tenant-aware access.
- Inspect every Edge Function and frontend data query to identify implicit single-company assumptions.
- Decide whether company admins may invite existing global users, and how membership switching works for users in multiple companies.
- Decide which social/profile fields are globally discoverable versus private, and how company pages differ from personal profiles.
- Verify auth identity mapping and recovery/reset flows without changing current logins.

## Next implementation sequence
1. Finish the table/view/function/trigger/storage/Edge Function dependency inventory.
2. Prepare a concrete additive migration plan with exact tables, columns, constraints, indexes, and RLS policy changes.
3. Present the production DB migration plan for explicit approval before applying anything to the live project.
4. Build and test the application and Edge Function changes on the development branch; production deploy and merge remain blocked until validation and approval.


## Additional dependency audit findings
- Six public views exist: `campaign_summary`, `master_app_summary`, `master_customer_employee_apps`, `monthly_company_sales_performance`, `monthly_employee_sales_performance`, and `owner_customer_overview`.
- Several views aggregate records across all profiles or rely on the global `is_owner()` helper. They must be rewritten with company joins and tenant predicates; simply adding `company_id` to base tables will not isolate these views.
- The `monthly_company_sales_performance` view currently aggregates all employee sales into a single company result; `monthly_employee_sales_performance` joins all employees to all monthly company targets. Both require a company dimension.
- Existing triggers perform cross-table operations for customer identity synchronization, attendance deductions, chat notifications, report alerts, note sharing, and policy votes. Each trigger/RPC must either derive the tenant from trusted parent rows or receive a validated company context; never trust a client-supplied company id alone.
- Storage currently has RLS policies for `company-media`, `employee-chat-files`, and `employee-signatures`. Some paths are user-id based and the company-media bucket is publicly readable. The multi-tenant design must introduce company-scoped paths/authorization while preserving private employee signatures and current public media behavior where explicitly intended.
- Current helper functions `is_owner()` and `is_active_employee()` are global role checks. They must not remain the sole authorization boundary after membership support is introduced.
- The deployed login function uses the global username to find a profile, but derives the Auth email from `employee_code` (plus a hard-coded owner email). With company-scoped employee codes, the login lookup must instead resolve the Auth identity from the matched global profile ID or another immutable identity mapping.
- The current create-employee and reset-password functions authorize against one global owner profile. Their future equivalents must verify that the caller is an active company admin and that the target employee belongs to that same company.
- The account-update function changes the global username. That remains appropriate for the global identity, but company-specific display name/title/employee code must be managed as membership fields.
- The Edge Function inventory includes seven active functions. Several have `verify_jwt=false`; their handlers therefore need explicit token verification and authorization checks. This setting is not itself a vulnerability when the handler verifies tokens correctly, but every function must be audited before multi-company onboarding.
