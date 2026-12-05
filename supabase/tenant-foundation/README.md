# Tenant foundation prototype

**Status: isolated-development proposal only. Not a production migration.**

The SQL files in this folder are deliberately outside `supabase/migrations/`. They have not been executed against the live C GROUP database and must not be copied into production as-is.

## What this first slice establishes

- A company tenant record with lifecycle status and onboarding contact details.
- Company-scoped memberships; employee codes are unique per company, with no EMP001–EMP005 pattern or numeric ceiling.
- A server-verified workspace listing RPC returns only active company memberships for the signed-in user, enabling safe multi-company selection without trusting browser-supplied membership data.
- A global username identity contract: one required username per person across the whole platform, normalized to lowercase and protected by a case-insensitive unique database index.
- Versioned proposal sources for username-only login, employee creation with a required username, and owner/employee self-service username changes. These Edge Function files are not deployed.
- Company-scoped roles and permission keys.
- Company-scoped departments, teams, and projects.
- Company-scoped attendance policies with independent office radius/GPS accuracy/offsite settings.
- Membership-scoped effective-dated weekly schedules for all seven weekdays, per-date exceptions, attendance records, and breaks; no schedule is keyed to EMP001–EMP005.
- Composite foreign keys that prevent a membership, role, department, or team reference from crossing company boundaries.
- RLS enabled on every new public tenant table.
- A narrowly-scoped permission helper that uses `auth.uid()`, a fixed search path, and no user-editable metadata.
- An authenticated company-onboarding RPC that creates a pending company, initial owner membership, and owner permission seed atomically. The creator can read the request status, but a pending company grants no operational tenant permissions.
- A global username enforcement proposal that preflights existing profiles, requires usernames, normalizes future changes in a trigger, and prevents case-insensitive duplicates even during concurrent claims.
- A separate protected platform-admin registry. Platform administrators can list company onboarding metadata and approve, reject, suspend, or reactivate a company through guarded server-side functions.
- Platform administrators receive no direct membership, role, project, customer, attendance, sales, chat, or other operational-data access merely by being platform administrators.
- Platform lifecycle actions are written to a private audit table. The platform-admin registry and audit table are not directly accessible to ordinary authenticated users.
- Read-only client grants on the tenant tables. There are no anonymous grants and no client-side table write grants.

## Free automated test coverage

GitHub Actions starts a disposable PostgreSQL 17 service for each run, runs static global-identity contracts, and type-checks the proposed Edge Function sources with Deno. It creates minimal local stubs for Supabase Auth roles and `auth.uid()`, applies these proposals only to that temporary database, then checks schema grants, RLS catalog settings, two-company tenant isolation, cross-company key constraints, employee-code uniqueness, suspended membership/company access, authenticated-only onboarding, platform-admin lifecycle controls and revocation, audit logging, the platform-admin boundary against private company data, forged user-metadata escalation attempts, global username uniqueness/normalization/required-value constraints, employee-code reuse across different companies with within-company duplicate rejection, and company-specific attendance policies/schedules with own-record and manager permission boundaries.

This is real PostgreSQL execution, not a paid Supabase branch and not a full Supabase emulator. Supabase-specific staging tests are still required before any promotion.

## Deliberate limitations

This is a foundation slice, not a finished multi-tenant release:

1. It does not modify legacy tables, views, triggers, routines, storage policies, Realtime publications, or Edge Functions.
2. It does not backfill C GROUP users or business records.
3. The initial platform-admin registry must be seeded through a trusted service-role/server-side process. There is deliberately no public self-promotion path.
4. It does not yet implement subscription billing, plan enforcement, support tooling, or a complete platform dashboard.
5. It does not yet define all general membership/role/team write administration. Client writes remain unavailable by design until each operation has a server-side permission check.
6. Attendance policy, atomic action RPC, manager-controlled geofence, per-membership attendance exemptions and team-leader delegation are staging proposals only. They do not replace the deployed `employee-attendance` Edge Function or migrate the singleton `company_settings`; C GROUP leave/attendance history still requires mapping and regression validation.
7. It does not implement cross-company social features.\n8. The workspace picker currently selects a company for central settings only. It does not yet switch legacy sales, customer, attendance, or other business data between companies; that requires the separately tested data migration and app-wide tenant routing.

## Required staging tests before promotion

Run these against an isolated Supabase branch/project with at least two companies and users:

- User A can read only their active company and memberships.
- User A cannot read Company B roles, permission rows, departments, teams, or projects.
- A suspended membership and a suspended company grant no tenant access.\n- A user with memberships in multiple active companies sees only those workspaces; suspended memberships/companies disappear from the picker.
- A company-A role or department cannot be attached to a company-B membership/team.
- The same employee code is allowed in two different companies but rejected twice in one company.
- Arbitrary employee codes (including EMP006 and non-numeric codes) are accepted.
- A role without a granted permission cannot read that permission-gated resource.
- A user cannot self-assign a role or membership using direct table writes.
- Forged user-editable metadata such as `role: owner` or `is_platform_admin: true` cannot grant permissions.
- Anonymous users cannot submit company onboarding requests.
- User-editable auth metadata cannot grant roles or permissions.
- A platform administrator can review company metadata but cannot read company operations without a company membership.
- A non-platform user cannot list or review company onboarding requests.
- No platform-admin identity can read private company operations solely because of platform status.

## Next implementation slice

1. [x] Complete disposable PostgreSQL integration tests for tenant isolation, username identity, negative authorization, membership/company suspension, platform-admin revocation, and forged user-metadata claims.
2. Obtain an isolated Supabase development database/branch only if a free option is available (do not merge or reset production).
3. [x] Add audited membership administration RPCs with authorization checks.
4. [x] Add company-scoped attendance policy and membership-based weekly schedule schema with disposable PostgreSQL isolation tests.
4. Add subscription lifecycle and plan enforcement without coupling platform admin to company operational data.
5. Add deeper Supabase staging coverage for tenant isolation, foreign-key boundaries, role escalation, and suspension.
6. Rehearse an explicit C GROUP mapping report against a snapshot before designing any legacy `company_id` backfill.
7. Inspect and refactor the existing login, employee creation, account update, and password reset flows together so username-to-auth resolution stays server-side and never exposes auth email addresses.
8. [x] Add server-verified workspace listing, a central-settings workspace picker, and disposable PostgreSQL tests for multiple memberships and suspended workspace filtering.\n9. Only after all of the above: prepare a versioned migration and request review/approval before any live database change.

## Review notes

- The composite manager-membership foreign key intentionally uses the default RESTRICT behavior. A composite `ON DELETE SET NULL` would also attempt to null `company_id`, violating the tenant key invariant.
- The permission helper is SECURITY DEFINER only to avoid recursive RLS when checking membership/role permission rows. It is in the non-exposed `private` schema, has a fixed search path, derives the actor from `auth.uid()`, and its execute privilege is revoked from PUBLIC/anon.
- The onboarding RPC is SECURITY DEFINER because it must atomically create related records without exposing table write privileges to clients. It derives the actor from `auth.uid()`, pins `search_path`, validates input, and revokes execution from PUBLIC/anon.
- Platform-admin functions derive identity from a protected private registry, check the active status on every call, and expose only company onboarding metadata or lifecycle actions. They never grant platform administrators membership in a company.
- Recheck current Supabase documentation, Postgres version behavior, grants, and Supabase security advisors before any deployment.


## Attendance action RPC proposal (007)

`007_attendance_actions.proposed.sql` adds one atomic, authenticated RPC for office/offsite check-in, check-out, and break start/end. It resolves the caller from `auth.uid()`, requires an active membership in an active company, resolves the company's IANA timezone and membership schedule (including after-midnight overnight shifts), enforces leave/day-off exceptions, company GPS accuracy and geofence settings, and the `attendance.offsite` permission. Per-membership/work-date advisory locking serializes state changes. Direct client table writes remain unavailable.

The disposable attendance test now covers valid and out-of-radius check-in, offsite denial, active-break checkout prevention, break completion, check-out, and duplicate check-out. This RPC is still a staging proposal: the legacy deployed Edge Function is not replaced, and leave records from the existing HR system still need an explicit C GROUP backfill/mapping before production cutover.


## Manager attendance controls and configurable interface (008)

`008_manager_controls_and_ui.proposed.sql` adds manager-controlled attendance requirements per company membership, including an explicit opt-out for a team leader when the manager chooses. Attendance remains required by default. The attendance action RPC honors the exemption for new check-ins while preserving checkout of an already-open attendance record.

The company office coordinates, geofence radius, GPS accuracy threshold and timezone are changed through an authenticated RPC requiring `attendance.policy.manage`. A manager/owner may grant that permission to a team-leader role; the team leader's authority is therefore explicit and revocable, and it never crosses company boundaries.

Managers can delegate these specific permissions through an audited RPC, but only if they currently hold the permission themselves; platform permissions and owner-role grants are not delegable through this path.

The same proposal adds component-level interface configuration. Managers can enable/disable registered app sections, lists, panels and cards for the whole company, a role or one membership, and choose placement (sidebar, topbar, dashboard, manager home, employee home or section), display order, supported layout variants and safe visual tokens (density, surface, border, radius, columns, accent and text size). Team leaders can configure only their own assigned team, and only with `company.ui.configure_team`. Components can also be ordered and placed in the sidebar, top bar, dashboard, manager home, employee home or a section. The system stores configuration, not arbitrary HTML, CSS or JavaScript. Frontend rollout will consume these settings centrally so newly registered components inherit the right visibility/layout without editing every employee account individually.

These are schema/RPC proposals with disposable PostgreSQL contract coverage; they are not live migrations and do not change the deployed C GROUP attendance function.
