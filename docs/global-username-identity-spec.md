# Global username and login identity specification

**Status:** required identity contract for TEAMHUB PRO; design only until the current profile DDL and existing username values have been verified. No live database changes have been made.

## Non-negotiable product rule

Every human account has exactly one globally unique username for the entire TEAMHUB PRO platform. Two different people can never own the same username, even when they belong to different companies. A username is not an employee code and is not scoped to a company.

- Uniqueness is global across all accounts and companies.
- Comparison is case-insensitive: `Ahmed`, `ahmed`, and `AHMED` are the same username.
- Leading/trailing whitespace is normalized; whitespace-only usernames are rejected.
- The database enforces uniqueness on a canonical normalized value. UI availability checks are advisory only; the database constraint is authoritative and handles concurrent signup/rename attempts.
- Usernames are reserved atomically during signup/invitation activation. A failed account creation must not leave a username reservation behind.
- A username cannot be silently reassigned to another person after account suspension, company departure, or account deactivation. Reuse requires an explicit platform identity lifecycle policy; default is never to recycle.
- A user may belong to multiple companies while retaining the same global username and authentication identity. Each company membership has its own employee code, role, department/team and employment state.

## Login behavior

1. The login screen accepts the global username and password (not employee code as a substitute).
2. A trusted server-side resolver finds the one global identity by normalized username.
3. Authentication verifies the password through Supabase Auth; no password lookup or storage in application tables.
4. The server then checks account-level status and active company memberships.
5. If the user has one active company, the server may select it; if there are multiple, the user chooses an active company from memberships they actually hold.
6. Every subsequent API/RPC/Edge Function request validates the selected company against the authenticated user's active membership. A browser-supplied company ID alone is never authority.
7. Disabled/suspended accounts and users without an active membership are denied with a clear localized message. A username collision must never route a login to another person's account.

## Signup, invite, rename and recovery

- Public signup checks availability but the final insert/claim relies on a database unique constraint.
- Company invitations attach an existing global identity or create a new one through a trusted server flow; they must not create duplicate people just because the same person joins another company.
- Username changes require an authenticated session, re-authentication or equivalent step-up verification, server-side validation, and an audit event. The old username becomes unavailable by default.
- Password reset uses the verified identity and Supabase Auth reset flow; it must not reveal whether an arbitrary username exists.
- Account suspension preserves identity ownership. Company membership suspension affects only that company unless the global account itself is suspended.

## Data model decision

Keep the global identity anchored to the existing `auth.users.id` / `profiles.id` relationship. Company-specific employment fields move to `company_memberships`. The authoritative username should be represented once per global user and protected by a unique canonical key (for example, a dedicated global identity table with `user_id` as its primary key and `username_normalized` as a global unique key), or by a verified equivalent constraint on `profiles` if its current shape supports the required semantics.

Do not add a second username source of truth. Before selecting the exact implementation:
- inspect the exact `profiles` DDL, existing username values, unique constraints and all code paths that read/write username;
- produce a collision report after canonical normalization (including case-only duplicates);
- define safe handling for legacy employee codes and ADMIN001 login compatibility;
- test two concurrent claims for the same normalized username and prove exactly one succeeds;
- test the same username cannot be claimed by a user in a second company;
- verify username rename, suspension, reactivation, multi-company membership and password reset end-to-end.

## Security requirements

- Never trust username, role, company ID, active status or permission claims from user-editable auth metadata.
- Never expose service-role credentials to the browser.
- Resolve username to identity only on the server; return generic login errors to avoid account enumeration.
- Enforce account status, membership status, company status and permissions server-side on every protected operation.
- Rate-limit login and username availability/claim endpoints; audit sensitive identity changes without logging passwords or tokens.

## Acceptance criteria

- [ ] Global uniqueness is enforced by PostgreSQL, not only JavaScript.
- [ ] Case variants collide.
- [ ] Two different companies cannot reuse the same username.
- [ ] Same person can join multiple companies without duplicate Auth users or duplicate global profiles.
- [ ] Employee codes can repeat across companies but not within one company.
- [ ] Login uses username + password and resolves one identity unambiguously.
- [ ] Multi-company users select only memberships they own.
- [ ] Suspended account/membership/company access is denied at the correct scope.
- [ ] Concurrent signup/rename attempts cannot create duplicate usernames.
- [ ] Existing C GROUP accounts and login continue to work after a rehearsed migration.
