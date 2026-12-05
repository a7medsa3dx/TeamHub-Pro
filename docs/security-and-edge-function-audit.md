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
- `employee-account-update` version 4: allows active employee to change a username in global `profiles`; collision checks username and employee code globally.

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

The live catalog snapshot contains:
- 47 public triggers;
- 192 public RLS policies;
- 10 Storage policies;
- 6 views.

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

## Production safety

No live schema, data, RLS policy, function, Storage bucket, secret or deployment was changed during this audit. The updated CI workflow and smoke-test URL exist only on `feature/social-platform-foundation`.
