# Tenant foundation prototype

**Status: isolated-development proposal only. Not a production migration.**

The SQL file in this folder is deliberately outside `supabase/migrations/`. It has not been executed against the live C GROUP database and must not be copied into production as-is.

## What this first slice establishes

- A company tenant record with lifecycle status.
- Company-scoped memberships; employee codes are unique per company, with no EMP001–EMP005 pattern or numeric ceiling.
- Company-scoped roles and permission keys.
- Company-scoped departments, teams, and projects.
- Composite foreign keys that prevent a membership, role, department, or team reference from crossing company boundaries.
- RLS enabled on every new public table.
- A narrowly-scoped permission helper that uses `auth.uid()`, a fixed search path, and no user-editable metadata.
- Read-only client grants. There are no anonymous grants and no client-side write grants.

## Free automated test coverage

GitHub Actions starts a disposable PostgreSQL 17 service for each run. It creates minimal local stubs for Supabase Auth roles and `auth.uid()`, applies this proposal only to that temporary database, then checks schema grants, RLS catalog settings, and two-company tenant isolation (including a suspended membership).

This is real PostgreSQL execution, not a paid Supabase branch and not a full Supabase emulator. Supabase-specific staging tests are still required before any promotion.

## Deliberate limitations

This is a foundation slice, not a finished multi-tenant release:

1. It does not modify legacy tables, views, triggers, routines, storage policies, Realtime publications, or Edge Functions.
2. It does not backfill C GROUP users or business records.
3. It does not yet provision a company and its first owner atomically. That must be a reviewed server-side RPC with a one-time bootstrap path.
4. It does not yet define write policies. Client writes remain unavailable by design until each operation has a server-side permission check.
5. It does not expose platform-admin powers. Platform administration must remain separate from company membership and must not grant access to private operational data.
6. It does not migrate the singleton `company_settings` or any other legacy singleton configuration.
7. It does not implement cross-company social features.

## Required staging tests before promotion

Run these against an isolated Supabase branch/project with at least two companies and users:

- User A can read only their active company and memberships.
- User A cannot read Company B roles, permission rows, departments, teams, or projects.
- A suspended membership and a suspended company grant no tenant access.
- A company-A role or department cannot be attached to a company-B membership/team.
- The same employee code is allowed in two different companies but rejected twice in one company.
- Arbitrary employee codes (including EMP006 and non-numeric codes) are accepted.
- A role without a granted permission cannot read that permission-gated resource.
- A user cannot self-assign a role or membership using direct table writes.
- User-editable auth metadata cannot grant roles or permissions.
- No platform-admin identity can read private company operations solely because of platform status.

## Next implementation slice

1. Complete the disposable PostgreSQL integration tests and review their results.
2. Obtain an isolated Supabase development database/branch only if a free option is available (do not merge or reset production).
3. Add a transaction-safe company bootstrap RPC and initial owner role/permission seed.
4. Add explicit membership administration RPCs with authorization checks and audit events.
5. Add deeper Supabase staging coverage for tenant isolation, foreign-key boundaries, role escalation, and suspension.
6. Rehearse an explicit C GROUP mapping report against a snapshot before designing any legacy `company_id` backfill.
7. Only after all of the above: prepare a versioned migration and request review/approval before any live database change.

## Review notes

- The composite manager-membership foreign key intentionally uses the default RESTRICT behavior. A composite `ON DELETE SET NULL` would also attempt to null `company_id`, violating the tenant key invariant.
- The permission helper is SECURITY DEFINER only to avoid recursive RLS when checking membership/role permission rows. It is in the non-exposed `private` schema, has a fixed search path, derives the actor from `auth.uid()`, and its execute privilege is revoked from PUBLIC/anon.
- Recheck current Supabase documentation, Postgres version behavior, grants, and Supabase security advisors before any deployment.
