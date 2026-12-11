/** Exact report/customer/alert associations through real drafts with synthetic data only. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const {PGlite} = await import(process.env.TEAMHUB_PGLITE_MODULE ?
  pathToFileURL(process.env.TEAMHUB_PGLITE_MODULE).href : "@electric-sql/pglite");
const db = new PGlite();
const draft = name => readFile(new URL(`../supabase/drafts/${name}.sql.draft`,import.meta.url),"utf8");
const ids = Array.from({length:9},(_,i)=>`00000000-0000-4000-8000-${String(i+1).padStart(12,"0")}`);
const [owner,employee,otherOwner,otherEmployee,otherCompany,report,altReport,otherReport,campaign] = ids;
try {
  const [{today,prior,tomorrow}] = (await db.query(`select
    ((now() at time zone 'Africa/Cairo')::date)::text as today,
    ((now() at time zone 'Africa/Cairo')::date-1)::text as prior,
    ((now() at time zone 'Africa/Cairo')::date+1)::text as tomorrow`)).rows;
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema private;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to anon,authenticated;
    create table public.company_settings (id boolean primary key, company_name text);
    create table public.profiles (id uuid primary key, role text not null, active boolean not null,
      employee_code text,full_name text,job_title text,created_at timestamptz not null default now());
    insert into public.company_settings values (true,'Fixture North');
    insert into public.profiles (id,role,active) values ('${owner}','owner',true),('${employee}','employee',true);
  `);
  await db.exec(await draft("20261205_workspace_membership_foundation"));
  const [{id:company}] = (await db.query("select id from public.companies where slug='fixture-north'")).rows;
  await db.exec(`
    create table public.company_workspace_settings(company_id uuid primary key);
    alter table public.company_workspace_settings enable row level security;
    insert into public.profiles(id,role,active) values ('${otherOwner}','owner',true),('${otherEmployee}','employee',true);
    insert into public.companies (id,name,slug,created_by) values ('${otherCompany}','Fixture South','fixture-south','${otherOwner}');
    insert into public.company_memberships (company_id,user_id,role) values
      ('${otherCompany}','${otherOwner}','owner'),('${otherCompany}','${otherEmployee}','member');
    create table public.daily_reports (
      id uuid primary key,company_id uuid not null,employee_id uuid not null,report_date date,campaign_id uuid);
    create table public.employee_customers (
      id int primary key,company_id uuid not null,employee_id uuid not null,report_date date,campaign_id uuid,
      source_report_id uuid,source_kind text,phone text,whatsapp_username text,notes text);
    create table public.ad_campaigns (
      id uuid primary key, company_id uuid not null, status text, starts_on date, ends_on date, archived_at timestamptz);
    insert into public.ad_campaigns values ('${campaign}','${company}','open','${prior}',null,null);
    create table public.daily_report_exemptions (company_id uuid,employee_id uuid,report_date date);
    create table public.daily_report_deferrals (company_id uuid,employee_id uuid,report_date date,deadline_at timestamptz,return_date date);
    insert into public.daily_report_exemptions values ('${company}','${employee}','${today}');
    insert into public.daily_report_deferrals values
      ('${company}','${employee}','${today}','${tomorrow}T16:00:00Z','${tomorrow}');
    create table public.manager_alerts (
      id int primary key,company_id uuid not null,ref_id text,kind text,is_read boolean,created_at timestamptz);
    insert into public.manager_alerts values
      (1,'${company}','${report}','new_report',false,now()),
      (2,'${company}','${otherReport}','new_report',false,now()),
      (3,'${company}','${altReport}','other',false,now()),
      (4,'${otherCompany}','${otherReport}','report_edited',true,now());
    create table public.employee_task_settings (
      company_id uuid,employee_id uuid,setting_key text,setting_value jsonb,effective_from date,updated_at timestamptz);
    insert into public.daily_reports values
      ('${report}','${company}','${employee}','${today}','${campaign}'),
      ('${altReport}','${company}','${employee}','${prior}',null),
      ('${otherReport}','${otherCompany}','${otherEmployee}','${today}',null);
    insert into public.employee_customers (id,company_id,employee_id,report_date,campaign_id,source_report_id,source_kind,phone)
    values
      (1,'${company}','${employee}','${today}','${campaign}','${report}','daily_report','0001'),
      (2,'${company}','${employee}','${today}','${campaign}',null,'legacy','0002'),
      (3,'${company}','${employee}','${today}',null,'${report}','daily_report','0003'),
      (4,'${company}','${employee}','${prior}',null,'${altReport}','legacy','0004'),
      (5,'${otherCompany}','${otherEmployee}','${today}',null,'${otherReport}','daily_report','0005'),
      (6,'${company}','${employee}','${today}','${campaign}','${report}','manual','0006');
  `);
  await db.exec(await draft("20261205_workspace_membership_rls"));
  for (const table of ["employee_customers","daily_reports","employee_task_settings","manager_alerts"]) {
    await db.exec(`alter table public.${table} enable row level security;
      grant select on public.${table} to authenticated;
      create policy fixture_read on public.${table} for select to authenticated
      using (private.has_active_company_membership(company_id));`);
  }
  const tenantViews = await draft("20261206_tenant_aware_views");
  const helper = tenantViews.slice(tenantViews.indexOf("create or replace function public.get_company_employee_task_setting"),
    tenantViews.indexOf("create or replace view public.monthly_employee_sales_performance"));
  await db.exec(helper);
  await db.exec(await draft("20261211_company_report_linked_customers"));
  await db.exec(await draft("20261211_company_report_alerts"));
  await db.exec(await draft("20261211_company_employee_report_write_context"));
  assert.equal((await db.query(`select has_function_privilege(
    'authenticated','private.company_employee_report_write_context(uuid,date)','execute') as exposed`)).rows[0].exposed,false);
  async function context(actor,workspace,date=today) {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[actor??""]);
    return (await db.query("select private.company_employee_report_write_context($1,$2) as c",[workspace,date])).rows[0].c;
  }
  const ctx=await context(employee,company);
  assert.equal(ctx.employee_id,employee);
  assert.equal(ctx.report_id,report);
  assert.equal(ctx.existing_campaign_id,campaign);
  assert.equal(ctx.open_campaign_id,campaign);
  assert.equal(ctx.exempt,true);
  assert.equal(ctx.legacy_return_date,tomorrow);
  assert.equal(ctx.daily_reports_required,true);
  assert.equal((await context(otherEmployee,otherCompany)).open_campaign_id,null);
  for (const args of [[employee,otherCompany],[owner,company],[null,company]]) {
    await assert.rejects(()=>context(...args), error=>error?.code==="42501");
  }
  await assert.rejects(()=>context(employee,company,"infinity"), error=>error?.code==="22023");
  async function read(user, role="authenticated", alerts=false) {
    assert.ok(["anon","authenticated"].includes(role));
    await db.exec(`set role ${role}`);
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user??""]);
      return (await db.query(alerts ? "select id from public.company_report_alerts order by id"
        : "select customer_id as id from public.company_report_linked_customers order by customer_id")).rows.map(row=>row.id);
    } finally {
      await db.exec('reset role; reset "request.jwt.claim.sub"');
    }
  }
  assert.deepEqual(await read(owner),[1,4]);
  assert.deepEqual(await read(otherOwner),[5]);
  assert.deepEqual(await read(employee),[]);
  await assert.rejects(()=>read(null,"anon"), error=>error?.code==="42501");
  assert.deepEqual(await read(owner,"authenticated",true),[1]);
  assert.deepEqual(await read(otherOwner,"authenticated",true),[4]);
  assert.deepEqual(await read(employee,"authenticated",true),[]);
  await assert.rejects(()=>read(null,"anon",true), error=>error?.code==="42501");
  await db.query(`insert into public.employee_task_settings values
    ($1,$2,'reports_visible_to_manager','false'::jsonb,'${prior}',now())`,[company,employee]);
  assert.deepEqual(await read(owner),[]);
  assert.deepEqual(await read(otherOwner),[5]);
  assert.deepEqual(await read(owner,"authenticated",true),[]);
  assert.deepEqual(await read(otherOwner,"authenticated",true),[4]);
  await db.query(`insert into public.employee_task_settings values
    ($1,$2,'daily_reports_required','false'::jsonb,'${prior}',now())`,[company,employee]);
  assert.equal((await context(employee,company)).daily_reports_required,false);
  assert.equal((await db.query("select count(*)::int as n from public.daily_reports")).rows[0].n,3);
  console.log("Report context, customer links and alerts SQL smoke passed (two synthetic companies).");
} finally {
  await db.close();
}
