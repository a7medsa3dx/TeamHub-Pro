import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";

const {PGlite}=await import(process.env.TEAMHUB_PGLITE_MODULE
  ?pathToFileURL(process.env.TEAMHUB_PGLITE_MODULE).href:"@electric-sql/pglite");
const check=await readFile(new URL("../supabase/checks/employee_sale_review_schema_preflight.sql",import.meta.url),"utf8");
const db=new PGlite();
const approval="public.approve_employee_sale_request(uuid)", commission="public.get_monthly_commissions(date)";
async function inspect(){
  await db.exec("begin read only");
  try{return (await db.query(check)).rows[0];}
  finally{await db.exec("rollback");}
}
try {
  const empty=await inspect();
  assert.deepEqual(empty.routine_present,{[approval]:false,[commission]:false});
  assert.equal(empty.table_metadata.employee_sale_requests.exists,false);

  // Catalog fixtures only. The sentinel routines must never execute.
  await db.exec(`
    create table public.employee_sale_requests(id bigint generated always as identity primary key,status text not null);
    alter table public.employee_sale_requests enable row level security;
    create table public.customer_sale_executions(id uuid primary key, sale_request_id bigint unique);
    create function public.approve_employee_sale_request(uuid) returns void language plpgsql as
      $$ begin raise exception 'must not execute'; end; $$;
    create function public.get_monthly_commissions(date) returns void language plpgsql as
      $$ begin raise exception 'must not execute'; end; $$;
    create function public.fixture_review() returns trigger language plpgsql as
      $$ begin raise exception 'must not execute'; end; $$;
    create trigger fixture_update before update on public.employee_sale_requests
      for each row execute function public.fixture_review();
    create trigger fixture_insert before insert on public.employee_sale_requests
      for each row execute function public.fixture_review();
    alter table public.employee_sale_requests disable trigger fixture_insert;
    create rule fixture_update_rule as on update to public.employee_sale_requests do also nothing;
  `);
  const report=await inspect();
  assert.deepEqual(report.routine_present,{[approval]:true,[commission]:true});
  assert.deepEqual(report.table_metadata.employee_sale_requests.columns.id,
    {type:"bigint",not_null:true,has_default:false,identity:"a"});
  assert.equal(report.table_metadata.employee_sale_requests.rls_enabled,true);
  assert.deepEqual(report.table_metadata.employee_sale_requests.write_hooks,
    [{name:"fixture_update",function:"fixture_review()",on_insert:false,on_update:true}]);
  assert.deepEqual(report.table_metadata.employee_sale_requests.write_rules,["fixture_update_rule"]);
  assert.deepEqual(report.table_metadata.customer_sale_executions.unique_index_names,
    ["customer_sale_executions_pkey","customer_sale_executions_sale_request_id_key"]);
  console.log("Sale review preflight passed against empty and populated local catalogs without executing any routine.");
} finally {
  await db.close();
}
