# TEAMHUB tenant-isolation verification plan

Status: test specification; no production changes and no multi-company access enabled.
Branch: `feat/platform-expansion-foundation`
Date: 2026-12-05

## Test topology

Use a disposable PostgreSQL/Supabase test project with two companies and at least these identities:

| Identity | Company A | Company B | Expected purpose |
|---|---|---|---|
| Person A-owner | owner, active | none | Company A administration |
| Person A-employee | employee, active | none | Company A self-service |
| Person B-owner | none | owner, active | Company B administration |
| Person B-employee | none | employee, active | Company B self-service |
| Person multi-member | employee, active | employee, active | Prove explicit company context |
| Person suspended | suspended | none | Membership suspension |
| Person inactive | active membership | none, global profile inactive | Global account disablement |

Use distinct but deliberately similar records in both companies (same employee code, customer phone, report date, campaign label and target month) to expose accidental global scoping. Use the same global username only as a negative test: it must be rejected across companies.

## Identity and membership

- A username is case-insensitively unique across all people and companies.
- The same employee_code may exist in Company A and Company B, but not twice within one company after the membership migration is complete.
- A person can have multiple memberships without duplicating their global profile or Auth identity.
- An inactive global profile cannot enter any company, even if a membership row is active.
- A suspended membership cannot access that company but does not automatically suspend another active membership of the same person.
- A company admin cannot create, suspend, edit or reset credentials for a person outside their company.
- A browser-supplied company_id, role, employee_code or status never grants authority.
- Membership switching must re-check membership status server-side on every request; cached client selection is context only.

## Session and role-context tests

- Every authenticated request must carry a valid Supabase `session_id` that still exists in `auth.sessions`; a revoked/deleted session has no tenant context.
- A single active membership may be selected automatically for backward compatibility.
- A person with two active memberships sees no tenant rows until `set_current_company(company_id)` succeeds for that session.
- Switching the selected company changes only that session's context; another browser/device session remains independently scoped.
- A browser-supplied company UUID without a matching active membership is rejected.
- A stale context after membership suspension, global profile deactivation, or company suspension resolves to no company.
- Test the legacy role mismatch cases: global `profiles.role='owner'` but membership role `employee`, and global role `employee` but membership role `owner`. The final policy cutover must follow the membership role only.
- Test a user who is owner in Company A and employee in Company B; Company A's owner permission must not transfer to Company B.
- Test the legacy hard-coded `is_primary_owner()` identity does not grant company-owner rights in any tenant.

## Row-level security matrix

For every tenant-owned table, test SELECT, INSERT, UPDATE and DELETE independently as anon, A-owner, A-employee, B-owner, B-employee, multi-member and suspended identities.

- Company A users see only Company A rows, except intentionally global identity data.
- Company B users see only Company B rows.
- A-owner cannot see or mutate Company B rows; B-owner cannot see or mutate Company A rows.
- Employees retain only the same self-service rights they had before expansion, scoped to their own company.
- Employees cannot change company_id on INSERT or UPDATE.
- A multi-member person sees only the explicitly selected company context; changing a client filter cannot widen access.
- UPDATE policies have matching SELECT visibility and correct USING/WITH CHECK predicates.
- No old permissive policy remains that OR-combines with a new tenant policy to expose another company's rows.
- The three currently unconditional policies receive an explicit table-specific classification and tests before any policy cutover.

## Relationship and constraint tests

- A child row in Company A cannot reference a parent row in Company B, even when the parent UUID is known.
- Parent deletion preserves every existing CASCADE, RESTRICT, NO ACTION and SET NULL behavior.
- SET NULL on a composite relationship nulls only the nullable reference column(s), never company_id.
- Same-company self-references (chat replies and similar) cannot cross company boundaries.
- Employee/member references point to a membership in the same company; global actor identity references are handled separately.
- Tenant-scoped unique indexes allow duplicate logical keys across companies but reject duplicates inside one company.
- Existing partial-index predicates and NULL semantics are unchanged.
- Global username and push endpoint uniqueness remain global.
- Backfill row counts and per-table counts match the pre-migration snapshot; all existing IDs and business values remain unchanged.

## Edge Function tests

For each tracked function, exercise valid same-company calls and cross-company ID substitution:

- `employee-login`: authenticate global person, then resolve a valid active membership; no company membership is inferred from username or employee code.
- `employee-account-update`: self-only global profile edits; membership edits require same-company authority.
- `admin-create-employee`: same-company admin only; duplicate employee code rejected within company; duplicate username rejected globally; partial Auth/profile/membership creation is rolled back or compensated.
- `admin-reset-employee-password`: same-company target membership required; another company's target UUID is denied.
- `employee-attendance`: all actions use the same trusted company membership and that company's settings/schedule.
- `push-dispatch`: event, target row and recipient membership must resolve to the same company.
- `send-chat-push`: sender, thread, recipient and preferences must be in one company; never select a global owner as recipient.

Service-role tests must prove that explicit function-side membership checks reject unauthorized IDs despite RLS bypass.

## Views, triggers, Realtime and Storage

- All six existing views retain `security_invoker=true`; test each as anon, employee, owner and multi-member user.
- Every trigger that writes another tenant-owned table propagates the source company_id and validates referenced memberships.
- SECURITY DEFINER trigger functions retain a pinned search_path, minimal EXECUTE grants and correct ownership.
- Realtime tests subscribe to Company A and attempt to receive Company B events; database RLS must deny the other company's rows even if the client removes filters.
- Private chat/signature objects use a company-aware authorization path; public company-media is treated as public content, not a private tenant boundary.
- Object paths and metadata cannot be forged to read another company's private files.

## Release gates

Do not enable second-company onboarding until all of the following are true:

1. Stage 3 same-company foreign keys and tenant-aware unique constraints are validated on a disposable database.
2. All RLS policies are replaced in a coordinated, tested cutover with no permissive legacy bypass.
3. All seven Edge Functions enforce trusted membership context and pass cross-company negative tests.
4. Views, triggers, Realtime and Storage pass their tests.
5. Existing single-company regression tests preserve attendance, reports, sales, CRM, leave, chat, notes, tasks and current account states.
6. A rollback/recovery rehearsal succeeds on a copy of production data.
7. The user explicitly approves the exact production migration and deployment plan.

Static CI checks are useful guardrails only. They do not replace PostgreSQL execution, authenticated integration tests or a production backup/rollback rehearsal.
