/** Runs the real sales-view definitions on an isolated in-memory PostgreSQL fixture. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const {PGlite}=await import(process.env.TEAMHUB_PGLITE_MODULE ?
  pathToFileURL(process.env.TEAMHUB_PGLITE_MODULE).href : "@electric-sql/pglite");
const sql=await readFile(new URL("../supabase/drafts/20261206_tenant_aware_views.sql.draft",import.meta.url),"utf8");
const definitions=source=>{
  const start=source.indexOf("create or replace function public.get_company_employee_task_setting");
  const end=source.indexOf("create or replace view public.campaign_summary");
  assert.ok(start>=0 && end>start);
  return source.slice(start,end);
};
const db=new PGlite();
const ids=Array.from({length:9},(_,i)=>`00000000-0000-4000-8000-${String(i+1).padStart(12,"0")}`);
const [north,south,northOwner,southOwner,shared,northStaff,offStaff,emptyStaff]=ids;
const c=(x)=>`'${x}'`;
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema private;
    grant usage on schema private to authenticated;
    create table company_memberships(company_id uuid, user_id uuid, status text, role text,
      employee_code text, display_name text, primary key(company_id,user_id));
    create table profiles(id uuid primary key, account_status text, employee_code text, full_name text);
    create table sales_transactions(company_id uuid, employee_id uuid, sale_date date, sale_type text, amount numeric);
    create table monthly_employee_targets(company_id uuid, employee_id uuid, month_start date, target_amount numeric,
      primary key(company_id,employee_id,month_start));
    create table monthly_company_targets(company_id uuid, month_start date, target_amount numeric,
      primary key(company_id,month_start));
    create table employee_task_settings(company_id uuid, employee_id uuid, setting_key text, setting_value jsonb,
      effective_from date, updated_at timestamptz default now());
    create function public.cairo_today() returns date language sql stable as $$ select date '2027-05-15' $$;
    insert into profiles (id,account_status,full_name) values
      (${c(northOwner)},'active','North owner'),(${c(southOwner)},'active','South owner'),
      (${c(shared)},'active','Shared'),(${c(northStaff)},'active','North rep'),
      (${c(offStaff)},'inactive','Inactive rep'),(${c(emptyStaff)},'active','No sales');
    insert into company_memberships (company_id,user_id,status,role) values
      (${c(north)},${c(northOwner)},'active','owner'),(${c(south)},${c(southOwner)},'active','owner'),
      (${c(north)},${c(shared)},'active','member'),(${c(south)},${c(shared)},'active','member'),
      (${c(north)},${c(northStaff)},'active','member'),
      (${c(north)},${c(offStaff)},'active','member'),(${c(north)},${c(emptyStaff)},'active','member');
    -- The restrictive tenant policies are exercised with fixture actor and membership helpers.
    create function private.has_active_company_membership(cid uuid) returns boolean language sql stable
      security definer set search_path='' as $$ select exists(select 1 from public.company_memberships
        where company_id=cid and status='active' and user_id=current_setting('fixture.actor')::uuid) $$;
    create function private.has_company_role(cid uuid, allowed text[]) returns boolean language sql stable
      security definer set search_path='' as $$ select exists(select 1 from public.company_memberships
        where company_id=cid and status='active' and role=any(allowed) and user_id=current_setting('fixture.actor')::uuid) $$;
    grant select on profiles, company_memberships, sales_transactions, monthly_employee_targets,
      monthly_company_targets, employee_task_settings to authenticated;
    insert into monthly_company_targets values
      (${c(north)},'2027-02-01',1000),(${c(south)},'2026-12-01',50000);
    insert into monthly_employee_targets values
      (${c(north)},${c(shared)},'2026-12-01',200),
      (${c(north)},${c(northStaff)},'2027-01-01',250),
      (${c(north)},${c(offStaff)},'2027-04-01',500),
      (${c(south)},${c(shared)},'2026-12-01',10000);
    insert into employee_task_settings (company_id,employee_id,setting_key,setting_value,effective_from)
      values (${c(north)},${c(northStaff)},'sales_target_enabled','false','2026-01-01'),
             (${c(south)},${c(shared)},'commission_rate','2','2026-01-01');
    insert into sales_transactions values
      (${c(north)},${c(shared)},'2026-12-01','plus',100),
      (${c(north)},${c(shared)},'2026-12-31','triple_zero',60),
      (${c(north)},${c(shared)},'2027-03-31','plus',90),
      (${c(north)},${c(northStaff)},'2027-02-02','plus',200),
      (${c(north)},${c(offStaff)},'2027-04-23','plus',300),
      (${c(south)},${c(shared)},'2026-12-31','triple_zero',9999);
  `);
  const policies=await readFile(new URL("../supabase/drafts/20261206_operational_tenant_rls_guards.sql.draft",import.meta.url),"utf8");
  for (const table of ["company_memberships","sales_transactions","monthly_employee_targets","monthly_company_targets","employee_task_settings"]) {
    await db.exec(`alter table public.${table} enable row level security;
      create policy fixture_base on public.${table} for select to authenticated using (true);`);
    const actual=policies.match(new RegExp(`create policy tenant_guard_${table}\\b[\\s\\S]*?;`))?.[0];
    if (actual) await db.exec(actual);
    else {
      assert.equal(table,"company_memberships");
      await db.exec(`create policy fixture_membership_company on company_memberships as restrictive for select
        to authenticated using (private.has_active_company_membership(company_id));`);
    }
  }
  const columnInfo=async()=> (await db.query(`select table_name,column_name,data_type from information_schema.columns
      where table_schema='public' and table_name in ('monthly_employee_sales_performance','monthly_company_sales_performance')
      order by table_name,ordinal_position`)).rows;
  let before;
  if(process.env.TEAMHUB_SALES_BASELINE_SQL) {
    await db.exec(definitions(await readFile(process.env.TEAMHUB_SALES_BASELINE_SQL,"utf8")));
    before=await columnInfo();
  }
  await db.exec(definitions(sql));
  await db.exec("alter table sales_transactions add column id bigint generated always as identity, add column customer_phone text;");
  const ledgerStart=sql.indexOf("create or replace view public.company_sales_history");
  const ledgerEnd=sql.indexOf("-- No anonymous reporting",ledgerStart);
  assert.ok(ledgerStart>=0 && ledgerEnd>ledgerStart);
  await db.exec(sql.slice(ledgerStart,ledgerEnd));
  if(before) assert.deepEqual(await columnInfo(),before);
  await db.exec("grant select on monthly_employee_sales_performance, monthly_company_sales_performance to authenticated;");
  const as=async id=>db.exec(`reset role; set fixture.actor = ${c(id)}; set role authenticated`);
  const months=async()=> (await db.query(`select company_id,month_start::text as month,
      company_target::float8 as target,total_sales::float8 as sales,transaction_count::int as count,
      achievement_percentage::float8 as ratio,remaining_target::float8 as remaining
      from monthly_company_sales_performance order by month`)).rows;
  const history=async()=> (await db.query(`select company_id,sale_date::text as date,sale_type,amount::float8 as amount
    from company_sales_history where employee_id=$1 and sale_date>='2026-12-01' and sale_date<'2027-01-01'
    order by sale_date desc,id desc`,[shared])).rows;
  await as(northOwner);
  assert.deepEqual(await history(),[
    {company_id:north,date:"2026-12-31",sale_type:"triple_zero",amount:60},
    {company_id:north,date:"2026-12-01",sale_type:"plus",amount:100}
  ]);
  const cols=(await db.query(`select column_name from information_schema.columns
    where table_name='company_sales_history' order by ordinal_position`)).rows.map(x=>x.column_name);
  assert.deepEqual(cols,["id","company_id","employee_id","sale_date","sale_type","amount"]);
  assert.equal((await db.query(`select count(*)::int as n from company_sales_history where employee_id=$1`,[offStaff])).rows[0].n,0);
  const [{anonymous,writable}]=(await db.query(`select has_table_privilege('anon','company_sales_history','select') as anonymous,
     has_table_privilege('authenticated','company_sales_history','update') as writable`)).rows;
  assert.equal(anonymous,false);
  assert.equal(writable,false);
  assert.deepEqual(await months(),[
    {company_id:north,month:"2026-12-01",target:null,sales:160,count:2,ratio:null,remaining:null},
    {company_id:north,month:"2027-01-01",target:null,sales:0,count:0,ratio:null,remaining:null},
    {company_id:north,month:"2027-02-01",target:1000,sales:200,count:1,ratio:0,remaining:1000},
    {company_id:north,month:"2027-03-01",target:null,sales:90,count:1,ratio:null,remaining:null},
  ]);
  const emp=async(month,company)=> (await db.query(`select employee_id, total_sales::float8 as sales,
    target_amount::float8 as target, achievement_percentage::float8 as ratio, commission_amount::float8 as commission
    from monthly_employee_sales_performance where month_start=$1 and company_id=$2 order by employee_id`,[month,company])).rows;
  assert.deepEqual(await emp("2026-12-01",north),[{employee_id:shared,sales:160,target:200,ratio:80,commission:0.8}]);
  assert.deepEqual(await emp("2027-01-01",north),[{employee_id:northStaff,sales:0,target:250,ratio:null,commission:0}]);
  assert.deepEqual((await emp("2027-02-01",north)).map(x=>x.employee_id),[shared,northStaff,emptyStaff]);
  assert.deepEqual(await emp("2027-03-01",north),[{employee_id:shared,sales:90,target:null,ratio:null,commission:0}]);
  assert.deepEqual(await emp("2027-04-01",north),[]);
  await as(southOwner);
  assert.deepEqual(await history(),[{company_id:south,date:"2026-12-31",sale_type:"triple_zero",amount:9999}]);
  assert.deepEqual(await months(),[{company_id:south,month:"2026-12-01",target:50000,sales:9999,count:1,ratio:20,remaining:40001}]);
  assert.deepEqual(await emp("2026-12-01",north),[]);
  assert.deepEqual(await emp("2026-12-01",south),[{employee_id:shared,sales:9999,target:10000,ratio:99.99,commission:199.98}]);
  await as(shared);
  assert.deepEqual(await history(),[]);
  assert.deepEqual(await months(),[]);
  console.log("Verified sales-only, employee-target-only, existing company-target and independent two-company reporting and read-only sales history fixtures.");
} finally {
  await db.close();
}
