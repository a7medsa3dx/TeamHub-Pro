# Applied Supabase migration manifest

Project: `xksqddhhnrpmutkxjjaj`
Read-only export date: 2026-12-05
Applied migration records: 78
Tracked migration SQL files on `feat/platform-expansion-foundation`: 7

## Reconciliation status

The database records below are the authoritative applied-version ledger returned by Supabase. This is not proof that the original SQL source for every migration is present in Git. Only the tracked files listed below are currently available in this repository branch. Do not fabricate missing migration SQL from names. Recover the original source from backups, developer machines, or SQL editor history if available; otherwise reconstruct a schema baseline from the live catalog and label reconstructed files clearly rather than pretending they were the original applied migrations.

Latest applied database record: `20261205061036 enforce_global_unique_usernames`.
The tracked global-username migration file timestamp differs from the applied version record; do not rewrite the applied migration ledger.

## Tracked SQL files on working branch

- `supabase/migrations/20261203112430_allow_owner_to_view_selected_teamhub_notes.sql`
- `supabase/migrations/20261203112432_restrict_note_recipient_lookup_to_active_users.sql`
- `supabase/migrations/20261203112528_make_campaign_summary_security_invoker.sql`
- `supabase/migrations/20261204161340_enforce_active_employee_access.sql`
- `supabase/migrations/20261205040000_enforce_global_unique_usernames.sql`
- `supabase/migrations/20261205090000_add_company_membership_foundation.sql`
- `supabase/migrations/20261205100000_add_company_ownership_columns.sql`

## Applied migration ledger (oldest to newest)

| Version | Applied migration name |
|---|---|
| `20261126202044` | `configure_friday_work_schedules_and_report_deadlines` |
| `20261127112248` | `include_with_them_in_daily_report_total` |
| `20261127125527` | `allow_employee_customer_whatsapp_without_phone` |
| `20261128205822` | `allow_repeat_employee_customer_submissions` |
| `20261128210909` | `customer_auto_merge_audit_and_phone_normalization` |
| `20261128211017` | `expose_customer_intake_source_in_owner_view` |
| `20261128211135` | `correct_egyptian_phone_canonicalization` |
| `20261128211228` | `allow_internal_customer_master_link_updates_and_backfill` |
| `20261128211347` | `complete_customer_master_backfill_with_privileged_link` |
| `20261128211551` | `preserve_original_report_date_for_report_customer_entries` |
| `20261128213326` | `support_whatsapp_username_customer_identity` |
| `20261128213412` | `include_username_in_customer_inbox_overview` |
| `20261128213730` | `harden_customer_sync_view_and_trigger_permissions` |
| `20261128213900` | `index_whatsapp_identity_lookups_and_conflicts` |
| `20261128214030` | `normalize_hidden_whatsapp_username_marks` |
| `20261128221339` | `employee_task_controls_and_audit` |
| `20261128221608` | `apply_employee_task_controls_to_reports_and_sales` |
| `20261128221728` | `align_migrated_employee_controls_with_november_rules` |
| `20261128221944` | `allow_owner_reset_of_employee_commission_override` |
| `20261128222136` | `enforce_customer_task_controls` |
| `20261128222353` | `secure_employee_customer_registration_permission` |
| `20261128222538` | `extend_employee_task_controls_to_notifications_and_leave` |
| `20261128222702` | `apply_task_settings_to_current_month_performance` |
| `20261128222808` | `secure_monthly_sales_views_with_invoker_rls` |
| `20261128223051` | `central_employee_deduction_controls_and_notifications` |
| `20261128223055` | `enforce_attendance_and_commission_task_settings` |
| `20261128223158` | `complete_notification_permission_rls` |
| `20261128223316` | `preserve_existing_attendance_deduction_behavior` |
| `20261128223446` | `secure_employee_deduction_notifications` |
| `20261128223605` | `restrict_employee_task_management_to_primary_owner` |
| `20261128223608` | `default_attendance_deduction_toggle_enabled` |
| `20261128223655` | `tighten_employee_task_write_permissions_and_report_zero_guard` |
| `20261128223715` | `lock_down_deduction_trigger_functions` |
| `20261128223748` | `add_attendance_deductions_to_employee_controls` |
| `20261128223759` | `default_attendance_deduction_employee_eligibility` |
| `20261128223900` | `fix_owner_only_task_settings_and_default_reset` |
| `20261128223942` | `improve_employee_task_audit_previous_value` |
| `20261128223954` | `allow_multiple_manual_deductions_per_day` |
| `20261128224117` | `validate_report_deduction_amount` |
| `20261129142325` | `keep_employee_app_amounts_independent` |
| `20261130121338` | `employee_floating_chat_foundation` |
| `20261130121957` | `secure_web_push_vapid_secret_access` |
| `20261130122159` | `tighten_chat_attachment_path_validation` |
| `20261201152740` | `add_employee_leave_types_and_limits` |
| `20261201152842` | `serialize_leave_quota_checks` |
| `20261201152954` | `preserve_legacy_leave_reasons` |
| `20261201153747` | `configurable_employee_leave_limits` |
| `20261202014034` | `employee_daily_notebook_and_sale_requests` |
| `20261202050724` | `extend_employee_sale_requests_and_link_sales` |
| `20261202064116` | `add_employee_usernames` |
| `20261202064411` | `allow_legacy_employee_creation_without_username` |
| `20261202075239` | `route_attendance_and_smart_replies_to_chat` |
| `20261202075303` | `clarify_attendance_chat_notice_titles` |
| `20261202075316` | `lock_internal_chat_trigger_functions` |
| `20261202174302` | `restore_owner_chat_and_sale_inbox_access` |
| `20261202174325` | `ensure_owner_sale_request_table_grants` |
| `20261203103911` | `teamhub_note_reminders_sharing_reactions` |
| `20261203103927` | `teamhub_push_dispatch_cron` |
| `20261203105429` | `harden_teamhub_note_sharing_reactions_and_due_dates` |
| `20261203105515` | `deduplicate_teamhub_reaction_notifications_and_support_manager_shares` |
| `20261203105539` | `preserve_combined_teamhub_note_sharing_modes` |
| `20261203110059` | `limit_note_reaction_notices_to_first_reaction` |
| `20261203110242` | `allow_manager_reactions_on_shared_teamhub_notes` |
| `20261203110905` | `move_teamhub_note_rls_helpers_to_private_schema` |
| `20261203111024` | `preserve_legacy_note_sharing_compatibility` |
| `20261203112430` | `allow_owner_to_view_selected_teamhub_notes` |
| `20261203112432` | `restrict_note_recipient_lookup_to_active_users` |
| `20261203112528` | `make_campaign_summary_security_invoker` |
| `20261203113541` | `harden_trigger_functions_and_pin_search_paths` |
| `20261203131618` | `allow_employees_to_return_their_own_notes` |
| `20261203131701` | `allow_note_authors_to_read_their_audience` |
| `20261203162609` | `employee_contribution_selected_month` |
| `20261203165345` | `customer_sale_execution_linking` |
| `20261203165714` | `secure_customer_sale_execution_access_and_phone_match` |
| `20261203165750` | `enable_customer_sale_execution_realtime` |
| `20261203165905` | `harden_sale_approval_identity_matching` |
| `20261204161340` | `enforce_active_employee_access` |
| `20261205061036` | `enforce_global_unique_usernames` |

## Safety

This file is a read-only manifest. No migration was applied, rolled back, repaired, or deleted during its creation.
