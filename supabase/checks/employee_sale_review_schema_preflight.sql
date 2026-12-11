-- Read-only metadata. Use the synthetic local database or isolated staging.
-- Function existence and unique indexes do not establish transaction behavior.
with routines(signature) as (
  values ('public.approve_employee_sale_request(uuid)'),
         ('public.get_monthly_commissions(date)')
),
targets(table_name) as (
  values ('employee_sale_requests'), ('sales_transactions'), ('customer_sale_executions'),
         ('master_customers'), ('master_customer_apps'), ('application_types'),
         ('employee_chat_messages')
),
relations as (
  select table_name, pg_catalog.to_regclass('public.' || table_name) as relid
  from targets
)
select
  (select jsonb_object_agg(signature, pg_catalog.to_regprocedure(signature) is not null)
     from routines) as routine_present,
  (select jsonb_object_agg(r.table_name, jsonb_build_object(
    'exists', c.oid is not null,
    'rls_enabled', coalesce(c.relrowsecurity, false),
    'columns', coalesce((select jsonb_object_agg(a.attname,
      jsonb_build_object('type', pg_catalog.format_type(a.atttypid, a.atttypmod),
        'not_null', a.attnotnull, 'has_default', a.atthasdef, 'identity', a.attidentity))
      from pg_catalog.pg_attribute a
      where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped), '{}'::jsonb),
    'write_hooks', coalesce((select jsonb_agg(jsonb_build_object(
      'name', t.tgname, 'function', t.tgfoid::regprocedure::text,
      'on_insert', (t.tgtype::int & 4) <> 0, 'on_update', (t.tgtype::int & 16) <> 0)
      order by t.tgname)
      from pg_catalog.pg_trigger t
      where t.tgrelid = c.oid and not t.tgisinternal and t.tgenabled in ('O','A')
        and (t.tgtype::int & 20) <> 0), '[]'::jsonb),
    'write_rules', coalesce((select jsonb_agg(w.rulename order by w.rulename)
      from pg_catalog.pg_rewrite w
      where w.ev_class = c.oid and w.ev_type in ('2','3') and w.ev_enabled in ('O','A')), '[]'::jsonb),
    'unique_index_names', coalesce((select jsonb_agg(i.relname order by i.relname)
      from pg_catalog.pg_index ix join pg_catalog.pg_class i on i.oid = ix.indexrelid
      where ix.indrelid = c.oid and ix.indisunique and ix.indisvalid), '[]'::jsonb)
  )) from relations r left join pg_catalog.pg_class c on c.oid = r.relid) as table_metadata;
