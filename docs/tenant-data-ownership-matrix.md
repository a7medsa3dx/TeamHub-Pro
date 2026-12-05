# Tenant data ownership matrix (working draft)

Status: read-only schema inventory and design classification. No production SQL applied.
Source: Supabase catalog inspection for project `xksqddhhnrpmutkxjjaj`, 2026-12-05.

## Principles

- `profiles` is the global human identity table. Username remains globally unique. Company role, employee code and membership status are company-scoped concepts.
- All CRM, workforce, attendance, sales, reporting, customer, chat, note, task and company-policy records must belong to exactly one company.
- Child records must inherit company ownership from a validated parent and must not be able to reference a parent in another company.
- A tenant ID column by itself is not sufficient. Composite foreign keys, restrictive RLS, SECURITY DEFINER/RPC validation, triggers, Edge Function checks, Realtime filters and Storage path authorization must agree.
- The table list below is the complete 57-table non-profile base-table inventory returned by `information_schema`. The six public views are derived objects, not independent tenant roots.

## Classification

| Table | Proposed ownership | Backfill / enforcement path |
|---|---|---|
| `ad_campaigns` | Company-owned | Direct company_id; created_by must be a member of same company |
| `app_settings` | Unresolved key-by-key | Inventory keys/consumers; split platform-global keys from company settings before changing its text PK |
| `application_types` | Company-owned | Direct company_id; unique application name/ordering scoped to company |
| `attendance` | Company-owned child | Derive via employee_id -> company_memberships; enforce employee membership in same company |
| `attendance_deduction_settings` | Company-owned singleton | Replace boolean singleton semantics with company_id PK; copy current row to first company |
| `company_settings` | Legacy singleton / migration source | Keep untouched during compatibility period; copy to company_settings_v2, then deprecate only after all clients/functions switch |
| `custom_fields` | Company-owned child | Derive via section_id -> custom_sections; composite same-company FK |
| `custom_records` | Company-owned child | Derive via section_id; created_by must be a member of same company |
| `custom_sections` | Company-owned root | Direct company_id |
| `customer_assignments` | Company-owned | Derive from assigned_to membership; master_customer_id and assigned_by must resolve in same company |
| `customer_identity_conflicts` | Company-owned child | Derive via employee_customer_id; both master-customer references must be same-company |
| `customer_sale_executions` | Company-owned child | Derive via employee_sale_requests; employee, customer and transaction references must match company |
| `daily_report_customer_apps` | Company-owned child | Derive via daily_report_customers -> daily_reports; application type same company |
| `daily_report_customers` | Company-owned child | Derive via daily_report_id -> daily_reports |
| `daily_report_deduction_settings` | Company-owned singleton | Replace boolean singleton semantics with company_id PK; copy current row |
| `daily_report_deferrals` | Company-owned | Derive via employee_id membership; created_by must be member |
| `daily_report_exemptions` | Company-owned | Derive via employee_id membership; created_by must be member |
| `daily_reports` | Company-owned | Derive via employee_id membership; campaign_id same company |
| `employee_chat_messages` | Company-owned conversation/thread | Resolve thread employee and sender to same company; repair composite/self-reference constraints carefully |
| `employee_chat_preferences` | User preference, scope decision required | Decide whether preference is global per person or per company membership; current PK is user_id |
| `employee_chat_reactions` | Company-owned child | Derive via message_id -> employee_chat_messages; reacting user must be member |
| `employee_customer_apps` | Company-owned child | Derive via customer_id -> employee_customers; application type same company |
| `employee_customers` | Company-owned | Derive via employee_id membership; campaign/report/master-customer links same company |
| `employee_daily_notes` | Company-owned | Derive via employee_id membership; audience must be same-company memberships |
| `employee_days_off` | Company-owned | Derive via employee_id; created_by must be member |
| `employee_deduction_notifications` | Company-owned child | Derive via deduction_id / employee_id; both must match |
| `employee_deductions` | Company-owned | Derive via employee_id membership |
| `employee_employment_acknowledgements` | Company-owned child | Derive via terms_id; employee_id must match terms employee/company |
| `employee_employment_responses` | Company-owned child | Derive via terms_id; employee_id must match terms employee/company |
| `employee_employment_terms` | Company-owned | Derive via employee_id; created_by same-company member |
| `employee_leave_settings` | Company-owned per-membership setting | Current employee_id PK must become company membership scoped; derive from employee_id |
| `employee_note_audience` | Company-owned child | Derive via note_id; user_id must be a member of note's company |
| `employee_note_reactions` | Company-owned child | Derive via note_id; reacting user same company |
| `employee_note_replies` | Company-owned child | Derive via note_id; employee_id and owner_id same company |
| `employee_push_subscriptions` | Global user/device delivery endpoint | Keep endpoint/device identity global; delivery must first prove the target user is authorized for the originating company event |
| `employee_sale_requests` | Company-owned | Derive via employee_id; reviewer same-company member |
| `employee_smart_message_deliveries` | Company-owned child | Derive via employee_id membership; message/event key company-scoped |
| `employee_smart_messages` | Company-owned | Derive via employee_id membership |
| `employee_task_settings` | Company-owned per-membership setting | Derive via employee_id; uniqueness becomes company/member/key/effective date |
| `employee_task_settings_audit` | Company-owned audit child | Derive via employee_id; changed_by same-company member |
| `employee_work_schedules` | Company-owned per-membership setting | Current employee_id PK becomes company/member key |
| `leave_requests` | Company-owned | Derive via employee_id; reviewer same-company member |
| `leaves` | Company-owned | Derive via employee_id; reviewer same-company member |
| `manager_alerts` | Company-owned | employee_id may be null for company-wide alerts; explicit company_id required for null-recipient rows |
| `master_customer_apps` | Company-owned child | Derive via master_customer_id; application type same company |
| `master_customers` | Company-owned CRM root | Direct company_id; source_employee_id and last_updated_by same-company members |
| `monthly_company_targets` | Company-owned | Direct company_id; month uniqueness becomes company_id + month_start |
| `monthly_employee_targets` | Company-owned | Derive via employee_id; month uniqueness includes company |
| `sales_transactions` | Company-owned | Derive via employee_id; created_by same-company member |
| `work_policy_acknowledgements` | Company-owned child | Derive via release_id and employee membership; both same company |
| `work_policy_articles` | Company-owned child | Derive via release_id |
| `work_policy_proposals` | Company-owned child | Derive via base_release_id/article_id; created_by same-company member |
| `work_policy_releases` | Company-owned root | Direct company_id; version uniqueness becomes company_id + version_number |
| `work_policy_round_members` | Company-owned child | Derive via round_id; employee same-company member |
| `work_policy_vote_rounds` | Company-owned child | Derive via proposal_id; started_by same-company member |
| `work_policy_votes` | Company-owned child | Derive via round_id; employee same-company member |
| `work_schedules` | Company-owned | Derive via employee_id; weekday uniqueness becomes company/member/weekday |

## Derived views (six)

- `campaign_summary`: campaign and report aggregates; must be tenant scoped and invoker-secure.
- `master_app_summary`: application/customer aggregates; must be tenant scoped and invoker-secure.
- `master_customer_employee_apps`: customer/employee app union; must never join across company boundaries.
- `monthly_company_sales_performance`: company target/sales aggregate; group and join by company.
- `monthly_employee_sales_performance`: employee performance; company membership and role must replace global profile role.
- `owner_customer_overview`: sensitive CRM overview; owner/admin membership check and company-scoped joins required.

## Realtime publication

The `supabase_realtime` publication currently includes six tables: `customer_sale_executions`, `employee_chat_messages`, `employee_daily_notes`, `employee_note_reactions`, `employee_note_replies`, and `employee_sale_requests`. Realtime delivery must be tested under tenant RLS after cutover; client subscriptions must be filtered by company context and must not rely on a client-side filter as the authorization boundary.

## High-risk schema details found

1. Several settings tables use a singleton boolean primary key (`attendance_deduction_settings`, `daily_report_deduction_settings`, and `company_settings`). Adding a company_id without redesigning their primary keys will not support multiple companies.
2. Several per-employee settings use employee_id as the primary key (`employee_leave_settings`, `employee_work_schedules`) and must be made membership-scoped.
3. Unique constraints such as attendance employee/date, daily report employee/date, monthly company target month, employee target employee/month, employee code, app types, campaign names, policy version, and customer app combinations must be reviewed for company scope.
4. `employee_chat_messages` has multiple self-referential/composite FK entries involving employee_id, reply_to and id. Do not auto-generate FK replacement SQL; inspect the exact constraint definitions and message thread semantics first.
5. The global username index on `profiles` must remain global. The current employee_code unique constraint on profiles must eventually move to `company_memberships(company_id, lower(employee_code))`.
6. `app_settings` currently has one key, `nav`; inspect its frontend consumers to decide whether it is a platform-wide navigation configuration or a company-specific navigation setting before changing its primary key.
7. `app_settings` must not be blindly treated as company-scoped.
8. `employee_push_subscriptions` should remain a user/device identity endpoint only if dispatch is re-authorized per company event. Storage policies are separate from table RLS.

## New identity and session-scoped tables

These additions are intentionally not part of the 53 company-owned operational tables:

| Table | Ownership scope | Authorization model |
|---|---|---|
| `teamhub_private.company_session_contexts` | One selected company per authenticated Auth session | Private schema; no client table grants; session FK cascades on sign-out/revocation; selection RPC validates current active membership |
| `professional_profiles` | Global person identity / public opt-in profile | Direct table access is self-only; public discovery uses an allow-listed SECURITY DEFINER search RPC; profile is hidden unless discoverable and globally active |
| `user_blocks` | Global person-to-person block relation | A person may create/list/remove only their own blocks; search hides either direction of a block |
| `companies`, `company_memberships`, `company_settings_v2` | Company and membership foundation | Company membership and role are server-derived; employee codes are company-scoped; usernames remain global |

Professional profile disclosure is intentionally separate from internal company records. Company and job-title display requires the profile owner to select one public company and still hold an active membership in it. Attendance, sales, customers, reports, employee codes, role and account status are never returned by the public search function.

## Important RLS staging boundary

The session-scoped restrictive policy migration limits rows to one selected company and covers `anon`, but it retains the existing permissive role policies. It is not the final role cutover. Existing global `is_owner()` and hard-coded `is_primary_owner()` semantics can still overgrant within the selected tenant. The separate role-cutover blocker document must be satisfied before a second company is onboarded.

## Existing data baseline sampled read-only

| Table | Current row count |
|---|---:|
| profiles | 6 |
| attendance | 66 |
| sales_transactions | 75 |
| daily_reports | 6 |
| employee_customers | 799 |
| master_customers | 674 |
| employee_chat_messages | 75 |
| employee_daily_notes | 0 |

The profile snapshot shows six accounts; the owner is active and five employee accounts currently have `active = false`. The migration draft intentionally preserves these live account states as suspended memberships rather than silently reactivating anyone.

## Migration sequencing

Do not attempt a one-shot generated migration. Use separate reviewed stages:
1. Identity and membership foundation.
2. Company ownership columns and deterministic backfill, with exact trigger-state preservation.
3. Composite same-company foreign keys and company-scoped unique constraints.
4. Session-scoped restrictive row-company boundary (defense in depth only; not the final role cutover).
5. Membership-role replacements for legacy RLS policies and SECURITY DEFINER/RPC functions.
6. Views, triggers, Edge Functions, Realtime and Storage isolation.
7. Frontend company context switch and compatibility layer.
8. Social features only after two-tenant isolation tests pass.
