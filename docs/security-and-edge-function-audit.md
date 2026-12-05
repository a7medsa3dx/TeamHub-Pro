# Security and tenant-conversion audit — verified findings

**Snapshot:** 2026-12-05  
**Environment:** read-only inspection of Supabase project `xksqddhhnrpmutkxjjaj` and deployed Edge Function sources.  
**Scope:** targeted review of privileged routines, triggers, RLS assumptions and five account/attendance Edge Functions. This is not a full penetration test.

## Confirmed structural findings

### 1. Employee creation has a hard five-account ceiling

Deployed `admin-create-employee` version 3 validates:

```ts
!/^EMP00[1-5]$/.test(employee_code)
```

It therefore rejects EMP006 and all future employee codes. It also checks employee-code uniqueness against global `profiles`, derives the Auth email from the code, and creates only the legacy `employee` profile role. This function has no company-membership context. A simple regex removal would not solve the required SaaS lifecycle.

### 2. Attendance rules are partly hard-coded in the Edge Function

Deployed `employee-attendance` version 17 contains:
- a fixed Friday schedule map for EMP001–EMP005;
- a hard-coded 70-meter office radius rather than consistently resolving a tenant's configured value;
- a wildcard `Access-Control-Allow-Origin: *`;
- profile authorization based on legacy `role='employee'` and `active=true`.

The source also contains the office-location accuracy gate. The function must be redesigned around company membership, company timezone, schedules and attendance policy stored for that company. CORS must be narrowed to approved app origins, but CORS is not a substitute for authorization.

### 3. Login is tied to the legacy global employee-code/email scheme

Deployed `employee-login` version 7:
- looks up a global username and then a global employee code in `profiles`;
- derives the Auth email from `employee_code`;
- special-cases `ADMIN001` to a hard-coded email;
- authenticates using password and only then checks the profile's `active` flag;
- returns only the legacy profile identity, with no company selection or membership claims.

The replacement login flow must resolve a global identity, validate an active membership in the selected company, and return a server-trusted company context. It must not trust a company ID supplied by the browser without membership validation.

### 4. Account-management functions are legacy owner/profile based

- `admin-create-employee` version 3: owner authorization reads `profiles.role` and `profiles.active`; fixed employee-code regex; creates Auth user and profile.
- `admin-reset-employee-password` version 3: owner authorization reads legacy role/active; target selection is a profile with role `employee`; no company membership scope.
- `employee-account-update` version 4: allows only active `employee` profiles (not the owner) to change a username in global `profiles`; collision checks both username and employee code globally.
- `admin-reset-employee-password` version 3: enforces only an 8-character minimum, not the requested uppercase-plus-digit rule; it selects target profiles by `role='employee'` but does not check the target's active status.

These must be replaced as a coherent identity/membership lifecycle, not patched independently. Password policy must be centrally validated on server-side account creation and reset (minimum 8 characters, uppercase letter and digit as currently requested for the platform).

### 5. SECURITY DEFINER routines encode single-company assumptions

Read-only catalog/source review confirmed the following examples:

| Routine | Current assumption | Required tenant conversion |
|---|---|---|
| `check_in`, `check_out` | Resolve one singleton `company_settings` row and employee schedule by user ID | Resolve authenticated active membership, company settings, timezone and schedule within same company |
| `assign_customers` | Owner-only; checks employee profile and inserts assignments without company key | Check manager permission and ensure target employee and every customer belong to same company |
| `add_customer_to_master` | Owner-only; merges employee customer into global master customer by phone | Company-scoped customer identity; no implicit cross-company customer merge |
| `approve_employee_sale_request` | Owner-only; joins global customer/application tables and writes transaction/execution | Validate request, employee, customer and app belong to one company; preserve idempotency |
| `team_sales_overview` | Owner-only; aggregates all active employee profiles | Company-manager/team-leader scope and tenant-filtered aggregation |
| `employee_sales_contribution` | Aggregates global company sales and current employee sales | Tenant-aware company total and member-only employee result |
| `start_work_policy_vote` | Snapshots every active non-owner profile | Snapshot eligible active memberships in the same company |
| `process_work_policy_vote` | Calculates release version across global policy rows | Version sequence per company |
| `set_employee_task_setting` | Primary-owner-only; employee lookup by profile ID | Company permission + same-company membership check |
| `can_see_note` | Visibility depends on note owner, legacy owner role, shared flag and audience user ID | Resolve note company and audience membership; preserve private/public semantics |
| `sync_customer_identity_row` | Searches/merges global master customers | Keep identity reconciliation tenant-local unless explicit approved sharing exists |

A SECURITY DEFINER routine bypasses normal caller RLS for its internal SQL. Its own checks must validate actor membership, tenant ownership and resource scope.

### 6. SECURITY DEFINER inventory needs deeper review

The live catalog lists 64 public routine signatures (including overloads); many are SECURITY DEFINER. Several use `search_path=public`; some deliberately use an empty search path. This audit does not classify every routine as vulnerable. The full review must inspect body, execute grants, ownership, search_path, caller identity checks and all referenced rows for every signature.

### 7. Trigger and policy conversion is not optional

The latest read-only catalog query on 2026-12-05 contains:
- 58 public tables, all 58 with RLS enabled;
- 192 public RLS policies (all assigned to `authenticated`);
- 33 user-defined public triggers (excluding PostgreSQL internal triggers);
- 10 Storage policies;
- 6 public views, all six configured with `security_invoker=true`;
- 150 public indexes;
- 64 public routine signatures, of which 44 are `SECURITY DEFINER`.

Triggers that create alerts, mirror messages, update master customers, apply deductions or advance policy releases can accidentally cross tenant boundaries unless they preserve and validate the company ID. Every policy and view must be rebuilt around memberships and resource scope.

## Additional implementation issue found in repository quality checks

The existing workflow only ran on `main` and the production smoke test targeted the retired `el-lithy-group.pages.dev` address. The development branch would not automatically receive static validation. The workflow was updated on this feature branch to:
- run static validation on `main` and `feature/social-platform-foundation`;
- run production browser smoke only on `main`;
- target `https://teamhub-pro.pages.dev` for production smoke.

This is a repository-only CI correction. No deployment was triggered by this audit.

## Required remediation sequence

1. Create an isolated development Supabase project and restore a scrubbed or controlled backup.
2. Add company and membership schema, then migrate one test tenant with deterministic UUID mapping.
3. Refactor all privileged routines and triggers with company-scoped composite references.
4. Replace RLS and Storage policies; add automated cross-tenant negative tests.
5. Refactor all seven Edge Functions and client calls as one versioned API contract.
6. Add tenant-aware Realtime and push dispatch.
7. Validate existing C GROUP workflows and reconcile all records before any production cutover.

### Additional routine-grant finding

Catalog inspection found 10 `SECURITY DEFINER` public routine signatures that are executable by the `anon` database role: `can_employee_submit_daily_report`, `check_in`, `check_out`, `employee_owns_customer`, both `employee_sales_contribution` overloads, `is_active_employee`, `notify_missing_checkout`, `set_my_avatar_url`, and `start_work_policy_vote`. Source spot-checks confirmed caller/owner checks in these bodies (for example `auth.uid()`, active profile checks, or `is_owner()`), so this is not by itself proof of an unauthenticated data leak. However, anonymous EXECUTE is unnecessary for authenticated employee operations and should be narrowed in a reviewed migration after verifying every client call path and trigger dependency.

Three SELECT policies use `qual=true` for `app_settings`, `company_settings`, and `monthly_company_targets`. This is consistent with the current single-company application model but must become explicit company membership/resource scope before multi-tenant activation.

### Username enforcement already partly exists in production

The live `profiles` table has a valid unique expression index named `profiles_username_lower_uidx` on `lower(username)`, and the latest aggregate preflight found no missing or case-insensitive duplicate usernames among six profiles. The column is still nullable and has no normalization trigger. The proposal was updated to reuse an equivalent existing unique index instead of creating a duplicate one.
### Supabase Security Advisor snapshot — 2026-12-05

The live Security Advisor returned these warnings (read-only check):
- 10 public `SECURITY DEFINER` signatures are executable by `anon` (same functions listed above).
- 22 public `SECURITY DEFINER` signatures are executable by `authenticated`; this is not automatically a defect, but every function must be checked for actor, role, and resource authorization.
- `pg_net` is installed in the exposed `public` schema.
- Auth leaked-password protection is disabled.

No advisor remediation was applied. The function grants require call-site and trigger dependency review; moving `pg_net` or changing Auth password-protection settings also requires a separately reviewed production change.
## 8. Exact deployed Edge Function inventory — read-only source retrieval

The current deployed source was retrieved directly from Supabase on 2026-12-05. No function was changed.

| Function | Deployed version | JWT gateway | Confirmed behavior / risk to address |
|---|---:|---|---|
| `employee-login` | 7 | Off; function validates token-less login payload | Accepts `username` **or** `employee_code` fallback; resolves Auth email from employee code; hard-coded ADMIN001 email; active flag checked after password sign-in. |
| `admin-create-employee` | 3 | Off; function validates owner bearer token | Hard ceiling `EMP001–EMP005`; no username required; global profile employee-code lookup; legacy owner profile authorization. |
| `employee-account-update` | 4 | Off; function validates bearer token | Employee-only; owner cannot use this route; global username/code collision checks; no company membership scope. |
| `admin-reset-employee-password` | 3 | Off; function validates owner bearer token | Password length only (8); missing uppercase/digit server validation; target is a legacy employee profile without company scoping. |
| `employee-attendance` | 17 | Off; function validates bearer token | Wildcard CORS; hard-coded 70m radius; Friday schedule map only for EMP001–EMP005; company settings are singleton; authorization uses legacy profile role/active. |
| `push-dispatch` | 2 | Off; uses private dispatch-secret RPC/header | Dispatches by global user IDs; task reminders and chat push do not carry a company context; must be tenant-scoped before multi-company release. |
| `send-chat-push` | 3 | On | Wildcard CORS; sender ownership is checked; employee-to-owner recipient resolution queries globally active owners; no tenant conversation/membership check. |

### Exact account-flow compatibility gates

The proposed feature-branch replacements for the four account functions are not production-compatible until the global username column is populated and the database uniqueness/not-null proposal is approved and applied. The current live `profiles.username` is nullable and has only a format check; it has no global unique index. Do not deploy the replacement login/create/update functions before that schema transition.

The attendance and push functions remain legacy-only in the current proposal slice. Their conversion requires a company-scoped attendance and push contract, not just CORS or regex edits.

## Production safety

No live schema, data, RLS policy, function, Storage bucket, secret or deployment was changed during this audit. The updated CI workflow and smoke-test URL exist only on `feature/social-platform-foundation`.
