# TEAMHUB PRO platform expansion — initial architecture audit

Date: 2026-12-05  
Repository: `a7medsa3dx/TeamHub-Pro`  
Base: `main` at `f7da21bf20dd19e9395d65e1549de7e6a636dcfe`  
Working branch: `feat/platform-expansion-foundation`

## Scope and safety

This is a read-only discovery report plus an initial architecture direction. No production deployment, merge, Edge Function deployment, or live database mutation was performed. Supabase was inspected with schema/table metadata and SELECT-only queries. Any DDL or data migration against the live Supabase project requires explicit user approval after a detailed review.

## Repository findings

- The production frontend is a large single-file PWA in `index.html`, with `service-worker.js` and `manifest.json`.
- Supabase Edge Functions currently include employee login/account management, attendance, push dispatch, and chat push.
- The repository has a quality workflow for inline JavaScript validation and Deno type-checking of core account Edge Functions.
- Existing username work is present on `main`; global username uniqueness must remain global and case-insensitive.
- Existing employee codes must become unique within a company once the tenant model is introduced.

## Current database findings

- The public schema contains the existing employee, attendance, sales, customer, leave, messaging, notes, tasks, campaign, target, and work-policy domains.
- All public base tables inspected currently lack a `company_id` column. The current model is therefore single-company rather than multi-tenant.
- RLS is enabled on the inspected public tables. Existing policies are primarily based on `is_owner()`, `is_active_employee()`, and `auth.uid()`, which are single-company assumptions and cannot by themselves isolate multiple companies.
- `profiles` currently contains the account identity and employee attributes, but no company membership/tenant key.
- `company_settings` currently represents company configuration without a tenant relationship.
- The database contains many SECURITY DEFINER functions, triggers, RPCs, and reporting views. These need tenant-aware authorization and query scoping, not just new frontend filters.
- The live project has existing employee/business records. Those records must be assigned to the initial company during a carefully staged migration; no records should be deleted or recreated.

## Architectural direction

Adopt a tenant-aware model while preserving the existing company as the first tenant:

1. Introduce a canonical companies entity and a membership/role model linking authenticated profiles to companies.
2. Keep the globally unique username on the person/account identity. Keep employee_code scoped to a company.
3. Associate existing company settings and every company-owned operational record with the initial company through a deterministic backfill.
4. Replace single-company authorization assumptions with tenant-aware membership and role checks. Every read/write path must verify the active company membership server-side.
5. Keep cross-company social/profile discovery separate from private company operational data. Public professional profile fields must be explicitly allow-listed; attendance, sales, customer data, compensation, notes, and internal messages remain tenant-private by default.
6. Scope Edge Functions, RPCs, triggers, reporting views, Realtime subscriptions, and Storage object paths to the authenticated company/membership context.
7. Build social features as separate domains (professional profiles, posts/media, reactions/comments, connections, company pages/follows, jobs/applications, reviews/publication consent, notifications) rather than overloading employee attendance or sales tables.

## Safe implementation sequence

- **Phase A — discovery/design:** map every table, foreign key, policy, view, trigger, function, Edge Function, storage bucket, and frontend data access path. Produce a table-by-table migration and authorization plan.
- **Phase B — approval gate:** present the exact DDL, backfill strategy, RLS changes, function/view changes, rollback strategy, and expected impact. Do not apply to live Supabase without explicit approval.
- **Phase C — tenant foundation:** after approval, add the company and membership model, backfill the current tenant, and introduce tenant-aware helper functions and policies in a backward-compatible rollout.
- **Phase D — application compatibility:** update login/company context, employee management, attendance, sales, reports, notes, chat, notifications, and storage to carry tenant context. Preserve current workflows and test regressions.
- **Phase E — social foundation:** add professional profiles and public/private profile controls, then posts/interactions, connections, company pages, search, jobs, reviews, and related notifications in separately testable increments.
- **Phase F — verification/release:** run schema/security checks, tenant-isolation tests with at least two companies, existing-company regression tests, PWA checks, and CI. Only then prepare a release/merge/deploy proposal.

## Non-negotiable invariants

- No existing operational records are dropped or silently reassigned to a different company.
- No tenant isolation is implemented only in the browser.
- Global username uniqueness remains database-enforced.
- Employee codes are unique per company, not globally.
- Public profile visibility is opt-in/field-specific; internal company data is never exposed by social search.
- No live database change or production deployment without the appropriate explicit approval.
