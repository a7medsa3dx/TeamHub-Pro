/** Unapplied edit draft tested in an ephemeral synthetic PGlite database. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const {PGlite}=await import(process.env.TEAMHUB_PGLITE_MODULE?
  pathToFileURL(process.env.TEAMHUB_PGLITE_MODULE).href:"@electric-sql/pglite");
const db=new PGlite(),id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const [north,south,staff,owner,peer,northReport,southReport,campaign,otherCampaign]=Array.from({length:9},(_,i)=>id(i+1));
const draft=name=>readFile(new URL(`../supabase/drafts/${name}.sql.draft`,import.meta.url),"utf8");
const q=async(sql,args=[])=> (await db.query(sql,args)).rows;
const sig="public.update_employee_daily_report_same_day(uuid,uuid,uuid,date,uuid,bigint,integer,integer,integer,integer,text)";
try {
  const [{today,yesterday}]=await q(`select ((now() at time zone 'Africa/Cairo')::date)::text as today,
    ((now() at time zone 'Africa/Cairo')::date-1)::text as yesterday`);
  await db.exec(`
    create role anon;create role authenticated;create role service_role;create schema private;
    create table public.companies(id uuid primary key,status text);
    create table public.profiles(id uuid primary key,active boolean,account_status text);
    create table public.company_memberships(company_id uuid,user_id uuid,role text,status text,unique(company_id,user_id));
    create table public.employee_task_settings(company_id uuid,employee_id uuid,setting_key text,setting_value jsonb,effective_from date,updated_at timestamptz default now());
    create table public.daily_report_exemptions(company_id uuid,employee_id uuid,report_date date);
    create table public.daily_report_deferrals(company_id uuid,employee_id uuid,report_date date,deadline_at timestamptz,return_date date);
    create table public.daily_reports(id uuid primary key,company_id uuid,employee_id uuid,report_date date,campaign_id uuid,
      total_messages integer,interested integer,no_reply integer,not_interested integer,with_them integer,notes text,
      edit_count integer default 0,unique(company_id,employee_id,report_date));
    create table public.employee_customers(id uuid primary key,company_id uuid,employee_id uuid,report_date date,campaign_id uuid,source_report_id uuid,source_kind text);
    create function public.fixture_track_legacy_update() returns trigger language plpgsql as
      $$ begin new.edit_count=old.edit_count+1; return new; end $$;
    create trigger fixture_track_legacy_update before update on public.daily_reports
      for each row execute function public.fixture_track_legacy_update();
    insert into public.companies values ('${north}','active'),('${south}','active');
    insert into public.profiles values ('${staff}',true,'active'),('${owner}',true,'active'),('${peer}',true,'active');
    insert into public.company_memberships values ('${north}','${staff}','member','active'),('${south}','${staff}','member','active'),
      ('${north}','${owner}','owner','active'),('${north}','${peer}','member','active');
    insert into public.daily_reports(id,company_id,employee_id,report_date,campaign_id,total_messages,interested,no_reply,not_interested,with_them,notes)
      values ('${northReport}','${north}','${staff}','${today}','${campaign}',4,1,1,1,1,'North original'),
      ('${southReport}','${south}','${staff}','${today}','${otherCampaign}',3,1,1,1,0,'South original');
    insert into public.employee_customers values ('${id(31)}','${north}','${staff}','${today}','${campaign}','${northReport}','daily_report');
  `);
  const viewSql=await draft("20261206_tenant_aware_views");
  await db.exec(viewSql.slice(viewSql.indexOf("create or replace function public.get_company_employee_task_setting"),
    viewSql.indexOf("create or replace view public.monthly_employee_sales_performance")));
  const migration=await draft("20261211_company_employee_report_same_day_edit");
  await db.exec(migration);await db.exec(migration);
  for(const role of ["anon","authenticated","service_role"])
    assert.equal((await q("select has_function_privilege($1,$2,'execute') as allowed",[role,sig]))[0].allowed,false);
  await db.exec(`grant execute on function ${sig} to service_role`); // Fixture only.
  const call="select report_id,company_id,report_date::text,campaign_id,revision::text from public.update_employee_daily_report_same_day($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)";
  async function edit({actor=staff,company=north,report=northReport,at=today,from=campaign,revision=0,counts=[5,2,1,1],notes="  New words  ",role="service_role"}={}){
    await db.exec("set role "+role);
    try{return await q(call,[actor,company,report,at,from,revision,...counts,notes]);}
    finally{await db.exec("reset role");}
  }
  const summary=()=>q("select notes,with_them,edit_count,tenant_edit_revision::text from public.daily_reports where id=$1",[northReport]).then(rows=>rows[0]);
  for(const role of ["anon","authenticated"])await assert.rejects(edit({role}),{code:"42501"});
  for(const actor of [peer,owner])await assert.rejects(edit({actor}),{code:"42501"});
  await assert.rejects(edit({report:southReport,from:otherCampaign}),{code:"42501"});
  await assert.rejects(edit({at:yesterday}),{code:"22023"});
  await assert.rejects(edit({from:otherCampaign}),{code:"42501"});
  await assert.rejects(edit({counts:[4,2,1,1]}),{code:"22023"});
  await q("insert into public.daily_report_exemptions values ($1,$2,$3)",[north,staff,today]);
  await assert.rejects(edit(),{code:"PT409"});
  await q("delete from public.daily_report_exemptions");
  await q("insert into public.daily_report_deferrals values ($1,$2,$3,now()-interval '1 minute',$3)",[north,staff,today]);
  await assert.rejects(edit(),{code:"PT409"});
  await q("update public.daily_report_deferrals set deadline_at=null");
  await assert.rejects(edit(),{code:"PT409"});
  await q("delete from public.daily_report_deferrals");
  await q("update public.employee_customers set campaign_id=$1",[otherCampaign]);
  await assert.rejects(edit(),{code:"PT409"});
  await q("update public.employee_customers set campaign_id=$1",[campaign]);
  assert.deepEqual(await summary(),{notes:"North original",with_them:1,edit_count:0,tenant_edit_revision:"0"});
  const [receipt]=await edit();
  assert.deepEqual(receipt,{report_id:northReport,company_id:north,report_date:today,campaign_id:campaign,revision:"1"});
  await assert.rejects(edit({notes:"stale change"}),{code:"PT409"});
  assert.deepEqual(await edit({revision:1}),[receipt]);
  assert.deepEqual(await summary(),{notes:"New words",with_them:1,edit_count:1,tenant_edit_revision:"1"});
  assert.deepEqual(await q("select notes,with_them from public.daily_reports where id=$1",[southReport]),[{notes:"South original",with_them:0}]);
  assert.deepEqual(await q("select campaign_id,source_report_id from public.employee_customers"),[{campaign_id:campaign,source_report_id:northReport}]);
  await q("update public.daily_reports set notes='external accepted update' where id=$1",[northReport]);
  await assert.rejects(edit({revision:1}),{code:"PT409"});
  assert.equal((await summary()).tenant_edit_revision,"2");
  console.log("Same-day report edit: exact author/company/date/campaign, deadline checks, revision conflict, no-op and links preserved.");
} finally {await db.close();}
