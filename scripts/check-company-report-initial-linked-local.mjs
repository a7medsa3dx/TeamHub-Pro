/** Real unapplied drafts against a disposable PGlite database, synthetic data only. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const {PGlite}=await import(process.env.TEAMHUB_PGLITE_MODULE?
  pathToFileURL(process.env.TEAMHUB_PGLITE_MODULE).href:"@electric-sql/pglite");
const db=new PGlite(),id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const [north,south,staff,peer,manager,cn,cs]=Array.from({length:7},(_,i)=>id(i+1));
const draft=name=>readFile(new URL(`../supabase/drafts/${name}.sql.draft`,import.meta.url),"utf8");
const q=async(sql,args=[])=> (await db.query(sql,args)).rows;
const tbl="public.submit_employee_daily_report_initial_with_customers(uuid,uuid,date,uuid,integer,integer,integer,integer,integer,text,jsonb)";
try{
  const [{today}]=await q("select ((statement_timestamp() at time zone 'Africa/Cairo')::date)::text as today");
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema private;create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create table public.companies(id uuid primary key,status text);
    create table public.profiles(id uuid primary key,active boolean,account_status text);
    create table public.company_memberships(company_id uuid,user_id uuid,role text,status text,unique(company_id,user_id));
    create table public.employee_task_settings(company_id uuid,employee_id uuid,setting_key text,setting_value jsonb,effective_from date,updated_at timestamptz default now());
    create table public.ad_campaigns(id uuid primary key,company_id uuid,title text,status text,archived_at timestamptz,starts_on date,ends_on date);
    create table public.daily_reports(id uuid primary key default gen_random_uuid(),company_id uuid,employee_id uuid,report_date date,campaign_id uuid,campaign_title_snapshot text,
      total_messages integer,interested integer,no_reply integer,not_interested integer,with_them integer,notes text,
      unique(company_id,employee_id,report_date),unique(company_id,id));
    create table public.employee_customers(id integer primary key generated always as identity,company_id uuid,employee_id uuid,report_date date,campaign_id uuid,
      source_report_id uuid,source_kind text,phone text,phone_raw text,whatsapp_username text,is_foreign boolean,notes text,unique(company_id,id),
      foreign key(company_id,source_report_id) references public.daily_reports(company_id,id));
    create table public.application_types(id integer primary key,active boolean);
    create table public.employee_customer_apps(company_id uuid,customer_id integer,application_type_id integer references public.application_types(id),amount numeric
      check(amount<>777), foreign key(company_id,customer_id) references public.employee_customers(company_id,id));
    insert into public.companies values ('${north}','active'),('${south}','active');
    insert into public.profiles values ('${staff}',true,'active'),('${peer}',true,'active'),('${manager}',true,'active');
    insert into public.company_memberships values ('${north}','${staff}','member','active'),('${south}','${staff}','member','active'),
      ('${north}','${peer}','member','active'),('${north}','${manager}','owner','active');
    insert into public.ad_campaigns values ('${cn}','${north}','North','open',null,'${today}',null),
      ('${cs}','${south}','South','open',null,'${today}',null);
    insert into public.application_types values (1,true),(2,true),(3,false);
  `);
  const viewSql=await draft("20261206_tenant_aware_views");
  await db.exec(viewSql.slice(viewSql.indexOf("create or replace function public.get_company_employee_task_setting"),
    viewSql.indexOf("create or replace view public.monthly_employee_sales_performance")));
  await db.exec(await draft("20261211_company_employee_report_initial_submit"));
  await db.exec(await draft("20261211_company_employee_report_initial_with_customers"));
  await db.exec(await draft("20261211_company_employee_report_initial_with_customers"));
  for(const role of ["anon","authenticated","service_role"]){
    assert.equal((await q("select has_function_privilege($1,$2,'execute') as allowed",[role,tbl]))[0].allowed,false);
  }
  await q("insert into private.company_report_application_allowlist values ($1,'1'),($1,'3'),($2,'2')",[north,south]);
  await db.exec(`grant execute on function ${tbl} to service_role`); // Synthetic fixture only.
  const raw=(app=1,amount=12)=>({phone:"01000000001",whatsapp_username:"@FixtureUser",is_foreign:false,notes:"  synthetic  ",
    apps:[{application_type_id:app,amount}]});
  const call="select report_id,company_id,report_date::text,campaign_id,customer_count from public.submit_employee_daily_report_initial_with_customers($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)";
  async function submit({actor=staff,company=north,campaign=cn,customers=[raw()],count=customers.length,role="service_role"}={}){
    await db.exec("set role "+role);
    try{return await q(call,[actor,company,today,campaign,3+count,1,1,1,count,null,JSON.stringify(customers)]);}
    finally{await db.exec("reset role");}
  }
  const totals=async()=> (await q("select (select count(*)::int from public.daily_reports) reports,(select count(*)::int from public.employee_customers) customers,(select count(*)::int from public.employee_customer_apps) apps"))[0];
  for(const role of ["anon","authenticated"])await assert.rejects(submit({role}),{code:"42501"});
  await assert.rejects(submit({actor:manager}),{code:"42501"});
  await assert.rejects(submit({actor:peer,company:south,campaign:cs}),{code:"42501"});
  await assert.rejects(submit({campaign:cs}),{code:"PT409"});
  await assert.rejects(submit({count:2}),{code:"22023"});
  await assert.rejects(submit({customers:[raw(2)]}),{code:"42501"}); // Other company only.
  await assert.rejects(submit({customers:[raw(3)]}),{code:"42501"}); // Inactive.
  await assert.rejects(submit({customers:[raw(),{...raw(),whatsapp_username:"@different"}]}),{code:"PT409"});
  await assert.rejects(submit({customers:[raw(),{...raw(1,777),phone:"01000000002",whatsapp_username:null}]}),{code:"23514"});
  assert.deepEqual(await totals(),{reports:0,customers:0,apps:0});
  await q("insert into public.employee_task_settings values ($1,$2,'customer_registration_enabled','false',$3,now())",[north,peer,today]);
  await assert.rejects(submit({actor:peer}),{code:"42501"});
  assert.deepEqual(await totals(),{reports:0,customers:0,apps:0});
  const [receipt]=await submit();
  assert.deepEqual(receipt,{report_id:receipt.report_id,company_id:north,report_date:today,campaign_id:cn,customer_count:1});
  await assert.rejects(submit(),{code:"PT409"});
  const [other]=await submit({company:south,campaign:cs,customers:[raw(2)]});
  assert.notEqual(other.report_id,receipt.report_id);
  assert.deepEqual(await totals(),{reports:2,customers:2,apps:2});
  assert.deepEqual(await q(`select c.company_id,c.source_report_id,c.whatsapp_username,c.notes,a.application_type_id
    from public.employee_customers c join public.employee_customer_apps a on a.company_id=c.company_id and a.customer_id=c.id
    order by c.company_id`),[
    {company_id:north,source_report_id:receipt.report_id,whatsapp_username:"@fixtureuser",notes:"synthetic",application_type_id:1},
    {company_id:south,source_report_id:other.report_id,whatsapp_username:"@fixtureuser",notes:"synthetic",application_type_id:2},
  ]);
  console.log("Linked report/local SQL: validated counts/permissions, exact per-company app approval, both tenant links, retry conflicts and rollback of report/customers/apps.");
}finally{await db.close();}
