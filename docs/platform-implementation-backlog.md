# Multi-company social/work platform — implementation backlog

**Status:** planning backlog based on the verified catalog snapshot. No production changes authorized or performed.

## Phase 0 — complete the evidence pack
- [x] Architecture overview and initial tenant schema draft.
- [x] Read-only live catalog count snapshot (tables, views, routines, triggers, policies, FKs, indexes).
- [x] Table-domain inventory and initial C GROUP ownership mapping.
- [ ] Export exact table DDL, constraints, indexes, triggers and routine definitions into versioned review artifacts.
- [x] Review all four account Edge Function sources tracked in the feature branch and record cutover gaps.\n- [ ] Retrieve/version exact deployed attendance and push function sources; the branch currently lacks these three source folders.\n- [ ] Build deterministic frontend call-site inventory for all seven Edge Functions (automated code search returned no indexed call-site matches; inspect the exact monolithic source).
- [ ] Inventory Realtime publications, Storage object counts/paths, cron jobs and external integrations.
- [ ] Capture baseline row counts and business aggregates.

## Phase 1 — identity and tenant foundation
- [ ] Finalize global identity vs company membership model.
- [ ] Define company lifecycle: request, review, approval, activation, suspension, closure.
- [ ] Define membership lifecycle: invitation, activation, role changes, suspension, termination and rehire.
- [ ] Resolve current profile fields into global vs company-specific attributes.
- [x] Document global username identity contract: one username per person, globally unique across all companies, case-insensitive, database-enforced; employee codes remain company-scoped.\n- [ ] Implement and test the global username constraint/resolver after verifying exact live profile DDL and collision report.
- [ ] Define permission catalog and role assignment/audit model.
- [ ] Validate multi-company user session and explicit active-company switching.

## Phase 2 — safe schema conversion
- [ ] Create tenant foundation schema in an isolated development database.
- [ ] Add C GROUP as the first tenant in the isolated environment.
- [ ] Build deterministic backfill mapping for every current row.
- [ ] Preserve UUIDs, auth identities, historical actors and composite constraints.
- [ ] Add tenant-safe composite FKs and indexes.
- [ ] Convert singleton settings to company-scoped records.
- [ ] Rebuild views only after tenant ownership and security are validated.
- [ ] Reconcile row counts, FK integrity and business aggregates.

## Phase 3 — authorization and isolation
- [ ] Replace owner/employee-only assumptions with membership/permission checks.
- [ ] Audit and refactor all 64 routines, especially SECURITY DEFINER functions.
- [ ] Refactor all 47 triggers to preserve tenant context and reject cross-company links.
- [ ] Replace all 192 public policies with explicit membership/resource policies.
- [ ] Audit views for security_invoker / exposure and tenant filtering.
- [ ] Add automated negative tests for cross-tenant read/write/ID substitution.
- [ ] Validate inactive memberships and suspended companies deny all protected access.
- [ ] Confirm Super Admin cannot access private operational content.

## Phase 4 — application and API conversion
- [ ] Refactor frontend data access to explicit active-company context.
- [ ] Replace hard-coded EMP001–EMP005 assumptions throughout UI, SQL, RPC and Edge Functions.
- [ ] Rebuild employee creation, password reset, account update and login around membership lifecycle.
- [ ] Refactor attendance, reporting, sales, customer, notes, tasks, chat and policy workflows.
- [x] Draft manager-controlled company geofence and optional per-membership attendance enforcement, including team-leader opt-out.
- [x] Draft manager-wide/role/member UI configuration and delegated team-leader team-only layout configuration with safe style tokens.
- [ ] Tenant-scope push dispatch and recipient resolution.
- [ ] Tenant-scope Storage paths, signed URLs and policies.
- [ ] Tenant-scope Realtime channels and subscriptions.
- [ ] Add server-side pagination/search and tenant-safe exports.

## Phase 5 — social network and cross-company features
- [ ] Public profile and company pages with per-field visibility.
- [ ] Arabic/English search across name and username; extend to German and Spanish.
- [ ] Feed, posts, reactions, comments, replies and custom audiences.
- [ ] Company directory and people discovery with privacy controls.
- [ ] Cross-company connection requests and accepted-only conversations.
- [ ] Block/report/rate limits and abuse moderation.
- [ ] Private performance review workflow with employee-controlled publication consent.

## Phase 6 — SaaS operations and onboarding
- [ ] Public company registration/contact request.
- [ ] Super Admin company approval and subscription lifecycle.
- [ ] Tenant branding, modules, navigation and locale settings.
- [ ] Usage metering and subscription limits without exposing private business records.
- [ ] Audited support workflow with least privilege.
- [ ] Platform health, backup/restore and tenant offboarding/export procedures.

## Phase 7 — UX, localization and quality
- [ ] Arabic, English, German and Spanish translations with correct RTL/LTR.
- [ ] Light/dark/system theme and company branding.
- [ ] Responsive PWA behavior across mobile, tablet and desktop.
- [ ] Per-user/per-device navigation preferences.
- [ ] Central component registry consumed by all app shells: company/role/team/member visibility, section/list/panel/card ordering, safe layout variants and theme tokens; hidden UI never replaces API authorization.
- [ ] Accessibility, keyboard and screen-reader checks.
- [ ] Performance, offline and service-worker regression tests.
- [ ] End-to-end tests for every role and company lifecycle.

## Release gates
A phase is not complete because code compiles. It must pass:
- unit and integration tests;
- role/tenant negative security tests;
- regression tests for existing C GROUP workflows;
- data reconciliation and restore test;
- mobile/desktop smoke tests;
- explicit user review and approval before any live migration or deployment.

## Immediate next engineering task

Complete the evidence pack: retrieve exact DDL and dependency definitions, then inspect Edge Function source bodies and client call sites. This is the prerequisite to turning the draft backfill map into an executable migration without guessing or risking current C GROUP data.
