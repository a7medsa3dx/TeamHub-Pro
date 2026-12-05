# Global username identity contract

**Status:** reviewed design and isolated PostgreSQL proposal; not enabled in production.

## Identity rule

- Every human account has one global identity anchored to `auth.users.id` and `public.profiles.id`.
- Every identity must own one username. A username belongs to one person only and cannot be claimed by another person in any company.
- Username uniqueness is case-insensitive and global: `Ahmed`, `AHMED`, and `ahmed` are the same username.
- Usernames are normalized to lowercase by a database trigger, not merely by the UI.
- Allowed format: 3–30 ASCII letters, digits, dots, underscores, and hyphens.
- Database `NOT NULL` plus a unique expression index on `lower(username)` are authoritative. The unique index safely serializes competing claims, including simultaneous registration attempts.
- A disabled/suspended account does not release its username; it remains reserved to prevent impersonation.
- Company membership is separate: one person may belong to multiple companies, with a company-specific employee code in each company. Employee codes may repeat across companies; usernames may not.

## Verified current schema facts

A read-only catalog inspection of the live project on 2026-12-05 confirmed that `public.profiles` already has a nullable `username` text column with a format check, and `profiles.id` references `auth.users.id`. An aggregate read-only check found six profiles, all six already have usernames, and zero case-insensitive duplicate groups. The live database also already has a valid unique expression index on `lower(username)` (`profiles_username_lower_uidx`), but the column is still nullable and has no normalization trigger. No usernames were exposed in the audit output.

This is a point-in-time preflight only. Re-run it immediately before any production migration because the data can change.

## Login flow implications

Supabase password sign-in accepts an email or phone identifier, not an arbitrary username as a native password identifier. The app must resolve a submitted username to the owning auth identity on a trusted server-side path, then perform password authentication without exposing email addresses or allowing unauthenticated profile enumeration.

The resolver must normalize and validate the submitted username, resolve exactly one active global profile server-side, keep auth email/phone private, apply account status checks and rate limits, return generic failures, and never accept a company employee code as a substitute for the global username. The private Auth email/phone identifier is used only inside the trusted Edge Function and is never returned to the browser or exposed in profile/search responses.

The deployed `employee-login`, `admin-create-employee`, and `employee-account-update` functions have been inspected read-only. Proposed versioned replacements now live under `supabase/functions/`; the employee creation form in the feature branch now requires and sends a username. The proposed login accepts only the global username (no employee-code fallback), and both owner and employee self-service username updates use the same global uniqueness rule. These proposals are not deployed. Password reset does not change usernames. A proposed reset-function replacement now enforces the same minimum-eight-character, uppercase-letter, and digit password policy as employee creation and self-service settings. All these sources remain undeployed proposals.

## Proposed database enforcement

`supabase/tenant-foundation/004_global_username_identity.proposed.sql` is a staging-only proposal. It fails closed on missing, invalid, or colliding usernames; normalizes existing usernames; makes username required; adds a lowercase/format check, reuses an equivalent existing case-insensitive unique index when present (avoiding duplicate indexes), and otherwise creates the global unique index; and normalizes future changes in a trigger.

The matching test is `supabase/tenant-foundation/tests/005_global_username_identity.sql`. GitHub Actions applies the proposal only to its disposable PostgreSQL 17 database and tests case-insensitive collisions, updates, malformed values, required values, and the unique-index contract. It also runs a static identity-flow contract validator and Deno type-checks the four proposed Edge Functions.

## Production safety gate

Nothing in this proposal has been applied to the live Supabase project. Before any live change, re-run the preflight; export exact profile DDL, grants and RLS policies; inspect account Edge Function source; confirm profile/auth mappings; rehearse migration and rollback on isolated staging; coordinate login/create/update/reset flows; and obtain explicit approval for the live database migration and production deployment.
