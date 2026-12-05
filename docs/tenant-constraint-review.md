# Tenant constraint review — Stage 3 design notes

Status: read-only production catalog review; design only. No production SQL applied.
Project: `xksqddhhnrpmutkxjjaj`
Branch: `feat/platform-expansion-foundation`
Review date: 2026-12-05

## Why this stage cannot be generated mechanically

The live schema has foreign keys that encode meaningful delete behavior, nullable references, composite relationships and legacy profile references. Stage 3 must preserve those semantics while making every company-owned relationship tenant-safe. A blanket replacement of each FK with `(company_id, id)` would break legitimate `SET NULL` behavior and can accidentally null the tenant key itself.

The current Stage 2 draft only adds/backfills `company_id`, adds its FK to `companies`, and installs a temporary single-company write trigger. It does not yet prove parent/child company equality. This document records the next design work needed before a Stage 3 migration is safe.

## Confirmed relationship patterns

The production catalog confirms the following high-priority relationship groups:

| Child | Parent | Existing relationship | Tenant-safe treatment |
|---|---|---|---|
| `custom_fields.section_id`, `custom_records.section_id` | `custom_sections.id` | CASCADE | Add parent unique key `(company_id,id)`; replace with composite CASCADE FK |
| `daily_report_customers.daily_report_id` | `daily_reports.id` | CASCADE | Composite same-company FK |
| `daily_report_customer_apps.customer_id` | `daily_report_customers.id` | CASCADE | Composite same-company FK |
| `employee_customer_apps.customer_id` | `employee_customers.id` | CASCADE | Composite same-company FK |
| `employee_customer_apps.application_type_id` | `application_types.id` | RESTRICT | Composite same-company FK |
| `employee_customers.campaign_id` | `ad_campaigns.id` | SET NULL | Composite FK must preserve child company_id on delete |
| `employee_customers.source_report_id` | `daily_reports.id` | SET NULL | Composite FK must preserve child company_id on delete |
| `employee_customers.master_customer_id` | `master_customers.id` | SET NULL | Composite FK must preserve child company_id on delete |
| `customer_assignments.master_customer_id` | `master_customers.id` | SET NULL | Composite FK must preserve child company_id on delete |
| `customer_identity_conflicts.employee_customer_id` | `employee_customers.id` | CASCADE | Composite same-company FK |
| `customer_identity_conflicts.phone_master_customer_id`, `username_master_customer_id` | `master_customers.id` | SET NULL | Preserve company_id while nulling only reference column(s) |
| `customer_sale_executions.sale_request_id` | `employee_sale_requests.id` | RESTRICT | Composite same-company FK |
| `customer_sale_executions.sales_transaction_id`, `master_customer_id` | respective parent IDs | SET NULL | Preserve company_id on delete |
| `employee_chat_reactions.message_id` | `employee_chat_messages.id` | CASCADE | Composite same-company FK; user identity remains global |
| `employee_note_audience.note_id`, `employee_note_reactions.note_id`, `employee_note_replies.note_id` | `employee_daily_notes.id` | CASCADE | Composite same-company FK; audience user must separately be a member |
| `employee_deduction_notifications.deduction_id` | `employee_deductions.id` | CASCADE | Composite same-company FK |
| `employee_employment_acknowledgements/employee_employment_responses.(terms_id,employee_id)` | `employee_employment_terms.(id,employee_id)` | RESTRICT / NO ACTION | Extend the existing pair to include company_id; preserve employee pairing |
| Work policy articles/proposals/rounds/members/votes | release/article/proposal/round parents | CASCADE / RESTRICT | Add company_id to each existing relationship; keep current delete action |
| `employee_chat_messages(reply_to,employee_id)` | same table `(id,employee_id)` | SET NULL on reply_to only | Must preserve the existing column-list SET NULL behavior and include company_id in the same-thread key |

## Profile references are not all equivalent

Many company-owned rows reference `profiles(id)` for an employee, creator, reviewer, assignee or actor. After Stage 1, the canonical company role/code/status lives in `company_memberships`, while `profiles` remains a global person identity. These references must be classified individually:

- Employee/assignee/reviewer references that require a company membership should be constrained through a same-company membership key, not merely left as a global profile FK.
- Actor/creator references that may legitimately become null should preserve the current nullability and delete semantics, while still proving the actor belonged to the row's company when the row was created.
- Global identity references (for example, a chat reaction's user identity or a device subscription) remain global, but authorization to read or act on the company event must be separately enforced.

The current FK inventory has many profile references with CASCADE, RESTRICT, SET NULL and NO ACTION behavior. Do not apply one generic replacement to all of them.

## Existing unique indexes that must become tenant-aware

The live catalog confirms these notable constraints/indexes currently omit company scope:

- `profiles(employee_code)`: must move to `company_memberships(company_id, lower(employee_code))` only after all employee-code consumers are migrated. Keep username global and case-insensitive.
- `attendance(employee_id, work_date)` and `daily_reports(employee_id, report_date)`: include company membership identity in the final scoped uniqueness model.
- `master_customers(phone)` and normalized WhatsApp username: scope to company; preserve current partial-index predicate for non-null usernames.
- `master_customer_apps(master_customer_id, application_type_id)`: company scope through both parents and/or direct tenant key.
- `monthly_company_targets(month_start)`: becomes `(company_id, month_start)`.
- `monthly_employee_targets(employee_id, month_start)`: company/member scoped.
- `work_schedules(employee_id, weekday)`: company/member scoped.
- `employee_leave_settings(employee_id)` and `employee_work_schedules(employee_id)`: singleton-per-employee keys become membership-scoped keys.
- `employee_task_settings(employee_id, setting_key, effective_from)`, smart message event keys/deliveries, employment terms version/draft/published partial indexes, policy release version/published indexes, note audience/reactions, work policy acknowledgements/round membership/votes: all need tenant-aware uniqueness while preserving their existing predicates and logical keys.
- `employee_chat_messages(id, employee_id)` is a supporting unique key for the existing same-thread self-FK; retain its semantics and add company scope deliberately.
- `employee_push_subscriptions(endpoint)` and global `profiles(username)` are global identities and should not be tenant-scoped.

This is not a license to drop current unique indexes immediately. New tenant-aware indexes must be validated for duplicates first, and old constraints should remain until all consumers use the new membership identity model.

## SET NULL rule

For composite FKs such as `(company_id, campaign_id) -> (company_id,id)`, a plain `ON DELETE SET NULL` would clear both columns. The migration must use PostgreSQL's column-list form (for example, `ON DELETE SET NULL (campaign_id)`) where supported by the project's PostgreSQL version, or use a carefully tested trigger/alternative design. Never allow deleting a parent to null `company_id`.

## Stage 3 acceptance checks

Before any production approval request, a draft migration and a local/test-database validation suite must prove:

1. Every company-owned parent has a unique referenced key `(company_id,id)`.
2. Every child-parent link is same-company, including nullable references and self-references.
3. Existing row counts and all current FK delete/update semantics are preserved.
4. All tenant-scoped unique indexes can be created without duplicates and preserve partial-index predicates.
5. Global username uniqueness remains global; employee code becomes company-scoped only after all consumers are switched.
6. Singleton settings and per-employee settings have a defined company/member key strategy.
7. Existing active/inactive profile state, sales, attendance, CRM history, messages and reports remain unchanged.
8. No RLS policy cutover, frontend switch, multi-company onboarding, or production deploy is bundled into this stage.

## Current limitation

The catalog was read directly from production in read-only mode. This review did not run DDL, mutate data, deploy functions, or alter policies. A local PostgreSQL semantic test environment is still required before this design can be considered migration-ready.
