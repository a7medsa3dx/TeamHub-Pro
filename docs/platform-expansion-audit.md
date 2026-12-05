# TEAMHUB PRO platform expansion — repository and production audit

Date: 2026-12-05
Repository: `a7medsa3dx/TeamHub-Pro`
Base: `main` at `f7da21bf20dd19e9395d65e1549de7e6a636dcfe`
Working branch: `feat/platform-expansion-foundation`

## Scope and safety

This audit used repository reads and read-only Supabase metadata/SELECT queries. No live database mutation, Edge Function deployment, Cloudflare deployment, or merge was performed. The user has authorized independent code work on a separate branch, but production Supabase changes still require a detailed proposal and explicit approval.

## Repository inspection

- Default branch is `main`; the working branch is based on the username-fix merge commit.
- Main PWA source is `index.html` (1,187,446 bytes, 22,188 lines), plus `service-worker.js`, `manifest.json`, and scripts/tests.
- The frontend contains 270 literal `.from(...)` references across 54 unique relation/bucket names, 10 RPC names, and six explicit Edge Function invocation names. This confirms that a tenant change must cover a large number of existing data-access paths; changing only login or adding a company selector would not isolate the application.
- CI originally covered four Edge Functions and omitted this branch. The workflow has now been updated to include `feat/platform-expansion-foundation` and type-check all seven deployed functions. GitHub Actions run #278 passed the original seven-function validation. The expanded tenant-migration static checks also passed in run #306; the latest branch runs are being rechecked after subsequent documentation and SQL-only refinements.
- Repository tree initially contained five SQL migration files; the working branch now adds two proposal-only tenant migrations (seven tracked migration files total). Supabase reports 78 applied migrations. The latest applied migration is `20261205061036 enforce_global_unique_usernames`, while the checked-in username migration file is timestamped `20261205040000`. This is a migration-history/source-of-truth discrepancy that must be reconciled without rewriting production history.

## Verified production database inventory

Read-only inspection of project `xksqddhhnrpmutkxjjaj`:

| Object | Count / state |
|---|---:|
| Public base tables | 58 |
| Foreign-key constraints | 94 |
| Public views | 6 |
| Non-internal public triggers | 34 |
| Public functions | 65 |
| SECURITY DEFINER public functions | 44 |
| Public RLS policies | 192 |
| Tables covered by policies | 58 |
| Tables with a `company_id` column | 0 |
| Storage buckets | 3 |
| Applied migrations | 78 |
| Deployed Edge Functions | 7 |

RLS is enabled on all inspected public base tables, but existing policies are primarily single-company policies using `is_owner()`, `is_active_employee()`, or `auth.uid()`. This is not tenant isolation. All 44 SECURITY DEFINER functions need explicit review because they can bypass ordinary table RLS depending on their owner and execution context. The current catalog shows only two with an empty search path; the remaining 42 pin `public` or extension schemas and need function-by-function review. See [security-definer-function-inventory.md](security-definer-function-inventory.md).

### Current table inventory

- Identity/config: `profiles`, `company_settings`, `app_settings`.
- Company workspace: `custom_sections`, `custom_fields`, `custom_records`, `application_types`, `ad_campaigns`.
- Attendance/workforce: `attendance`, `work_schedules`, `employee_work_schedules`, `employee_days_off`, `leave_requests`, `leaves`, `employee_leave_settings`, `employee_employment_terms`, `employee_employment_acknowledgements`, `employee_employment_responses`, `employee_task_settings`, `employee_task_settings_audit`.
- Reporting/sales: `daily_reports`, `daily_report_customers`, `daily_report_customer_apps`, `daily_report_deferrals`, `daily_report_exemptions`, `sales_transactions`, `monthly_company_targets`, `monthly_employee_targets`, `attendance_deduction_settings`, `daily_report_deduction_settings`, `employee_deductions`, `employee_deduction_notifications`.
- Customers: `employee_customers`, `employee_customer_apps`, `master_customers`, `master_customer_apps`, `master_customer_employee_apps`, `customer_assignments`, `customer_identity_conflicts`, `customer_sale_executions`.
- Collaboration: `employee_chat_messages`, `employee_chat_preferences`, `employee_chat_reactions`, `employee_push_subscriptions`, `employee_daily_notes`, `employee_note_audience`, `employee_note_reactions`, `employee_note_replies`, `employee_smart_messages`, `employee_smart_message_deliveries`, `manager_alerts`.
- Company policies: `work_policy_releases`, `work_policy_articles`, `work_policy_proposals`, `work_policy_vote_rounds`, `work_policy_round_members`, `work_policy_votes`, `work_policy_acknowledgements`.
- Derived views: `campaign_summary`, `master_app_summary`, `monthly_company_sales_performance`, `monthly_employee_sales_performance`, `owner_customer_overview` (and one additional public view confirmed in catalog; its exact definition must be captured in the schema snapshot before migration authoring).

Note: the category list is a functional grouping, not a replacement for the complete 58-table catalog. The full table/column/FK metadata was inspected with Supabase's verbose table listing.

### Configuration and storage observations

- `profiles` has six current rows and currently holds globally unique `employee_code`, role, active state, username, and person attributes. The read-only snapshot shows the owner is active and the five employee profiles currently have `active = false`; the proposed membership seed preserves those states as suspended memberships. In the target model, username remains global; employee code and company role move to company membership scope.
- `company_settings` has one row for `WANEES` in Alexandria, with a boolean primary key constrained to `true`; this singleton design cannot directly represent multiple companies without a compatibility migration. The current row's 70m radius, 15m grace period, 60m break, Africa/Cairo timezone, work times and logo URLs are copied by the proposal into `company_settings_v2` without changing the legacy row.
- Storage buckets: `company-media` (public, 4 MiB, image MIME types), `employee-chat-files` (private, 15 MiB, documents/images), and `employee-signatures` (private). Storage currently has 10 policies, including public read for `company-media` and user/owner checks for private files.
- `app_settings` currently contains only the `nav` key; its consumer must be classified before it is treated as company-scoped or platform-global.
- The `supabase_realtime` publication includes six tables: `customer_sale_executions`, `employee_chat_messages`, `employee_daily_notes`, `employee_note_reactions`, `employee_note_replies`, and `employee_sale_requests`. Realtime is part of the tenant boundary, not a UI-only concern.
- Storage has its own 10 policies. Existing public read on `company-media` means new public professional media must be separated from internal company documents; private objects must use company-scoped paths and membership checks.
- The deployed attendance Edge Function currently reads the singleton company settings and includes hard-coded staff-specific Friday schedules and a hard-coded 70m office radius. Those assumptions must become company configuration before multiple companies can safely use attendance.

## Edge Function inventory

| Function | Live status | Tracked source |
|---|---|---|
| `employee-login` | Active, version 8 | Yes |
| `employee-account-update` | Active, version 5 | Yes |
| `admin-create-employee` | Active, version 4 | Yes |
| `admin-reset-employee-password` | Active, version 4 | Yes |
| `employee-attendance` | Active, version 17 | Yes (recovered on working branch) |
| `push-dispatch` | Active, version 2 | Yes (recovered on working branch) |
| `send-chat-push` | Active, version 3 | Yes (recovered on working branch) |

The three previously missing deployed sources have been recovered and versioned on this working branch. The live sources were inspected read-only; all service-role paths require explicit tenant-membership authorization because service-role access bypasses RLS.

## Architectural conclusions

1. Preserve `profiles.id` and Supabase Auth identities. Treat `profiles` as global identity, and introduce company membership records for company-specific employee code, role, status, title and permissions.
2. Keep usernames globally unique and case-insensitive. Enforce employee-code uniqueness within a company.
3. Introduce a canonical companies table and tenant-aware settings without breaking the existing singleton settings contract during the transition.
4. Backfill the current company as the first tenant, using deterministic mappings and row-count assertions.
5. Scope every operational table, RPC, SECURITY DEFINER function, trigger, view, Edge Function, Realtime subscription, and Storage policy to a validated company membership.
6. Keep attendance, sales, customers, salary/terms, internal notes and internal chat private to their company. Public professional search returns only explicitly published fields.
7. Implement social domains in separate tables after the tenant foundation is verified.

## Next work and approval gate

The detailed staged migration proposal is in [platform-expansion-migration-proposal.md](platform-expansion-migration-proposal.md). It covers the identity model, existing-company backfill, table classification, policy/function/view/trigger/Edge Function/Storage changes, test matrix, rollback, and release gates.

A first additive-only tenant foundation SQL draft is checked in at `supabase/migrations/20261205090000_add_company_membership_foundation.sql`. It creates the companies, memberships and tenant settings foundation, seeds the existing WANEES company and six current memberships, and leaves all existing operational tables untouched. A second proposal-only migration, `20261205100000_add_company_ownership_columns.sql`, adds nullable `company_id` keys to 53 operational tables, backfills existing rows to the single initial company, adds FK/index support, and installs a temporary write guard that fails closed if more than one company exists. It deliberately leaves global identity, app settings, chat preferences, push endpoints, and the legacy singleton settings outside the blanket tenant scope. Neither migration has been applied. Static safety checks are in `scripts/validate-tenant-migration.mjs` and included in CI. The complete table-by-table ownership matrix is in [tenant-data-ownership-matrix.md](tenant-data-ownership-matrix.md), and the 44-function privileged inventory is in [security-definer-function-inventory.md](security-definer-function-inventory.md). All seven deployed Edge Functions are checked in, and CI type-checks all seven. The full 78-record applied migration ledger is captured in [applied-supabase-migrations-manifest.md](applied-supabase-migrations-manifest.md). The next stage is composite same-company FK and uniqueness redesign, followed by RLS/function/view/Edge Function/Storage cutover. None of the SQL drafts will be applied to live Supabase until the user explicitly approves the exact reviewed migration.
