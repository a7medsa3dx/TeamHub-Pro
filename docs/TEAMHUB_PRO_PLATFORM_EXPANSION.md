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


## Expanded tenant/security audit (read-only, 2026-12-05)

A catalog-level read-only inspection of the live project found:

- 58 public base tables; none currently has a `company_id`, `tenant_id`, or `organization_id` column. The current operational schema is therefore not tenant-partitioned at the row level.
- 192 RLS policies exist in the public schema. Existing policies commonly rely on the single-company `is_owner()` model and/or `auth.uid()`; these cannot simply be reused for multiple companies without adding membership-aware predicates.
- Supabase security lint currently reports 10 `SECURITY DEFINER` functions executable by `anon`, as well as authenticated-callable privileged functions. This is a pre-existing security review item and must be triaged function-by-function; blindly revoking access could break current attendance and application workflows.
- The current `profiles` policy is intentionally private (self or owner read). Do not broaden it for search. Search must use a purpose-built, narrow public projection/RPC or Edge Function that enforces discoverability, account status, blocks, and field allowlists.
- The existing `employee_code` uniqueness is currently table-local; the platform-wide username requirement must be enforced globally in a dedicated identity namespace/unique index after collision analysis, while employee codes remain company-scoped.

### Tenant migration implications

The first database migration must establish a canonical company record for the existing business and map every existing profile and operational row to that company before any second company can be onboarded. Because all 58 current tables lack a tenant key, the migration inventory must classify each table as (a) company-owned, (b) user-owned, (c) platform-global/reference, or (d) derived/audit data. Foreign-key chains and trigger/RPC behavior must be mapped so tenant identity cannot be forged or changed by clients. RLS policies must then verify active membership in the row's company for every read/write path, including nested child tables and privileged functions.

No tenant columns, records, policies, grants, functions, or live data were changed. The above are findings and design requirements only.


## Relationship, trigger, view, and RPC dependency audit (read-only, 2026-12-05)

### Referential integrity
- The live schema contains 100 foreign-key constraints across 51 child tables and 18 referenced tables.
- Most operational records reach a person through `profiles.id`; many child tables reach their parent record through a second FK. Tenant enforcement must validate the tenant of both sides of each relationship, not only the row being written.
- Examples of critical chains: `daily_reports -> profiles`, `daily_report_customers -> daily_reports -> profiles`, `daily_report_customer_apps -> daily_report_customers`; `employee_customers -> profiles/master_customers/ad_campaigns`, `employee_customer_apps -> employee_customers`; `sales_transactions -> profiles`, `customer_sale_executions -> sales_transactions/employee_sale_requests/master_customers`; and notes/chat/reactions/replies through their parent rows.
- Before tenant migration, inventory and reconcile all composite/atypical FKs. The current catalog includes unusual multi-column constraints around employee chat reply threading and employment terms acknowledgements/responses; do not drop or rewrite these as part of a broad automated migration.

### Trigger dependency groups
- Attendance: attendance insert/update triggers apply deductions and mirror late-attendance alerts.
- Sales/customer identity: employee customer intake/normalization, synchronization to master customer records, app synchronization, identity-conflict tracking, and assignment alerts.
- Employee communications: note sharing scope, note due guards, note reaction alerts, manager/deduction/smart-message mirroring into employee chat.
- HR/policy: leave-limit enforcement, employment-term publication/immutability, and policy vote processing.
- Platformization must preserve trigger behavior while ensuring each trigger derives tenant identity from trusted parent ownership and cannot synchronize records across tenants. Trigger functions must be audited individually before any tenant-aware rewrite.

### Views and derived data
The public schema includes views such as `campaign_summary`, `master_app_summary`, `master_customer_employee_apps`, `monthly_company_sales_performance`, `monthly_employee_sales_performance`, and `owner_customer_overview`. Several are company-wide or owner-oriented aggregations. Each view must be reviewed for invoker/definer security behavior and tenant filtering; adding tenant columns to base tables alone does not make existing aggregates tenant-safe.

### Security-definer RPC review
- The 10 security-definer functions with anon execute grants are not all equivalent. Some explicitly require `auth.uid()` and bind the requested employee to the caller (e.g. daily-report eligibility, attendance check-in/out, employee ownership, active-employee checks, avatar update); one admin-oriented voting function checks owner role. Others, including a missing-checkout notification helper, need closer review of why anonymous execution is granted and whether it is intended.
- Do not mass-revoke EXECUTE grants. Build an explicit per-function matrix of caller identity, tenant scope, input validation, side effects, search_path safety, and required grants, then test existing workflows before changing any grant.
- Some security-definer functions set `search_path` to `public` only; others use an empty or explicit path. Any rewrite must schema-qualify objects and use a safe fixed search_path to avoid object-shadowing risks.

### Global username uniqueness — existing state
The live `profiles` table already has two unique indexes enforcing case-insensitive username uniqueness: `profiles_username_global_unique_idx` on `lower(btrim(username))` and `profiles_username_lower_uidx` on `lower(username)`. The first also trims whitespace. This means global uniqueness is already enforced at the database index level for the existing profile namespace; do not add a third index. The two overlapping indexes are redundant candidates for a later reviewed cleanup, not an immediate change. `employee_code` currently has a unique index on the table and must become company-scoped only after tenant identity is introduced and collisions are checked.

## Proposed tenant classification and migration sequence (proposal only)

### Classification
- Company-owned operational data: attendance, schedules, leave, reports, campaigns, sales, employee customer records, assignments, deductions, HR terms, company targets, notes/tasks, manager alerts, work-policy content, custom sections/records, and employee chat/preferences. These require a direct tenant key or an unambiguous, enforced path to a tenant-owned parent.
- User-owned identity/preferences: `profiles` identity and personal settings, avatar, chat preferences, push subscriptions. A person may eventually have multiple memberships; user identity must not be duplicated per company. Membership-specific role, employee code, employment status, and job title belong in `platform_memberships`, not in the global identity row.
- Company configuration: `company_settings` must transition from a single-row singleton assumption to one settings record per company; app-wide settings must be classified key-by-key as platform-global or company-specific.
- Platform-global/reference data: application/reference catalogs only if confirmed to be shared; otherwise clone or scope them per company. This classification must be explicit rather than inferred from table names.
- Derived/audit data: views, summary data, notifications, audit rows, and trigger-created records inherit tenant scope from their source row and must not be independently exposed without tenant filtering.

### Safe rollout order
1. Freeze a baseline: schema dump, row counts, constraints, policies, grants, trigger definitions, function definitions, view definitions, and storage bucket policies.
2. Add the platform company registry and memberships in a non-production migration branch; create one canonical company for the existing operation and map the current owner/employees to it.
3. Add nullable tenant keys to company-owned root tables first, backfill every existing row to the canonical company, validate zero unmapped rows, then enforce NOT NULL and tenant-aware unique constraints.
4. Propagate tenant identity to dependent tables with composite foreign keys or validated parent joins; reject mismatched parent/child company IDs. Preserve all existing IDs and business history.
5. Rewrite RLS around active membership and role within the row's company; test owner, employee, suspended member, unrelated tenant, anonymous, and platform moderator separately.
6. Rewrite triggers, RPCs, views, Edge Functions, Storage policies, Realtime publication access, and frontend queries to carry tenant context from trusted membership. Client-supplied company IDs are never authority.
7. Introduce global search through a dedicated allowlisted RPC/Edge Function. It returns only public fields for discoverable active profiles/companies and applies block/visibility rules; never query the private `profiles` table directly from global search.
8. Run regression tests for all current workflows and tenant-crossing negative tests. Only then enable multi-company onboarding behind a feature flag.

### Explicit unresolved checks before a production SQL proposal
- Export and review complete table definitions and all constraints, including check constraints, unique constraints, generated columns, and composite FKs.
- Review all 192 RLS policies in table groups with the full policy expressions and test cases, not just policy counts.
- Inspect Storage bucket/object policies and Edge Function authorization, including employee account create/reset/update and attendance endpoints.
- Inspect Realtime publications and subscriptions, scheduled jobs, and any external integrations that bypass normal RLS.
- Confirm how the existing company is represented in application configuration and whether all 58 tables contain only this company's operational data.

**No live database objects, policies, grants, records, or deployments were modified. This section is an engineering proposal, not executable migration SQL.**


## Storage, Realtime, Edge Function, and RLS surface audit (read-only, 2026-12-05)

### RLS policy shape
- The 192 public policies are spread across the 58 public tables. The current policy model repeatedly delegates company-wide access to `is_owner()` and employee self-access to `auth.uid()`. Those predicates are single-company assumptions; future policies must bind each row to the active company membership and then apply the existing role/ownership rule inside that tenant.
- Do not replace all `is_owner()` calls with a broad platform-admin check. A platform moderator/admin must not inherit company owner access to attendance, sales, customers, payroll/terms, notes, or private chat.
- Parent/child tables require tenant-consistent policies. For example, access to `daily_report_customer_apps` must prove access to its customer and report, and access to chat reactions/replies must prove access to the parent message/thread.

### Storage
- Current object policies use the single-company helpers `is_owner()` and `is_active_employee()`, or user-ID folder prefixes.
- `company-media` has public read. This is suitable only for intentionally public assets; it must not become a container for private company documents when multiple companies are onboarded.
- `employee-chat-files` access is currently based on owner or a user-ID folder prefix. A future direct-message model must authorize file reads/writes through conversation membership, not merely uploader identity.
- `employee-signatures` is scoped to the owner or the employee's own user-ID folder. Preserve its private status and make company membership/authorized HR access explicit.
- Storage object names and bucket policies need a tenant-aware path/authorization scheme; bucket names alone do not isolate companies.

### Realtime
Current `supabase_realtime` publication includes `customer_sale_executions`, `employee_chat_messages`, `employee_daily_notes`, `employee_note_reactions`, `employee_note_replies`, and `employee_sale_requests`. Realtime subscriptions must be tested for tenant leakage and remain subject to table RLS. New social messages should be published only after conversation-member authorization is implemented.

### Edge Function sample reviewed: `admin-create-employee`
- The function has JWT verification disabled at the gateway but explicitly validates the bearer token with `auth.getUser`, then checks that the caller has an active `owner` profile using the service-role client. It validates username/code/name/password and relies on database uniqueness as the final race-safe guard; profile insert failure triggers Auth user cleanup.
- This is a manual-auth pattern, not an unauthenticated endpoint. It must be retained or strengthened deliberately during multi-company conversion: replace global owner assumption with an authorized company membership role, set the membership/company from trusted server-side context, and never accept a client-supplied company ID as proof of authority.
- The employee-code check and username pre-check are convenience checks only; the unique database constraints remain the authoritative concurrency protection. The username lookup should normalize consistently with the database index.

### Next security implementation artifact
Before generating the full migration SQL, create a per-table tenant map containing: ownership class, tenant root or derivation path, parent FK chain, existing RLS predicate, triggers, views/RPC dependencies, storage/realtime exposure, backfill source, and negative cross-tenant test. This is required to avoid breaking the existing attendance, sales, HR, and messaging workflows.


## Initial 58-table tenant ownership matrix (proposal only)

| Existing table | Proposed ownership / tenant derivation | Notes |
|---|---|---|
| `ad_campaigns` | Company-owned root | `created_by` is an actor, not tenant authority |
| `app_settings` | Unclassified key-by-key | Split platform-global keys from company configuration |
| `application_types` | Company catalog by default; global only if deliberately shared | Avoid one company's custom catalog changing another's |
| `attendance` | Company-owned; derive from `employee_id -> membership` | GPS and attendance remain private |
| `attendance_deduction_settings` | Company-owned configuration | One configuration set per tenant |
| `company_settings` | Company-owned root/configuration | Replace singleton assumption with company FK |
| `custom_sections` | Company-owned root | |
| `custom_fields` | Child of `custom_sections` | Enforce same-tenant section |
| `custom_records` | Child of `custom_sections`; creator is actor | Enforce same-tenant section and creator membership |
| `customer_assignments` | Company-owned; employee and master customer must share tenant | Validate both assignee and assigner memberships |
| `customer_identity_conflicts` | Company-owned; derive through employee customer and master customer | Do not permit cross-company customer identity matching |
| `customer_sale_executions` | Company-owned; validate employee, sale request, transaction, and master customer tenant | All linked records must resolve to the same tenant |
| `daily_report_customer_apps` | Child of daily-report customer | Parent chain determines tenant |
| `daily_report_customers` | Child of daily report | Parent chain determines tenant |
| `daily_report_deduction_settings` | Company-owned configuration | |
| `daily_report_deferrals` | Company-owned; employee and creator are tenant members | |
| `daily_report_exemptions` | Company-owned; employee and creator are tenant members | |
| `daily_reports` | Company-owned; employee and campaign must share tenant | |
| `employee_chat_messages` | Company-owned legacy thread; employee and sender must be members | Preserve legacy owner/employee thread; new DMs use separate conversation tables |
| `employee_chat_preferences` | User-owned preference | Identity preference, not company membership |
| `employee_chat_reactions` | Child of chat message; reactor must be authorized thread participant | |
| `employee_customer_apps` | Child of employee customer; catalog item must be same tenant or approved global reference | |
| `employee_customers` | Company-owned; employee, campaign, master customer, source report same tenant | Sensitive customer information |
| `employee_daily_notes` | Company-owned; author and permitted audience must be members | Preserve public/private sharing only within intended scope |
| `employee_days_off` | Company-owned; employee and creator are members | |
| `employee_deduction_notifications` | Child of deduction and employee | |
| `employee_deductions` | Company-owned; employee is a member | |
| `employee_employment_acknowledgements` | Company-owned; terms and employee must belong to same tenant | Preserve composite relationship integrity |
| `employee_employment_responses` | Company-owned; terms and employee must belong to same tenant | Preserve composite relationship integrity |
| `employee_employment_terms` | Company-owned; employee and creator are members | Compensation and terms are private HR data |
| `employee_leave_settings` | Company-owned; employee is a member | |
| `employee_note_audience` | Child of note; audience user must be eligible member | |
| `employee_note_reactions` | Child of note; reactor must be eligible member | |
| `employee_note_replies` | Child of note; employee/owner actor must be same-tenant participants | |
| `employee_push_subscriptions` | User-owned device endpoint | Notification payload must still respect company membership and authorization |
| `employee_sale_requests` | Company-owned; employee and reviewer are members | |
| `employee_smart_message_deliveries` | Company-owned; recipient is a member | |
| `employee_smart_messages` | Company-owned; target employee is a member | |
| `employee_task_settings` | Company-owned; target employee and creator are members | |
| `employee_task_settings_audit` | Company-owned; target employee and changer are members | |
| `employee_work_schedules` | Company-owned; employee is a member | |
| `leave_requests` | Company-owned; employee and reviewer are members | |
| `leaves` | Company-owned; employee and reviewer are members | |
| `manager_alerts` | Company-owned; employee target and actor scope must be validated | |
| `master_customer_apps` | Child of master customer; application catalog must be same tenant or approved global | |
| `master_customers` | Company-owned customer identity | Never globally share customer records between companies by default |
| `monthly_company_targets` | Company-owned root | Unique key becomes (company_id, month_start) |
| `monthly_employee_targets` | Company-owned; employee is a member | Unique key becomes (company_id, employee_id, month_start) |
| `profiles` | Global person identity | Move company role, employee code, job title, employment status to memberships; retain global username uniqueness |
| `sales_transactions` | Company-owned; employee and creator must be members | |
| `work_policy_acknowledgements` | Company-owned; release and employee must share tenant | |
| `work_policy_articles` | Child of work-policy release | |
| `work_policy_proposals` | Company-owned; base release/article and creator must share tenant | |
| `work_policy_releases` | Company-owned root | Published-version uniqueness becomes tenant-scoped |
| `work_policy_round_members` | Child of vote round; employee must be tenant member | |
| `work_policy_vote_rounds` | Child of proposal | |
| `work_policy_votes` | Child of vote round; voter must be eligible tenant member | |
| `work_schedules` | Company-owned; employee is a member | |

This matrix is an initial ownership classification based on current column names and FK relationships. It is not a final DDL plan: each row still requires validation against actual data, all constraints, policies, triggers, and frontend/Edge Function usage. In particular, global-vs-company scope for `app_settings` and `application_types` must be decided explicitly before migration.
