# Global login identity transition — implementation design

Status: design only; no Auth users, passwords, email addresses or production database objects changed.
Branch: `feat/platform-expansion-foundation`
Date: 2026-12-05

## Current implementation (verified from tracked Edge Function)

`employee-login` currently:
- normalizes username and looks up one row in `profiles`;
- derives the Auth email from the global `profiles.employee_code`;
- uses a special hard-coded email for `ADMIN001`;
- calls `signInWithPassword` using that derived email;
- verifies that the returned Auth UUID equals `profiles.id`;
- rejects the login if `profiles.active` is false.

This works only while employee codes are globally unique and stable. It cannot remain the login identity once employee codes become company-scoped. The special owner email also proves that the derivation is not a complete reversible identity rule.

## Non-negotiable preservation rules

- Preserve every existing Supabase Auth user UUID.
- Preserve every existing password; do not reset, rotate, hash-copy or recreate credentials.
- Preserve the existing global username and its uniqueness.
- Preserve existing Auth email addresses during the first transition.
- Do not use employee_code as a global login identifier or as a source for synthetic Auth emails.
- Do not change the live login function until the mapping is fully populated, verified and the PWA response contract is ready.
- A failed or ambiguous mapping must stop rollout; never guess an email from employee_code.

## Proposed stable identity mapping

Introduce a private server-only mapping table, for example `auth_login_identities`:

| Field | Purpose |
|---|---|
| `profile_id uuid primary key references profiles(id)` | Stable person identity; one mapping per profile |
| `auth_user_id uuid unique not null` | Must equal the existing profile/Auth UUID |
| `auth_email text unique not null` | Exact current Auth email used by password sign-in |
| `mapping_status text` | pending / verified / blocked |
| `verified_at timestamptz` | Audit timestamp |
| `created_at, updated_at` | Audit timestamps |

The table must have RLS enabled, no client policies, no anon/authenticated table grants, and service-role-only access. The login function should query it using the service role only after validating and normalizing the username. Do not store passwords or password-derived material in this table.

A uniqueness constraint on both profile_id and auth_user_id prevents a person from being mapped to multiple Auth identities. Unique auth_email prevents two profiles being routed to the same Auth login address.

## Safe population procedure

SQL cannot reliably inspect the Supabase Auth user directory through ordinary application tables. Populate the mapping using a one-time trusted admin-side export/job that reads Auth users by UUID and current email, then joins them to `profiles.id`.

For each existing profile:
1. Find exactly one Auth user with the same UUID.
2. Read its current email exactly as stored; do not derive or rewrite it.
3. Confirm the profile username is globally unique and normalized.
4. Confirm the profile's Auth UUID match.
5. Insert a `pending` mapping, then verify it by attempting a non-destructive identity lookup (not a password reset).
6. Mark verified only when one-to-one matching is proven.

Abort the entire backfill if a profile has no Auth user, multiple candidate matches, duplicate Auth email, invalid email, or an unexpected UUID relationship. Report the affected profile IDs to an administrator without changing any account.

## Login transition

After all mappings are verified:
1. Lookup the profile by normalized globally unique username.
2. Require global `profiles.active = true`.
3. Load exactly one verified mapping for that profile; otherwise deny login with a generic error and log an internal diagnostic.
4. Call `signInWithPassword({ email: mapping.auth_email, password })`.
5. Require `data.user.id === profile.id === mapping.auth_user_id`.
6. Only after successful Auth sign-in, resolve company memberships. If the user has one active company membership, it can be selected automatically for backward compatibility. If multiple active memberships exist, return the available safe company choices and require explicit selection before loading company data.
7. Do not return the private Auth email or mapping row to the browser unless there is a separately justified product need.

The transition can retain the existing response shape for single-company users, with an optional membership/company context added in a backward-compatible manner. The PWA must be able to handle multiple memberships before multi-company accounts are enabled.

## Rollback

Keep the existing employee-code-derived login function version available until the mapping-based version passes staged tests. Rollback must restore the previous function version without altering Auth users, emails, UUIDs or passwords. Do not remove mapping rows during rollback.

## Test matrix

- Owner with special hard-coded email maps by Auth UUID to exact existing email.
- Ordinary employee whose Auth email is derived from employee code maps to exact current Auth email.
- Profile/Auth UUID mismatch: fail closed.
- Missing or duplicate mapping: fail closed.
- Duplicate Auth email: abort population.
- Username case/whitespace normalization: resolves the same global profile.
- Duplicate username across companies: rejected globally before identity lookup.
- Employee code duplicated across two companies: does not affect login routing.
- Inactive profile: denied even with verified mapping and active membership.
- One active membership: backward-compatible sign-in.
- Multiple active memberships: no arbitrary company selection.
- Existing password continues to authenticate without reset.
- Suspended membership/company: no access to that tenant after sign-in.

## Required rollout gates

1. Read-only inventory of all six current profile/Auth UUID/email pairs using the Auth Admin API.
2. Review the inventory with duplicate/missing/mismatch checks; do not print passwords or tokens.
3. Create mapping schema only after explicit approval of the exact production migration.
4. Populate and verify mappings without changing Auth accounts.
5. Test the mapping-based login function in a disposable Supabase project with cloned non-production test identities.
6. Deploy function and PWA compatibility in a coordinated, reversible release.
7. Only after all tests pass, allow employee codes to become company-scoped.

This design does not authorize applying a migration, populating the live mapping table, changing Auth email addresses, modifying passwords, deploying Edge Functions, merging branches or publishing a release.
