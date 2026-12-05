# TEAMHUB PRO — Security remediation register

**Scope:** read-only production inspection, remediation planning only. This document does not authorize or perform live changes.

## Confirmed production shape (2026-12-05 inspection)

- `public.profiles` is currently both the account/profile record and employee record. It has a globally unique `employee_code`, a global `username`, a legacy role check limited to `owner | employee`, and an `active` flag.
- `public.company_settings` is a singleton row (`id = true`), not a tenant-owned settings table.
- Existing business tables reference `profiles.id` directly through foreign keys. Tenant conversion therefore cannot be achieved safely by adding a company selector to the frontend alone.
- Security advisor currently reports:
  - 10 `SECURITY DEFINER` function signatures executable by `anon`.
  - 22 `SECURITY DEFINER` function signatures executable by `authenticated`.
  - leaked-password protection disabled.
  - `pg_net` extension installed in `public`.
- The findings are warnings, not proof that each function is exploitable. Function bodies, grants, callers, and intended public access must be inspected before any remediation.

## Priority order

### P0 — Authentication and authorization inventory

For each flagged function, record: full body, owner, volatility, search_path, grants to PUBLIC/anon/authenticated, auth.uid() validation, tenant ownership predicate, frontend and Edge Function callers, and whether anonymous invocation is intentional.

Do not blanket-revoke execute or convert every function to SECURITY INVOKER. Existing attendance, employee, reporting, and owner workflows may depend on these RPCs. Remediate one function at a time after call-site review and staging tests.

### P0 — Account and tenant identity separation

Target model:
- Global identity: one person, one canonical globally unique username, global account status.
- Company: independent workspace and settings.
- Membership: user_id + company_id unique pair; role and membership status scoped to that company.
- Employee code: unique within a company, not globally.
- A global suspension blocks all company contexts; a suspended membership blocks only that company.

Migration must preserve current profile IDs and every existing FK relationship. Backfill the current company and memberships before any frontend switches to tenant-aware reads. Do not remove the current global employee_code constraint until all existing records have been mapped and the replacement uniqueness rule is proven.

### P0 — Tenant isolation and data access

Every tenant-owned table needs an explicit company ownership path and matching RLS predicate. Review direct table access, views, RPCs, Edge Functions, Storage objects, and Realtime filters as one security boundary. A client-provided company_id or role is never authoritative.

### P1 — Auth hardening

Review password policy and enable leaked-password protection through the Auth configuration after checking impact on existing users and password-reset flows. This is an Auth setting change and must be separately reviewed before production application.

### P1 — Extension and schema hygiene

Review whether `pg_net` can be moved from `public` without breaking existing triggers/functions. Do not move it based only on the advisor warning.

## Required release gates

1. Complete function body + caller inventory.
2. Build migration against a production schema snapshot in isolated staging.
3. Seed synthetic company A/B records and verify zero cross-company reads/writes.
4. Test current company login, employee login, attendance, reports, sales, chat, notes, storage and push workflows.
5. Verify RLS, grants, views (`security_invoker` where applicable), and Storage/Realtime tenant boundaries.
6. Run Supabase security/performance advisors and application regression tests.
7. Produce a rollback plan and obtain explicit approval for the exact live migration and Auth changes.

## Current status

This is an inspection register. No production schema, data, grants, functions, Auth settings, Storage policies, or Realtime configuration were changed.


## Development-branch contract coverage (2026-12-05)

Added pure domain tests for tenant row ownership, parent/child tenant matching, active membership, cross-tenant password-reset denial, and conversation attachment membership. Conversation read eligibility also requires an active global account. These checks document expected server-side behavior; they do not replace RLS, Storage policies, or trusted Edge Function authorization.

The current employee account Edge Functions were source-reviewed. They still implement the legacy single-company profile model. In particular, the password-reset handler authorizes an active owner globally and selects an employee by profile ID; when tenant memberships are introduced, this must be replaced with an actor/target same-company membership check derived from trusted database records. Do not activate the new multi-company UI before that change and its integration tests exist.

No live database, Auth, Storage, Realtime, or Edge Function deployment changes were made.
