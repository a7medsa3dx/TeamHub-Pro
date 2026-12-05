# TEAMHUB PRO — Existing System Inventory and Migration Risks

Read-only inspection performed against the current repository `a7medsa3dx/TeamHub-Pro` and Supabase project `xksqddhhnrpmutkxjjaj`. No production data, schema, policies, functions, or deployments were changed during this inspection.

## Repository baseline

- Main application: one large `index.html` file (approximately 1.29 MB in the inspected commit).
- PWA assets: `manifest.json`, service worker, icons, and quality-check scripts.
- Supabase migration history is tracked in `supabase/migrations`.
- The current frontend is not yet separated into maintainable product modules; a full multi-tenant refactor should be incremental and regression-tested rather than rewriting the monolith in one pass.

## Database baseline

The inspected `public` schema contains the existing attendance, schedules, leaves, employee profiles, employment terms, campaigns, daily reports, customers, sales, targets, commissions, notes, tasks, chat, notifications, custom sections, and work-policy tables.

Important findings:

1. The inspected public tables do not currently have `company_id` or `tenant_id` columns.
2. `profiles` is both the current login profile and the anchor for employee-specific foreign keys.
3. The current `profiles.role` check constraint allows only `owner` and `employee`.
4. `profiles.employee_code` is globally unique today. In a multi-company model, employee codes should be unique within a company membership, while global usernames remain unique across the platform.
5. Several company-level settings are currently singleton records (for example, `company_settings`, attendance deduction settings, and daily-report deduction settings). These must become company-scoped before multiple companies can safely use them.
6. Reporting views and materialized/derived summaries such as company and employee monthly performance, master customer summaries, and owner customer overview require tenant-aware redesign. They cannot simply be exposed to every company.
7. Many business records reference `profiles.id` directly. Membership-based authorization and tenant-safe composite references must be introduced without breaking historical relationships.

## Authorization baseline

- RLS is enabled broadly across the current public operational tables.
- The current restrictive `active_account_required` policy uses the legacy helpers `is_active_employee()` and `is_owner()`.
- Many permissive policies use `is_owner()` as the company-wide manager check, while employee policies often scope by `employee_id = auth.uid()`.
- This is a single-company authorization model. Adding new role labels alone would not grant Team Leaders or General Managers the correct access; they would either be blocked by restrictive policies or require dangerously broad bypasses.
- Every policy must be rewritten around active company membership plus an explicit permission check. The platform Super Admin must not inherit the company-manager permission.
- SECURITY DEFINER routines must be reviewed individually because they can bypass table RLS. Their company scope and caller permissions must be enforced inside the routine.
- Storage, Realtime, Edge Functions, and push delivery are separate enforcement surfaces and must be included in the same authorization audit.

## Current Edge Functions

The project currently lists these active functions:

- `employee-login`
- `employee-account-update`
- `admin-create-employee`
- `admin-reset-employee-password`
- `employee-attendance`
- `push-dispatch`
- `send-chat-push`

Each requires a purpose-specific review for tenant context, active membership, role permissions, account suspension, and safe error handling.

The inspected live `admin-create-employee` version 3 currently:
- restricts employee codes to `EMP001` through `EMP005`;
- always creates role `employee`;
- checks only minimum password length;
- uses a company-independent internal email derived from employee code.

This explains why `EMP006` is rejected and confirms that the account-creation flow must be redesigned for unlimited company-scoped codes, managers/leaders, global identity, and safe rollback. Do not patch this function in production as an isolated regex change and assume the multi-company lifecycle is solved.

## Migration risks and required treatment

| Area | Current assumption | Required multi-company treatment |
|---|---|---|
| Identity | Profile doubles as company employee | Global identity separated from company membership |
| Roles | owner / employee only | Platform admin + company GM + configurable Team Leader + employee permissions |
| Employee codes | globally unique profile field | unique per company membership, no fixed ceiling |
| Settings | singleton company configuration | one scoped configuration per tenant |
| RLS | owner or own employee row | active membership + company_id + explicit permission |
| Reports/views | single-company totals | tenant-filtered aggregates and safe ownership |
| Customer master | one shared company customer universe | company-scoped customer identity and conflict handling |
| Chat | employee thread plus owner access | company chat and separate cross-company accepted connections |
| Storage | existing company-independent path model | tenant-scoped object paths and policies |
| Super Admin | no distinct platform role | platform lifecycle access only, never implicit operational access |

## Immediate implementation order

1. Build a complete table/view/RPC/trigger/policy/Edge Function dependency inventory.
2. Define the company membership and permission schema in a non-production migration draft.
3. Create C GROUP tenant mapping and a deterministic mapping plan for every existing operational table.
4. Create automated tests for tenant isolation and role permissions.
5. Refactor account creation only after the membership and permission model exists.
6. Rehearse migration and regression tests in an isolated database before requesting production approval.

## Safety status

- Repository documentation only has been added to the isolated feature branch.
- No changes have been made to `main`.
- No changes have been made to live Supabase.
- No Edge Function has been deployed during this inventory.
- No Cloudflare Pages deployment has been started.
