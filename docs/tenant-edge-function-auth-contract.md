# Edge Function tenant-authentication contract

Status: design review only. Existing deployed functions are intentionally unchanged.
Branch: `feat/platform-expansion-foundation`
Date: 2026-12-05

## Why this contract is required

The current seven Edge Functions predate company memberships. Several authorize a request using the global `profiles.role`, `profiles.active` and/or globally unique `profiles.employee_code`. That is compatible with the current single-company application but is not sufficient for a multi-company platform.

Do not partially deploy tenant-aware functions before the membership schema, frontend company context, and RLS/relationship migrations are ready. A mixed rollout can lock out existing users or authorize requests against the wrong company.

## Trusted identity and company context

1. Validate the bearer token with Supabase Auth `getUser(token)`; never trust a profile ID supplied in JSON.
2. Load the global profile by the authenticated user's UUID and require `profiles.active = true`.
3. Resolve membership from `company_memberships` using that profile UUID and the requested company context.
4. Require exactly one active membership for the selected `company_id`. A multi-company person must select a company explicitly; never silently choose the first membership.
5. Require the company itself to be active.
6. Resolve role, employee code, job title and membership status from the database membership row, never from request JSON, user metadata, or cached frontend state.
7. For owner/admin actions, check the required role on the same company membership as the target record.
8. When operating on a target employee or business record, prove its membership/row belongs to that same company before changing it.
9. Use service-role clients only after these checks; service-role access bypasses RLS and does not provide authorization by itself.
10. Return a generic authorization failure for unknown, suspended, ended or cross-company targets where revealing their existence would leak information.

The company ID in a request is a context selector, not proof of authority.

## Function-by-function contract

### employee-login

- Keep username globally unique and normalized case-insensitively.
- Username identifies one global person, not a company employee code.
- Authenticate against the stable Auth identity associated with the profile. Do not derive the Auth email from `employee_code`, because employee codes become company-scoped and may repeat in different companies.
- After authentication, return only active memberships and require explicit selection if more than one is available.
- Deny login when the global profile is inactive, even if one membership row is active.
- Deny access to a suspended/closed company or suspended/ended membership.
- Never accept employee_code as a login alias.

### admin-create-employee

- Resolve the caller's active membership and require owner/admin in the selected company.
- Normalize and check employee_code within that company; database unique index is the final authority.
- Normalize username and enforce global uniqueness; database unique index is the final authority.
- Create/reuse global person identity only according to a separately designed invitation/account-linking flow. Do not create a duplicate Auth identity for a person already registered globally.
- Create the company membership atomically with the identity operation, or use a compensating rollback with explicit cleanup for Auth user, profile and membership on any failure.
- Never accept role, status, company ownership, or verification flags from an employee-controlled request. Owner/admin assignment must be explicitly constrained.

### admin-reset-employee-password

- Resolve caller membership in the selected company and require owner/admin.
- Resolve target membership by both `company_id` and target profile UUID; require active or explicitly manageable status according to policy.
- Reset the global Auth identity only after proving target membership belongs to the caller's company.
- Never authorize from global `profiles.role = owner` alone.

### employee-account-update

- Authenticate the caller and require global profile active.
- Keep username update a global-person operation with database-enforced global uniqueness.
- Do not allow this endpoint to edit company membership role, employee code, status or company ID.
- Do not use a global profile role allowlist as the tenant authorization model; self-service profile fields should be explicitly allowlisted.

### employee-attendance

- Resolve the employee's selected active membership and company settings.
- Read schedules, leave/day-off, attendance rows and location policy using the same company ID.
- Validate target employee identity from the authenticated token, not request employee_id.
- Keep office radius, GPS accuracy, offsite eligibility and existing attendance rules unchanged during the tenant conversion.

### push-dispatch

- Resolve company from the event's trusted source row, not caller-supplied metadata.
- Resolve recipients through active memberships in that same company.
- Do not broadcast tenant-owned event details to global user/device records without checking membership.

### send-chat-push

- Prove sender, message, thread, recipient and company membership all align.
- Never choose a global owner as the recipient; select the owner/admin membership in the message's company.
- Keep device subscription identity global if required, but authorize delivery using company membership and user notification preferences.

## Login identity migration blocker

The current login function constructs synthetic Auth email addresses from employee codes (with a special hard-coded owner email). That design is incompatible with company-scoped employee codes and must be replaced before the platform permits duplicate employee codes across companies.

A safe migration must preserve every existing Auth UUID and password. Do not change Auth emails or user IDs as part of a schema-only migration. First inventory Auth identities and profile links, then design a reversible stable login-email/identity mapping and test it with existing accounts.

## Selected company session context

For Data API, RLS and Realtime requests, the selected tenant is resolved from the signed access-token `session_id`, which must still exist in `auth.sessions`. The context row is stored in a private schema and cannot be written by the browser. A single active membership may be selected automatically; multiple active memberships require the authenticated `set_current_company(company_id)` RPC.

Edge Functions use the service role and therefore bypass this RLS boundary. Each function must independently validate the bearer token, current session, global active profile, active company and active membership. If the request includes a company ID, treat it only as a requested context and prove the membership from the database. Never trust a client-provided role, employee code, company status or selected-company claim without the server-side membership lookup.

A company selection made in one browser session must not be treated as a global profile preference or copied to another device/session.

## Required negative tests

- Inactive global profile + active membership: denied.
- Active global profile + suspended membership: denied for that company.
- Person with two active memberships + no selected company: no implicit company chosen.
- Valid member of company A submits company B's employee UUID: denied.
- Company A admin attempts password reset for company B employee: denied without revealing target existence.
- Same employee code in A and B: permitted after scoped index migration; duplicate within A: rejected by database.
- Same username in A and B: rejected globally by database.
- Client forges role, status, employee_code, profile_id or company_id: no privilege escalation.
- Service-role query path repeats authorization checks because RLS is bypassed.
- Failed account creation leaves no orphan Auth user, profile or membership.
- Existing accounts retain the same Auth UUID and password through migration.

## Rollout gates

1. Confirm the stable Auth identity mapping and existing account inventory.
2. Apply membership foundation only after explicit production approval.
3. Deploy compatible function versions with backward-compatible response contracts.
4. Update the PWA to carry explicit selected-company context and handle multiple memberships.
5. Run all positive and cross-company negative tests on a disposable Supabase project.
6. Coordinate RLS, foreign-key, trigger, Realtime and Storage cutovers.
7. Only then enable second-company onboarding.

No Edge Function was modified or deployed as part of this review. This document does not authorize any production database or application change.
