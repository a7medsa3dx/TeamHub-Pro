# TEAMHUB PRO — Platform Expansion Engineering Plan

## Scope approved for development

Preserve the existing attendance, employee management, sales, reporting, notes, tasks, and company operations. Extend TEAMHUB PRO into a multi-company professional platform with:

1. Global smart search for discoverable people and companies. Search starts at 3 characters, supports Arabic/English and partial name/username matches, and opens permitted profiles.
2. Professional profiles with explicit visibility/discovery controls.
3. Private-first employee achievements and ratings. The employee sees them privately first and must explicitly publish each eligible item to their profile. Confidential customer, sales, attendance, and internal company data must never be exposed as public profile content.
4. Connections and messaging: same-company colleague communication; cross-company connection requests with accept/decline before chat; follow/unfollow people and companies.
5. Company pages with logo, cover, public posts/news, and employee listings only where the employee's privacy setting permits.
6. Platform safety: verification, recommendations, block/report, moderation, and strict separation between platform administration and private company data.

## Repository and delivery safety

- Active repository: `a7medsa3dx/TeamHub-Pro`.
- Production branch: `main`.
- Development branch created from `main`: `feat/teamhub-pro-social-expansion`.
- Do not merge to `main` or deploy without explicit approval.
- Do not apply SQL, alter live Supabase tables, modify live records, or change RLS policies without showing the complete proposed change and receiving explicit approval.
- Existing app functionality and current employee/company data must remain intact.

## Read-only audit findings (2026-12-05)

- The current frontend is a single `index.html` application (~22,175 lines), with PWA assets alongside it.
- Supabase currently has a single `company_settings` row and no company registry/membership model in the public schema. The current `profiles` table has `id`, `employee_code`, `full_name`, `role`, `active`, `job_title`, `avatar_url`, and `username`; it has no platform-wide discoverability or profile-visibility settings.
- `profiles` RLS currently permits profile reads only by the profile owner or company owner. A public/global search cannot safely be implemented by weakening this table policy.
- Existing `employee_chat_messages` is an employee-to-owner thread model keyed by `employee_id`; it is not a safe direct-message/conversation model for cross-company chat.
- Existing tables have RLS enabled. New platform entities must also have RLS enabled and explicit participant/ownership checks.
- No live schema or data was changed during this audit.

## Required backend design before activation

The current database is company-centric and does not yet represent multiple companies. Cross-company functionality therefore needs a deliberate tenant model, not a UI-only change.

Proposed additions for review (not applied):

- `platform_companies`: company identity, public page fields, verification/moderation state.
- `platform_memberships`: links an authenticated profile to a company and a company role; supports active/suspended membership.
- Profile discovery/privacy fields: discoverability and profile visibility, plus a connection-visibility choice of `any_teamhub_user`, `company_only`, or `nobody`.
- `platform_connections`: directional connection requests and accepted relationships, with requester, recipient, status, and timestamps.
- `platform_follows`: follower/followed entity relationships for people and companies.
- `platform_conversations` and `platform_conversation_members`: explicit conversation membership, participant-scoped access, and support for one-to-one direct messages.
- `platform_messages`: messages readable only by conversation members, with sender identity and read state.
- `platform_profile_ratings` or achievement records: subject, author/source, period, score/category, private-by-default state, and explicit publication timestamp/consent.
- `platform_blocks` and `platform_reports`: blocking and abuse reporting.
- A narrow search RPC or Edge Function returning only approved public profile fields. It must not expose private profile fields, employee codes, customer data, sales, attendance, private chats, or internal notes.

Tenant isolation must be designed for the existing operational tables before onboarding additional companies. Existing operational records must remain attached to their current company; access must be checked server-side and enforced by RLS. Platform administrators must not automatically gain access to private operational data.

## Implementation phases

### Phase 1 — Safe platform foundation
- Define company/membership mapping for the existing company without changing live records.
- Define profile privacy/discovery model and public-field allowlist.
- Prepare a read-only compatibility/security review and a complete SQL/RLS proposal for approval.
- Build profile and global-search UI behind a feature flag; do not activate data access until the approved backend exists.

### Phase 2 — Social graph
- Connection requests, accept/decline, follow/unfollow, block/report.
- Same-company chat and cross-company chat only after an accepted connection.
- Keep the existing owner/employee chat unchanged.

### Phase 3 — Ratings and company pages
- Private ratings/achievements first; explicit per-item publish action.
- Company pages and public posts/news with moderated publishing.
- Employee listing visibility follows each employee's privacy setting.

### Phase 4 — Security and release validation
- Test RLS with owner, employee, suspended account, unrelated company member, blocked user, and unauthenticated contexts.
- Verify Arabic/English, RTL/LTR, responsive layouts, and light/dark themes.
- Run regression checks for attendance, sales, reports, notes, tasks, and existing messaging.
- Merge and deploy only after explicit approval.

## Approval gate

Before any live Supabase change, present:
1. Exact tables/columns/indexes/functions/policies to be added or changed.
2. The tenant-migration approach for existing data.
3. The full SQL and RLS policy definitions.
4. The expected impact and rollback plan.

Wait for explicit approval before applying any of it.
