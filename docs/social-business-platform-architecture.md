# TEAMHUB PRO — Social Business Platform Architecture

## Project intent

Evolve the existing TEAMHUB PRO application into a multi-company social business platform while preserving the current C GROUP attendance, HR, sales, targets, commissions, customer, reporting, notes, tasks, policy, and messaging workflows.

This document is a planning artifact for the isolated branch `feature/social-platform-foundation`. It does not authorize production database changes, Edge Function deployments, Pages deployments, or merges to `main`.

## Non-negotiable product and safety rules

1. C GROUP remains under its owner's full company-level control.
2. Every other company is a separate tenant. No company can read or mutate another company's operational records.
3. Platform Super Admin manages company onboarding status, subscription state, and platform-level support metadata only. Super Admin has no implicit access to employee, attendance, payroll, sales, targets, customer, or other operational data.
4. Company creation and approval are controlled by the platform owner through the agreed onboarding workflow; public visitors can submit a Contact Us / subscription request.
5. Preserve existing C GROUP records and current workflows. Migrations must be additive, reversible where practical, and tested against a production-like copy before production approval.
6. Never deploy a schema change, Edge Function, or production UI without a clear change explanation and the user's explicit approval.
7. No Zoom/video-meeting feature is in scope.
8. Usernames are globally unique across the platform. Password policy: at least 8 characters, one uppercase letter, and one number.
9. Do not impose fixed employee-code limits such as EMP001–EMP005. Codes are unique within their company and can grow without a hard-coded maximum.
10. Do not infer authority from editable user metadata. Authorization comes from trusted database membership/role records and server-side checks.

## Product domains

### A. Platform and tenant administration
- Platform Super Admin: manage company applications, activation/suspension, subscription plan/status, platform-level usage metadata, and support requests.
- Company tenant: company profile, branding, locale defaults, subscription state, and company-owned records.
- Company hierarchy: one General Manager (or more if the company configures it), any number of Team Leaders, and any number of employees.
- Flexible departments, projects, teams, titles, and reporting relationships.
- Per-company configurable modules, navigation, permissions, and role templates.
- Company creation and approval workflow; Contact Us / subscription request intake.
- Platform-wide identity and username namespace, separated from company memberships.

### B. Identity, profiles, and discovery
- Global account identity with unique username, avatar, display name, biography, professional details, and profile preferences.
- Separate company memberships: company, role, department, team, manager, employment status, and company-specific employee code.
- Search people by full or partial name and username, including Arabic and English matching.
- Public profile pages with visibility controls for profile fields and company affiliation.
- Company pages with public company information, teams, and approved public content.
- Optional verification markers and company/job information, with auditable approval.

### C. Social network
- Posts with Public, Private, and Custom audience settings.
- Custom audience supports selected people/teams/company groups according to privacy rules.
- Reactions, comments/replies, and notifications.
- Feed visibility must be enforced server-side, not only hidden in the UI.
- Users control whether eligible work/performance information is public.
- Company announcements remain scoped to the company unless explicitly published publicly.

### D. Work and organization
- Preserve current attendance, offsite attendance, breaks, leave requests, leave balances, schedules, and employment terms.
- Preserve sales, campaigns, targets, commissions, daily reports, customer assignments, customer records, and sale approvals.
- Preserve notes, tasks, policy proposals/voting, and existing company chat.
- Add configurable departments, projects, and teams without hard-coded department/team names.
- Team Leaders receive only permissions explicitly granted by the company.
- Company owners/managers retain company-level administration.

### E. Performance and recognition
- Monthly manager evaluation for each employee.
- Evaluation is private to the employee and authorized manager by default.
- Employee can explicitly approve publication; no automatic public release.
- Optional performance indicators and achievements, visible only to authorized audiences.
- Keep business performance data separate from public social profile fields and protect it with tenant-aware RLS.

### F. Cross-company communication
- Internal company messaging continues under company membership rules.
- Cross-company contact requests require recipient acceptance before a conversation is opened.
- Users can accept or reject contact requests; block/report controls and rate limits are required.
- Cross-company messages must not grant access to either company's internal records.
- Push/in-app notifications respect user preferences and privacy.

### G. Experience and customization
- Arabic, English, German, and Spanish, with correct RTL/LTR handling.
- Light, dark, and system theme.
- Responsive PWA for iPhone, Android, tablet, and desktop.
- Per-user/per-device navigation layout and ordering.
- Company branding and configurable module visibility.
- Compact, accessible interfaces with no blank dashboard states.
- Preserve existing brand constraints and avoid adding purple to the product UI.

## Target data model

Use a global identity layer plus tenant-scoped membership and business records.

- `profiles`: global user identity and public profile basics; globally unique normalized username.
- `companies`: tenant identity, public company profile, owner reference, activation and subscription metadata.
- `company_memberships`: user-to-company relationship, company-specific employee code, role, status, department/team references, manager reference.
- `company_roles` / `role_permissions`: configurable company roles and granular permissions.
- `departments`, `projects`, `teams`: company-scoped organizational structure.
- `company_modules`: enabled modules and navigation configuration.
- `platform_admins`: platform-level authority, separate from company roles.
- `subscription_plans`, `company_subscriptions`, `subscription_requests`: subscription lifecycle and public intake.
- `posts`, `post_audiences`, `post_reactions`, `post_comments`: social feed and privacy audiences.
- `profile_visibility`: field-level profile visibility.
- `monthly_reviews`, `review_publications`: private-first evaluations and explicit employee publication consent.
- `contact_requests`, `connections`, `direct_conversations`, `direct_messages`: cross-company contact lifecycle and messaging.
- `notifications`: unified in-app notification stream, with existing push subscriptions retained.
- `user_preferences`, `device_layout_preferences`: locale, theme, and per-device navigation layout.

Every tenant-owned business table must carry a non-null `company_id` after a verified backfill. Use composite foreign keys or equivalent constraints where needed to prevent cross-company references. Global identity tables are intentionally not tenant-owned.

## Authorization model

- Platform authority is represented separately from company membership.
- Company permissions are evaluated from active membership and trusted role/permission records.
- All tenant data APIs use server-side company scope and RLS. UI filtering is never considered a security boundary.
- Super Admin platform endpoints expose only company lifecycle/subscription metadata and aggregate platform metrics that cannot reveal operational records.
- Edge Functions validate the caller's JWT, active account state, company membership, and exact permission before performing privileged actions.
- Storage paths are tenant-scoped and protected by Storage RLS.
- Public social visibility is explicit and narrowly defined; private/custom audiences are checked on every read.
- Suspended users cannot use app APIs, Edge Functions, Realtime, or Storage.

## Migration strategy

1. **Inventory and baseline:** map every current table, view, RPC, trigger, RLS policy, Edge Function, and frontend query to a product domain. Capture baseline behavior and tests.
2. **Tenant foundation:** add companies and memberships; create C GROUP tenant record; map the existing owner and employees into C GROUP memberships. Do not change existing operational rows until a verified company mapping exists.
3. **Safe tenant backfill:** add nullable company_id columns and backfill from existing ownership/membership relationships in controlled batches; report orphaned/ambiguous rows; only then enforce NOT NULL and tenant-aware foreign keys.
4. **Authorization refactor:** replace owner/employee-only assumptions with company membership and permissions. Audit every RLS policy, SECURITY DEFINER RPC, Edge Function, Realtime subscription, and Storage policy.
5. **Account lifecycle:** unlimited employee and manager creation with unique company-scoped employee codes; robust auth creation/rollback; manager invitation and role assignment; account suspension/revocation across all API surfaces.
6. **Organization and modules:** departments, projects, teams, configurable roles, permission templates, and navigation.
7. **Social identity:** global usernames, public profiles, privacy settings, and global partial search.
8. **Feed and interaction:** posts, custom audiences, comments, reactions, and notifications.
9. **Reviews and analytics:** private-first monthly evaluations and employee-controlled publication.
10. **Cross-company graph and messaging:** contact requests, accepted connections, and direct messages.
11. **Localization and UX:** Arabic/English/German/Spanish, RTL/LTR, theme, per-device layout, responsive PWA.
12. **Validation and rollout:** isolated test tenants, automated authorization matrix, migration rehearsal, regression suite, owner review, and explicit production approval.

## Required validation gates

- Two or more test companies cannot read, update, or infer each other's business rows.
- A Team Leader cannot exceed assigned permissions.
- Super Admin cannot access employee lists, attendance, sales, targets, customer data, messages, or private evaluations.
- Suspended accounts are denied at the database, Edge Function, Realtime, and Storage layers.
- Global username uniqueness is race-safe.
- Employee codes are company-scoped, unique, and have no fixed numeric ceiling.
- Auth account creation and profile/membership creation are atomic or have safe compensating cleanup.
- Public/private/custom post audiences are enforced by RLS/RPC, including comments and reactions.
- Cross-company messages are impossible before an accepted contact request.
- Review publication requires explicit employee consent and is auditable.
- Existing C GROUP attendance, reports, sales, commissions, leave, customer, note, task, and policy workflows pass regression tests.
- Arabic/English/German/Spanish layouts and RTL/LTR are tested on mobile and desktop.
- No production deployment occurs before user approval.

## Current baseline findings (read-only inspection)

- The frontend is a single large `index.html` (~1.29 MB) plus PWA assets and service worker.
- The current public schema contains many company-specific operational tables but no `company_id` or `tenant_id` columns in the inspected table inventory.
- Current `profiles.role` constraint permits only `owner` and `employee`.
- Current `admin-create-employee` Edge Function version 3 hard-codes employee codes EMP001–EMP005 and only creates `employee` role accounts. This explains rejection of EMP006.
- Existing Edge Functions include employee login/account update, admin account creation/password reset, attendance, and push delivery. Each needs a tenant/permission review before multi-company use.
- Existing RLS is enabled broadly, but the current policy model is single-company and cannot be treated as sufficient tenant isolation.
- Current production code and database are not modified by this document.

## First implementation milestone

Build and test the tenant foundation in this isolated branch and a non-production Supabase environment:
- schema proposal and migration scripts (not applied to production);
- C GROUP ownership/membership mapping;
- permission matrix for Platform Super Admin, Company General Manager, Team Leader, and Employee;
- tenant-aware account lifecycle design with unbounded employee codes;
- automated cross-tenant isolation tests.

Do not begin the production backfill or deploy any Edge Function until the user reviews the migration plan and explicitly approves the production changes.
