// deno test --allow-read tests/reject-company-employee-sale-request-sql.test.ts
import assert from "node:assert/strict";
import {PGlite} from "npm:@electric-sql/pglite@0.6.3";

const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const [north,south,owner,employee,request,foreign,recorded]=[1,2,3,4,5,6,7].map(id);
const signature="public.reject_company_employee_sale_request(uuid,uuid,text)";
Deno.test("sale rejection is workspace scoped, repeatable and leaves sales untouched",async()=>{
  const db=new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('fixture.actor',true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable
        as $$ select jsonb_build_object('is_anonymous',current_setting('fixture.anonymous',true)='1') $$;
      create table companies(id uuid primary key,status text);
      create table profiles(id uuid primary key,active boolean,account_status text);
      create table company_memberships(company_id uuid,user_id uuid,role text,status text);
      create table employee_sale_requests(id uuid primary key,company_id uuid,status text,
        manager_comment text,reviewed_by uuid,reviewed_at timestamptz,updated_at timestamptz);
      create table sales_transactions(id uuid);
      create table customer_sale_executions(id uuid);
      insert into companies values ('${north}','active'),('${south}','active');
      insert into profiles values ('${owner}',true,'active'),('${employee}',true,'active');
      insert into company_memberships values ('${north}','${owner}','owner','active'),
        ('${south}','${owner}','member','active'),('${north}','${employee}','member','active');
      insert into employee_sale_requests(id,company_id,status) values
        ('${request}','${north}','pending'),('${foreign}','${south}','pending'),('${recorded}','${north}','recorded');
    `);
    await db.exec(await Deno.readTextFile(new URL(
      "../supabase/drafts/20261211_reject_company_employee_sale_request.sql.draft",import.meta.url,
    )));
    for(const role of ["anon","authenticated","service_role"]){
      assert.deepEqual((await db.query("select has_function_privilege($1,$2,'execute') as allowed",[role,signature])).rows,
        [{allowed:false}]);
    }
    await db.exec("grant execute on function "+signature+" to authenticated"); // Fixture-only.
    async function decide(company:string,target:string,comment:string,actor=owner,anonymous=false){
      await db.query("select set_config('fixture.actor',$1,false),set_config('fixture.anonymous',$2,false)",
        [actor,anonymous?"1":"0"]);
      await db.exec("set role authenticated");
      try {
        return (await db.query("select public.reject_company_employee_sale_request($1,$2,$3) as receipt",
          [company,target,comment])).rows;
      } finally { await db.exec("reset role"); }
    }
    await assert.rejects(decide(south,foreign,"foreign"),{code:"42501"});
    await assert.rejects(decide(north,foreign,"foreign"),{code:"42501"});
    await assert.rejects(decide(north,request,"member",employee),{code:"42501"});
    await assert.rejects(decide(north,request,"anonymous",owner,true),{code:"42501"});
    await assert.rejects(decide(north,request,"x".repeat(2001)),{code:"22023"});
    await assert.rejects(decide(north,recorded,"too late"),{code:"PT409"});
    const result=[{receipt:{request_id:request,status:"rejected"}}];
    assert.deepEqual(await decide(north,request,"  Fixture reason  "),result);
    const details=()=>db.query("select status,manager_comment,reviewed_by,reviewed_at,updated_at from employee_sale_requests where id=$1",[request]);
    const before=(await details()).rows;
    assert.deepEqual(await decide(north,request,"Fixture reason"),result);
    assert.deepEqual((await details()).rows,before);
    await assert.rejects(decide(north,request,"different reason"),{code:"PT409"});
    assert.deepEqual((await db.query("select status from employee_sale_requests where id=$1",[foreign])).rows,[{status:"pending"}]);
    for(const table of ["sales_transactions","customer_sale_executions"]){
      assert.deepEqual((await db.query("select count(*)::int as count from "+table)).rows,[{count:0}]);
    }
  } finally { await db.close(); }
});
