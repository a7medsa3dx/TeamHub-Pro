/** Exact SQL and synthetic memberships/settings; no real employees or Supabase project. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {buildCompanyEmployeeLeaveRequestsHandler} from "../supabase/functions/company-employee-leave-requests/handler.mjs";
const {PGlite}=await import(process.env.TEAMHUB_PGLITE_MODULE?
  pathToFileURL(process.env.TEAMHUB_PGLITE_MODULE).href:"@electric-sql/pglite");
const db=new PGlite(),id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const [north,south,employee,peer,owner,request,otherRequest,unknown]=Array.from({length:8},(_,i)=>id(i+1));
const draft=name=>readFile(new URL("../supabase/drafts/"+name+".sql.draft",import.meta.url),"utf8");
try{
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema private;grant usage on schema private to authenticated,service_role;
    create table public.companies(id uuid primary key,status text);
    create table public.profiles(id uuid primary key,active boolean,account_status text);
    create table public.company_memberships(company_id uuid,user_id uuid,role text,status text,unique(company_id,user_id));
    create table public.employee_days_off(company_id uuid,employee_id uuid,leave_date date);
    create table public.employee_task_settings(company_id uuid,employee_id uuid,setting_key text,setting_value jsonb,
      effective_from date,updated_at timestamptz default now());
    insert into public.companies values ('${north}','active'),('${south}','active');
    insert into public.profiles values ('${employee}',true,'active'),('${peer}',true,'active'),('${owner}',true,'active');
    insert into public.company_memberships values ('${north}','${employee}','member','active'),('${south}','${employee}','member','active'),
      ('${north}','${peer}','member','active'),('${north}','${owner}','owner','active');
  `);
  const viewSql=await draft("20261206_tenant_aware_views");
  await db.exec(viewSql.slice(viewSql.indexOf("create or replace function public.get_company_employee_task_setting"),
    viewSql.indexOf("create or replace view public.monthly_employee_sales_performance")));
  const migration=await draft("20261211_company_employee_leave_requests");
  await db.exec(migration);await db.exec(migration);
  const query=(sql,args=[])=>db.query(sql,args).then(r=>r.rows);
  async function as(role,sql,args=[]){
    await db.exec("set role "+role);
    try{return await query(sql,args);}
    finally{await db.exec("reset role");}
  }
  const day=async offset=>(await query("select (((statement_timestamp() at time zone 'Africa/Cairo')::date)+$1::int)::text as d",[offset]))[0].d;
  const [today,tomorrow,earlier,far]=await Promise.all([day(0),day(1),day(-1),day(366)]);
  const set=(company,actor,enabled,effective=today)=>query(
    "insert into public.employee_task_settings(company_id,employee_id,setting_key,setting_value,effective_from) values ($1,$2,'leave_requests_enabled',$3::jsonb,$4)",
    [company,actor,JSON.stringify(enabled),effective]);
  const submitSql="select request_id,leave_date::text,leave_type,status from public.submit_company_employee_leave_request($1,$2,$3,$4,$5,$6)";
  const submit=({actor=employee,company=north,key=request,date=today,type="annual_leave",note="  private note  "}={})=>
    as("service_role",submitSql,[actor,company,key,date,type,note]);
  const listSql="select request_id,leave_date::text,leave_type,status from public.list_company_employee_leave_requests($1,$2,$3)";
  const list=(actor=employee,company=north,page=0)=>as("service_role",listSql,[actor,company,page]);

  await assert.rejects(as("authenticated",submitSql,[employee,north,request,today,"annual_leave",null]),{code:"42501"});
  await assert.rejects(as("authenticated",listSql,[employee,north,0]),{code:"42501"});
  await assert.rejects(as("service_role","select * from private.company_employee_leave_requests"),{code:"42501"});
  await assert.rejects(submit(),{code:"42501"}); // Absent setting defaults to disabled.
  await set(north,employee,true);
  await set(north,peer,"true"); // A string is not a boolean permission.
  await set(south,employee,true,tomorrow);
  await assert.rejects(submit({actor:peer}),{code:"42501"});
  await assert.rejects(submit({company:south}),{code:"42501"});
  await assert.rejects(submit({actor:owner}),{code:"42501"});
  await assert.rejects(submit({company:unknown}),{code:"42501"});
  for(const change of [{date:earlier},{date:far},{date:"infinity"},{type:"public_holiday"},{note:"x".repeat(501)}]){
    await assert.rejects(submit(change),{code:"22023"});
  }
  await query("insert into public.employee_days_off values ($1,$2,$3)",[south,employee,today]); // Another company is not a blocker.
  await query("insert into public.employee_days_off values ($1,$2,$3)",[north,employee,tomorrow]);
  await assert.rejects(submit({key:otherRequest,date:tomorrow}),{code:"PT409"});

  const initial=await submit(),receipt=initial[0].request_id;
  assert.notEqual(receipt,request);
  assert.deepEqual(initial,[{request_id:receipt,leave_date:today,leave_type:"annual_leave",status:"pending"}]);
  assert.deepEqual(await submit({note:"private note"}),initial);
  await assert.rejects(submit({note:"different"}),{code:"PT409"});
  await assert.rejects(submit({key:otherRequest,type:"weekly_day_off"}),{code:"PT409"});
  assert.deepEqual(await list(),initial);
  assert.deepEqual(await list(peer),[]);
  assert.deepEqual(await list(employee,south),[]);
  await assert.rejects(list(owner),{code:"42501"});
  await assert.rejects(list(employee,north,50),{code:"22023"});
  assert.equal((await query("select count(*)::int as count from public.employee_days_off"))[0].count,2);

  await query("update public.employee_task_settings set setting_value='false'::jsonb where company_id=$1 and employee_id=$2",[north,employee]);
  assert.deepEqual(await submit(),initial);
  assert.deepEqual(await list(),initial);
  await assert.rejects(submit({key:otherRequest,date:await day(2)}),{code:"42501"});
  await query("update public.company_memberships set status='suspended' where company_id=$1 and user_id=$2",[north,employee]);
  await assert.rejects(submit(),{code:"42501"});await assert.rejects(list(),{code:"42501"});
  await query("update public.company_memberships set status='active' where company_id=$1 and user_id=$2",[north,employee]);
  await query("update public.profiles set account_status='suspended' where id=$1",[employee]);
  await assert.rejects(submit(),{code:"42501"});await assert.rejects(list(),{code:"42501"});
  await query("update public.profiles set account_status='active' where id=$1",[employee]);
  await query("update public.companies set status='disabled' where id=$1",[north]);
  await assert.rejects(list(),{code:"42501"});
  await query("update public.companies set status='active' where id=$1",[north]);
  await query("update public.employee_task_settings set setting_value='true'::jsonb where company_id=$1 and employee_id=$2",[north,employee]);
  for(let i=2;i<=20;i++)await submit({key:id(100+i),date:await day(i),type:"weekly_day_off"});
  assert.equal((await list()).length,20);
  await assert.rejects(submit({key:id(150),date:await day(21)}),{code:"PT429"});
  assert.deepEqual(await list(employee,north,1),[]);
  assert.deepEqual(await submit(),initial);
  // Exercise the actual Edge request adapter against the real draft in
  // memory. This substitutes only Auth and PostgREST transport.
  const handler=buildCompanyEmployeeLeaveRequestsHandler({enabled:()=>true,
    getUserClient:()=>({auth:{async getUser(){return {data:{user:{id:employee}}};}}}),
    getServiceClient:()=>({async rpc(name,args){
      const writing=name==="submit_company_employee_leave_request";
      try{
        const rows=writing?await as("service_role",submitSql,[args.p_actor,args.p_company,args.p_request,args.p_day,args.p_type,args.p_note]):
          await as("service_role","select request_id,leave_date::text,leave_type,status,created_at from public.list_company_employee_leave_requests($1,$2,$3)",
            [args.p_actor,args.p_company,args.p_page]);
        return {data:JSON.parse(JSON.stringify(rows))};
      }catch(error){return {error:{code:error.code}};}
    }}),
  });
  const call=body=>handler(new Request("https://fixture.invalid",{
    method:"POST",headers:{authorization:"Bearer synthetic-leave-fixture"},body:JSON.stringify(body),
  }));
  assert.deepEqual(await (await call({action:"submit",company_id:north,request_id:request,
    leave_date:today,leave_type:"annual_leave",note:"private note"})).json(),
    {success:true,company_id:north,request:initial[0]});
  assert.equal((await call({action:"submit",company_id:north,request_id:request,
    leave_date:today,leave_type:"annual_leave",note:"different"})).status,409);
  const northHistory=await (await call({action:"list",company_id:north,page:0})).json();
  assert.equal(northHistory.requests.length,20);
  assert.ok(northHistory.requests.every(r=>!("note" in r)&&!("employee_id" in r)));
  assert.deepEqual((await (await call({action:"list",company_id:south,page:0})).json()).requests,[]);
  console.log("Employee leave request queue: authentic scope, effective setting, pending-only dates, exact retry, duplicate/pending caps and minimal histories.");
}finally{await db.close();}
