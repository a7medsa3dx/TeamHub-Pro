# Claude branch review and hardening follow-up

Date: 2026-12-05
Source branch reviewed: \`claude/tenant-foundation-review\`
Source commit: \`d63997b5e9459e866b681c2dece9bd785753e23d\`
Working branch: \`feat/tenant-foundation-hardening\`

## Scope and safety

The Claude branch was reviewed and preserved as the base of a separate hardening branch. No changes were made to \`main\`, no PR was merged, and no Cloudflare deployment or live Supabase DDL/DML/function deployment was performed. All SQL changes described below remain proposal files only.

## Issues found and addressed

1. **Anonymous access was not explicitly denied by the tenant RLS migration.** The original restrictive policy targeted only \`authenticated\`. A legacy permissive policy for \`anon\` could therefore remain an exposure path if the role also had table grants. The hardening migration now adds a restrictive \`false\` policy for \`anon\` on every one of the 53 tenant-owned tables.
2. **Multi-company RLS context was not explicit.** The first tenant helper returned every active membership, which could let one signed-in browser query multiple tenants without an explicit company selection. The RLS helper now fails closed and returns a company only when exactly one active membership exists. Multi-company users remain blocked from tenant rows until a server-validated company-context selector is implemented and tested.
3. **The privileged role helper did not check company status.** \`has_company_role\` checked profile and membership state but did not join \`companies\` to reject suspended/closed companies. It now requires \`companies.status = 'active'\`, like the membership helper.
4. **Backfill trigger restoration could change operator state.** The original Stage 2 backfill disabled user triggers and then enabled all of them, which could reactivate a trigger that had intentionally been disabled before migration. It now snapshots each trigger's \`tgenabled\` mode and restores only previously enabled triggers, preserving ordinary, replica and always modes.
5. **Professional search selected an arbitrary company for multi-company people.** It ordered memberships and selected the oldest one, and read job title from the global profile. Search now sources job title from company membership and reveals employer/title only when exactly one active membership in a public active company exists. Country, department, biography and cover image are included in the allow-listed search result.
6. **Professional profile fields were not all editable/displayed.** The PWA now exposes HTTPS-only avatar and cover URL fields, displays public bio/location/specialty and cover image, and includes block/unblock controls plus a private list of the current user's blocked profiles.
7. **The Playwright test depended on a Claude-specific path.** It now resolves its fixture and output directory relative to the repository, so it can run in a normal checkout.

## Tests added or strengthened

- Static migration validator checks anonymous deny policies, role-helper company status, and exact trigger-state restoration.
- Scratch PostgreSQL test covers a legacy permissive anonymous policy, inactive profiles, suspended-company role checks, trigger preservation/no trigger side effects, multi-company profile ambiguity, and private block management.
- CI now watches \`claude/tenant-foundation-review\` and \`feat/tenant-foundation-hardening\`, and runs the disposable PGlite/PostgreSQL test suite as a separate job.
- Existing seven-function Deno type checks remain enabled.

## Remaining release blockers

- The disposable PostgreSQL/PGlite suite passed on run #432 with 25 assertions, including anon policy closure, suspended-company role checks, trigger-state preservation, cross-company row isolation, profile privacy, and block management. This validates the modeled schema only; it is not a production catalog migration rehearsal.
- The professional image fields accept HTTPS URLs only; file upload is intentionally not enabled until the separate Storage tenant-path and policy design is completed.
- Composite same-company foreign keys and tenant-scoped unique indexes are still a separate stage and are not implied by the restrictive RLS migration.
- All seven Edge Functions, views, triggers, Realtime and Storage still require coordinated tenant-aware implementation and integration tests before multi-company onboarding.
- No tenant migration is approved for production by this document.

## Latest branch

\`feat/tenant-foundation-hardening\` is the active continuation branch. Claude's original branch remains unchanged for comparison.
