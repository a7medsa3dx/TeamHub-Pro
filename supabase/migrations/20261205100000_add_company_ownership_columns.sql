-- PROPOSAL ONLY: do not apply to live Supabase without separate explicit approval.
-- Stage 2: add tenant ownership keys and backfill existing single-company records.
-- This migration deliberately does not change RLS policies, application behavior,
-- profile identity, existing PK/unique constraints, or any row content other than
-- the new company_id value.

begin;

do $preflight$
declare
  v_company_count integer;
  v_profile_count integer;
  v_membership_count integer;
  v_company_id uuid;
begin
  select count(*) into v_company_count from public.companies;
  select id into v_company_id from public.companies limit 1;

  if v_company_count <> 1 or v_company_id is null then
    raise exception 'Tenant ownership backfill requires exactly one seeded company; found %', v_company_count;
  end if;

  select count(*) into v_profile_count from public.profiles;
  select count(*) into v_membership_count
  from public.company_memberships
  where company_id = v_company_id;

  if v_profile_count <> v_membership_count then
    raise exception 'Membership preflight failed: profiles %, first-company memberships %',
      v_profile_count, v_membership_count;
  end if;

  if exists (
    select 1
    from public.profiles p
    where not exists (
      select 1 from public.company_memberships m
      where m.profile_id = p.id
        and m.company_id = v_company_id
    )
  ) then
    raise exception 'At least one existing profile has no membership in the first company';
  end if;
end
$preflight$;

do $add_columns$
declare
  v_table text;
  v_tables text[] := array[
    'ad_campaigns',
    'application_types',
    'attendance',
    'attendance_deduction_settings',
    'custom_fields',
    'custom_records',
    'custom_sections',
    'customer_assignments',
    'customer_identity_conflicts',
    'customer_sale_executions',
    'daily_report_customer_apps',
    'daily_report_customers',
    'daily_report_deduction_settings',
    'daily_report_deferrals',
    'daily_report_exemptions',
    'daily_reports',
    'employee_chat_messages',
    'employee_chat_reactions',
    'employee_customer_apps',
    'employee_customers',
    'employee_daily_notes',
    'employee_days_off',
    'employee_deduction_notifications',
    'employee_deductions',
    'employee_employment_acknowledgements',
    'employee_employment_responses',
    'employee_employment_terms',
    'employee_leave_settings',
    'employee_note_audience',
    'employee_note_reactions',
    'employee_note_replies',
    'employee_sale_requests',
    'employee_smart_message_deliveries',
    'employee_smart_messages',
    'employee_task_settings',
    'employee_task_settings_audit',
    'employee_work_schedules',
    'leave_requests',
    'leaves',
    'manager_alerts',
    'master_customer_apps',
    'master_customers',
    'monthly_company_targets',
    'monthly_employee_targets',
    'sales_transactions',
    'work_policy_acknowledgements',
    'work_policy_articles',
    'work_policy_proposals',
    'work_policy_releases',
    'work_policy_round_members',
    'work_policy_vote_rounds',
    'work_policy_votes',
    'work_schedules'
  ];
begin
  foreach v_table in array v_tables loop
    execute format(
      'alter table public.%I add column if not exists company_id uuid',
      v_table
    );
  end loop;
end
$add_columns$;

do $backfill$
declare
  v_table text;
  v_company_id uuid;
  v_tables text[] := array[
    'ad_campaigns',
    'application_types',
    'attendance',
    'attendance_deduction_settings',
    'custom_fields',
    'custom_records',
    'custom_sections',
    'customer_assignments',
    'customer_identity_conflicts',
    'customer_sale_executions',
    'daily_report_customer_apps',
    'daily_report_customers',
    'daily_report_deduction_settings',
    'daily_report_deferrals',
    'daily_report_exemptions',
    'daily_reports',
    'employee_chat_messages',
    'employee_chat_reactions',
    'employee_customer_apps',
    'employee_customers',
    'employee_daily_notes',
    'employee_days_off',
    'employee_deduction_notifications',
    'employee_deductions',
    'employee_employment_acknowledgements',
    'employee_employment_responses',
    'employee_employment_terms',
    'employee_leave_settings',
    'employee_note_audience',
    'employee_note_reactions',
    'employee_note_replies',
    'employee_sale_requests',
    'employee_smart_message_deliveries',
    'employee_smart_messages',
    'employee_task_settings',
    'employee_task_settings_audit',
    'employee_work_schedules',
    'leave_requests',
    'leaves',
    'manager_alerts',
    'master_customer_apps',
    'master_customers',
    'monthly_company_targets',
    'monthly_employee_targets',
    'sales_transactions',
    'work_policy_acknowledgements',
    'work_policy_articles',
    'work_policy_proposals',
    'work_policy_releases',
    'work_policy_round_members',
    'work_policy_vote_rounds',
    'work_policy_votes',
    'work_schedules'
  ];
begin
  select id into strict v_company_id
  from public.companies
  limit 1;

  -- Preserve each trigger's exact pre-migration enabled mode. DISABLE TRIGGER
  -- USER affects every non-internal trigger, including ones an operator may
  -- intentionally have left disabled or enabled ALWAYS/REPLICA. Restore only
  -- triggers that were enabled before this backfill, with their original mode.
  create temporary table tenant_backfill_trigger_state (
    table_name text not null,
    trigger_name text not null,
    enabled_mode char(1) not null,
    primary key (table_name, trigger_name)
  ) on commit drop;

  foreach v_table in array v_tables loop
    insert into pg_temp.tenant_backfill_trigger_state(table_name, trigger_name, enabled_mode)
    select v_table, t.tgname, t.tgenabled
    from pg_catalog.pg_trigger t
    join pg_catalog.pg_class c on c.oid = t.tgrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = v_table
      and not t.tgisinternal
      and t.tgenabled <> 'D';

    execute format('alter table public.%I disable trigger user', v_table);
    execute format(
      'update public.%I set company_id = $1 where company_id is null',
      v_table
    ) using v_company_id;

    -- Restore the exact prior mode. Triggers already disabled before this
    -- migration remain disabled; no trigger is accidentally re-enabled.
    perform 1;
    declare
      v_trigger record;
    begin
      for v_trigger in
        select trigger_name, enabled_mode
        from pg_temp.tenant_backfill_trigger_state
        where table_name = v_table
      loop
        if v_trigger.enabled_mode = 'A' then
          execute format('alter table public.%I enable always trigger %I', v_table, v_trigger.trigger_name);
        elsif v_trigger.enabled_mode = 'R' then
          execute format('alter table public.%I enable replica trigger %I', v_table, v_trigger.trigger_name);
        else
          execute format('alter table public.%I enable trigger %I', v_table, v_trigger.trigger_name);
        end if;
      end loop;
    end;
  end loop;
end
$backfill$;

do $constraints$
declare
  v_table text;
  v_constraint text;
  v_tables text[] := array[
    'ad_campaigns',
    'application_types',
    'attendance',
    'attendance_deduction_settings',
    'custom_fields',
    'custom_records',
    'custom_sections',
    'customer_assignments',
    'customer_identity_conflicts',
    'customer_sale_executions',
    'daily_report_customer_apps',
    'daily_report_customers',
    'daily_report_deduction_settings',
    'daily_report_deferrals',
    'daily_report_exemptions',
    'daily_reports',
    'employee_chat_messages',
    'employee_chat_reactions',
    'employee_customer_apps',
    'employee_customers',
    'employee_daily_notes',
    'employee_days_off',
    'employee_deduction_notifications',
    'employee_deductions',
    'employee_employment_acknowledgements',
    'employee_employment_responses',
    'employee_employment_terms',
    'employee_leave_settings',
    'employee_note_audience',
    'employee_note_reactions',
    'employee_note_replies',
    'employee_sale_requests',
    'employee_smart_message_deliveries',
    'employee_smart_messages',
    'employee_task_settings',
    'employee_task_settings_audit',
    'employee_work_schedules',
    'leave_requests',
    'leaves',
    'manager_alerts',
    'master_customer_apps',
    'master_customers',
    'monthly_company_targets',
    'monthly_employee_targets',
    'sales_transactions',
    'work_policy_acknowledgements',
    'work_policy_articles',
    'work_policy_proposals',
    'work_policy_releases',
    'work_policy_round_members',
    'work_policy_vote_rounds',
    'work_policy_votes',
    'work_schedules'
  ];
begin
  foreach v_table in array v_tables loop
    v_constraint := v_table || '_company_id_fkey';

    if not exists (
      select 1
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
      where n.nspname = 'public'
        and t.relname = v_table
        and c.conname = v_constraint
    ) then
      execute format(
        'alter table public.%I add constraint %I foreign key (company_id) references public.companies(id) not valid',
        v_table,
        v_constraint
      );
    end if;

    execute format(
      'alter table public.%I validate constraint %I',
      v_table,
      v_constraint
    );

    execute format(
      'create index if not exists %I on public.%I (company_id)',
      v_table || '_company_id_idx',
      v_table
    );
  end loop;
end
$constraints$;

do $verify$
declare
  v_table text;
  v_missing bigint;
  v_tables text[] := array[
    'ad_campaigns',
    'application_types',
    'attendance',
    'attendance_deduction_settings',
    'custom_fields',
    'custom_records',
    'custom_sections',
    'customer_assignments',
    'customer_identity_conflicts',
    'customer_sale_executions',
    'daily_report_customer_apps',
    'daily_report_customers',
    'daily_report_deduction_settings',
    'daily_report_deferrals',
    'daily_report_exemptions',
    'daily_reports',
    'employee_chat_messages',
    'employee_chat_reactions',
    'employee_customer_apps',
    'employee_customers',
    'employee_daily_notes',
    'employee_days_off',
    'employee_deduction_notifications',
    'employee_deductions',
    'employee_employment_acknowledgements',
    'employee_employment_responses',
    'employee_employment_terms',
    'employee_leave_settings',
    'employee_note_audience',
    'employee_note_reactions',
    'employee_note_replies',
    'employee_sale_requests',
    'employee_smart_message_deliveries',
    'employee_smart_messages',
    'employee_task_settings',
    'employee_task_settings_audit',
    'employee_work_schedules',
    'leave_requests',
    'leaves',
    'manager_alerts',
    'master_customer_apps',
    'master_customers',
    'monthly_company_targets',
    'monthly_employee_targets',
    'sales_transactions',
    'work_policy_acknowledgements',
    'work_policy_articles',
    'work_policy_proposals',
    'work_policy_releases',
    'work_policy_round_members',
    'work_policy_vote_rounds',
    'work_policy_votes',
    'work_schedules'
  ];
begin
  foreach v_table in array v_tables loop
    execute format(
      'select count(*) from public.%I where company_id is null',
      v_table
    ) into v_missing;

    if v_missing <> 0 then
      raise exception 'Tenant backfill incomplete for %. Rows without company_id: %',
        v_table, v_missing;
    end if;
  end loop;
end
$verify$;


-- Keep legacy single-company writes tagged during the compatibility period.
-- This trigger intentionally fails closed if a second company exists. The
-- membership-aware trigger must replace it before multi-company onboarding.
create or replace function public.set_legacy_company_id()
returns trigger
language plpgsql
security definer
set search_path = ''
set row_security = off
as $function$
declare
  v_company_count integer;
  v_company_id uuid;
begin
  select count(*) into v_company_count from public.companies;
  if v_company_count <> 1 then
    raise exception 'Company-scoped writes are paused until tenant-aware application authorization is enabled';
  end if;

  select id into strict v_company_id from public.companies limit 1;

  if new.company_id is null then
    new.company_id := v_company_id;
  elsif new.company_id <> v_company_id then
    raise exception 'Legacy application cannot write outside its initial company';
  end if;

  if tg_op = 'UPDATE' then
    if new.company_id is distinct from old.company_id then
      raise exception 'A record cannot be reassigned to another company';
    end if;
  end if;

  return new;
end
$function$;

revoke all on function public.set_legacy_company_id() from public, anon, authenticated;

do $legacy_triggers$
declare
  v_table text;
  v_tables text[] := array[

    'ad_campaigns',
    'application_types',
    'attendance',
    'attendance_deduction_settings',
    'custom_fields',
    'custom_records',
    'custom_sections',
    'customer_assignments',
    'customer_identity_conflicts',
    'customer_sale_executions',
    'daily_report_customer_apps',
    'daily_report_customers',
    'daily_report_deduction_settings',
    'daily_report_deferrals',
    'daily_report_exemptions',
    'daily_reports',
    'employee_chat_messages',
    'employee_chat_reactions',
    'employee_customer_apps',
    'employee_customers',
    'employee_daily_notes',
    'employee_days_off',
    'employee_deduction_notifications',
    'employee_deductions',
    'employee_employment_acknowledgements',
    'employee_employment_responses',
    'employee_employment_terms',
    'employee_leave_settings',
    'employee_note_audience',
    'employee_note_reactions',
    'employee_note_replies',
    'employee_sale_requests',
    'employee_smart_message_deliveries',
    'employee_smart_messages',
    'employee_task_settings',
    'employee_task_settings_audit',
    'employee_work_schedules',
    'leave_requests',
    'leaves',
    'manager_alerts',
    'master_customer_apps',
    'master_customers',
    'monthly_company_targets',
    'monthly_employee_targets',
    'sales_transactions',
    'work_policy_acknowledgements',
    'work_policy_articles',
    'work_policy_proposals',
    'work_policy_releases',
    'work_policy_round_members',
    'work_policy_vote_rounds',
    'work_policy_votes',
    'work_schedules'
  ];
begin
  foreach v_table in array v_tables loop
    execute format('drop trigger if exists trg_set_company_id on public.%I', v_table);
    execute format(
      'create trigger trg_set_company_id before insert or update on public.%I for each row execute function public.set_legacy_company_id()',
      v_table
    );
  end loop;
end
$legacy_triggers$;

-- Keep company_id nullable for this compatibility stage. The legacy PWA and
-- deployed Edge Functions do not yet pass tenant context on every write.
-- Before any second company is onboarded, the next stage must add tenant-aware
-- write handling, validate all parent/child company matches, and then enforce
-- NOT NULL + composite same-company FKs + tenant RLS.
commit;
