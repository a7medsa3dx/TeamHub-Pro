# SECURITY DEFINER function inventory

Read-only catalog export for project `xksqddhhnrpmutkxjjaj`, 2026-12-05.
No function was modified or deployed during this inventory.

## Summary

There are 44 public `SECURITY DEFINER` functions:
- 37 pin `search_path=public`.
- 3 pin `search_path=public, pg_temp`.
- 1 pins `search_path=public, vault`.
- 1 pins `search_path=public, vault, net`.
- 2 pin an empty search path.

A pinned `public` path is better than an unset path, but it is not equivalent to an empty path for every object-resolution threat model. The `vault` and `net` functions need explicit extension-schema trust/grant review. Each function also needs tenant membership checks, row-security/bypass review, EXECUTE grants, and caller validation. Do not bulk-rewrite function source without preserving behavior and all referenced schema names.

## Inventory

| Function signature | Current search_path |
|---|---|
| `add_customer_to_master(uuid,text)` | `public` |
| `admin_add_employee_deduction(uuid,numeric,text,date)` | `public` |
| `alert_on_assignment_result()` | `public` |
| `alert_on_daily_report()` | `public` |
| `alert_on_foreign_customer()` | `public` |
| `apply_attendance_deductions()` | `public` |
| `approve_employee_sale_request(uuid)` | empty |
| `assign_customers(uuid[],uuid,text)` | `public` |
| `can_employee_submit_daily_report(uuid,date)` | `public` |
| `can_see_note(uuid)` | `public` |
| `check_in(double precision,double precision,text)` | `public` |
| `check_out(double precision,double precision,text)` | `public` |
| `daily_report_deadline(uuid,date)` | `public` |
| `employee_owns_customer(uuid)` | `public` |
| `employee_sales_contribution()` | `public` |
| `employee_sales_contribution(date)` | `public` |
| `get_el_lithy_vapid_private_key()` | empty |
| `get_monthly_commissions(date)` | `public, pg_temp` |
| `get_teamhub_dispatch_secret()` | `public, vault` |
| `is_active_employee()` | `public` |
| `is_note_owner(uuid)` | `public` |
| `is_owner()` | `public` |
| `is_primary_owner()` | `public` |
| `list_colleagues()` | `public` |
| `mark_employee_deduction_notification_seen(uuid)` | `public` |
| `mirror_employee_alert_to_chat()` | `public` |
| `mirror_late_attendance_to_chat()` | `public` |
| `mirror_smart_message_reply_to_chat()` | `public` |
| `notify_employee_deduction()` | `public` |
| `notify_missing_checkout()` | `public` |
| `notify_note_reaction()` | `public` |
| `process_attendance_chat_reminders()` | `public` |
| `process_daily_report_deductions()` | `public` |
| `process_work_policy_vote()` | `public, pg_temp` |
| `set_deduction_policy_settings(boolean,numeric,boolean,numeric,boolean,numeric)` | `public` |
| `set_employee_task_setting(uuid,text,jsonb,date,text)` | `public` |
| `set_my_avatar_url(text)` | `public` |
| `start_work_policy_vote(uuid)` | `public, pg_temp` |
| `sync_customer_identity_row(uuid)` | `public` |
| `sync_employee_customer_app_to_master()` | `public` |
| `sync_employee_customer_to_master()` | `public` |
| `team_sales_overview(date)` | `public` |
| `teamhub_call_dispatch(jsonb)` | `public, vault, net` |
| `track_master_customer_last_update()` | `public` |

## Required migration treatment

1. Classify every function as RPC, trigger function, scheduled worker, or secret accessor.
2. Rewrite company-facing reads/writes to require a validated company membership and same-company IDs.
3. For service-role or cron paths, explicitly resolve the target company from trusted server-side event data; never trust a browser-supplied company UUID.
4. Use `SET search_path = ''` where practical and schema-qualify every table/function/type/operator dependency. For extension schemas such as `vault` and `net`, pin and audit exact schemas and privileges.
5. Preserve all existing function signatures used by the frontend or deployed Edge Functions until callers are migrated.
6. Review EXECUTE grants individually; revoke public/anon execution for private helper functions unless explicitly required.
7. Add regression tests for cross-company RPC parameters, service-role calls, scheduled jobs, and trigger-generated rows.
