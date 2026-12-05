# Edge Function source review — feature branch

**Reviewed:** 2026-12-05  
**Branch:** `feature/social-platform-foundation`  
**Scope:** source files present in this branch plus the read-only deployed-function findings recorded in `security-and-edge-function-audit.md`. This is a source review, not a penetration test. No function was deployed and no live Supabase resource was changed.

## Repository source availability

The feature branch contains source for:
- `employee-login`
- `admin-create-employee`
- `admin-reset-employee-password`
- `employee-account-update`

The branch tree did **not** contain tracked source for:
- `employee-attendance`
- `push-dispatch`
- `send-chat-push`

Their deployed versions were previously inspected read-only and are summarized below. Before replacing them, retrieve and version the exact deployed source and all caller contracts.

## Function-by-function findings

### employee-login (proposed branch source)

- Accepts username only; explicitly rejects employee-code login.
- Normalizes username to lowercase and validates the 3–30 character contract.
- Resolves the Auth email server-side by immutable profile UUID; never returns the email.
- Uses password sign-in and confirms the returned Auth UUID matches the profile UUID.
- Checks `profiles.active` after password authentication and returns a localized `ACCOUNT_SUSPENDED` response.
- CORS allows the current TeamHub Pro and legacy Pages origins.
- **Not multi-tenant ready:** it selects only legacy profile fields and has no active-company selection, membership lifecycle check, or company-scoped session context.
- **Cutover dependency:** global username uniqueness/not-null and the new identity/membership model must be safely established before this becomes the production login route.

### admin-create-employee (proposed branch source)

- Validates a bearer session and requires an active legacy `owner`.
- Accepts generic company-code-shaped values (3–20 uppercase letters/digits/underscore/hyphen), unlike the deployed v3 five-code ceiling.
- Requires a globally unique username and a password with at least 8 characters, one uppercase English letter, and one digit.
- Creates Auth identity, then profile; deletes the Auth identity if profile insertion fails.
- Preserves the legacy employee-code-derived Auth email convention for compatibility.
- **Not multi-tenant ready:** owner authorization and duplicate checks are global `profiles` queries; creates only legacy `employee`; no company membership, manager/team-leader role, company-scoped employee-code uniqueness, invitation or lifecycle handling.
- **Cutover dependency:** must not be deployed as a standalone regex fix. It needs the approved membership/role/onboarding contract and a deterministic identity migration.

### admin-reset-employee-password (proposed branch source)

- Validates bearer session and active legacy owner.
- Validates target UUID and password policy (8+, uppercase English letter, digit).
- Restricts target role to legacy `employee`.
- Reads the target's `active` field but does not currently reject inactive targets. This does not itself restore login access because login separately blocks inactive profiles, but the behavior should be made explicit and tested.
- **Not multi-tenant ready:** no company membership scope, manager/team-leader permission, or target-company verification.

### employee-account-update (proposed branch source)

- Validates bearer session and active profile.
- Allows active legacy owner and employee profiles to update username.
- Normalizes and validates username; checks duplicates excluding the current UUID and handles unique-index race errors.
- **Not multi-tenant ready:** updates global legacy `profiles` without membership context; global uniqueness is a proposal contract and must be reconciled with live nullable username state before deployment.

### employee-attendance (deployed legacy v17; branch source absent)

The read-only deployed audit confirms the current implementation uses:
- a fixed Friday schedule map for EMP001–EMP005;
- a hard-coded 70-meter radius in one path;
- singleton `company_settings`;
- legacy profile role/active checks;
- wildcard CORS.

The proposal RPCs in `006`, `007`, and `008` are not a deployed replacement. A migration must map existing C GROUP schedules, exceptions, leaves, open attendance sessions and breaks before any cutover. Company geofence and membership attendance-exemption controls must be consumed by the server-side attendance action, not trusted from browser state.

### push-dispatch v2 and send-chat-push v3 (deployed legacy; branch source absent)

The read-only audit confirms both require a tenant-aware redesign:
- dispatch recipient resolution must be company/membership scoped;
- task reminders and chat pushes must carry a validated company/conversation context;
- chat recipient authorization must verify an accepted conversation or same-company relationship;
- no platform or manager role may obtain cross-company operational push visibility by default.

## Caller and dependency inventory — still open

The monolithic `index.html` is approximately 1.29 MB. The automated repository code-search connector did not return indexed call-site matches for the function invocation strings. Therefore the browser invocation sites, payload shapes, retry behavior and UI error handling are **not yet verified**.

Before changing any Edge Function, add a deterministic source-level call-site inventory from the exact feature-branch `index.html` and compare every invocation's payload/response expectations against the replacement contract. Include:
- function name and invocation location;
- request fields and validation expectations;
- expected success and error payloads;
- session/token source;
- affected screens and roles;
- retry/idempotency behavior;
- whether the operation writes Auth, profile, attendance or business records.

## Release gates

- Keep all replacement functions in versioned proposal/source form until the database identity and membership migration is reviewed.
- Add Deno type checks and contract tests for all seven functions.
- Add negative tests for inactive accounts, cross-company IDs, role escalation, duplicate usernames, duplicate employee codes within a company, and unauthorized manager/team-leader actions.
- Test the complete account and attendance journeys against disposable PostgreSQL plus an isolated Supabase staging project.
- No live function deployment, schema mutation or Pages deployment without explicit approval.
