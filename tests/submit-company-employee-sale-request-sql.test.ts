// deno test --allow-read tests/submit-company-employee-sale-request-sql.test.ts
import assert from "node:assert/strict";
import {PGlite} from "npm:@electric-sql/pglite@0.6.3";

const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const [north,south,employee,other,app,southApp,key]=[1,2,3,4,5,6,7].map(id);
const signature="public.submit_company_employee_sale_request(uuid,uuid,uuid,date,text,numeric,text,text,text,text)";
Deno.test("sale submission is company scoped and exact retries create one pending row",async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create schema private;
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('fixture.actor',true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
      create function public.normalize_phone_input(p text) returns text language sql immutable
        set search_path to pg_catalog,public as $$
          select regexp_replace(translate(p,'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789'),
            '[[:space:]().-]','','g')
        $$;
      create table companies(id uuid primary key,status text);
      create table profiles(id uuid primary key,active boolean,account_status text);
      create table company_memberships(company_id uuid,user_id uuid,role text,status text);
      create table application_types(id uuid primary key,name text,active boolean);
      create table employee_sale_requests(id uuid primary key default gen_random_uuid(),
        company_id uuid,employee_id uuid,customer_phone text,whatsapp_username text,customer_name text,
        application text,amount numeric(14,2),note text,status text,sale_date date,sale_type text,
        reviewed_by uuid,reviewed_at timestamptz,manager_comment text default '');
      create table sales_transactions(id uuid,company_id uuid,employee_id uuid,sale_request_id uuid unique);
      create table customer_sale_executions(id uuid,company_id uuid,employee_id uuid,sale_request_id uuid unique,sales_transaction_id uuid);
      insert into companies values ('${north}','active'),('${south}','active');
      insert into profiles values ('${employee}',true,'active'),('${other}',true,'active');
      insert into company_memberships values ('${north}','${employee}','member','active'),
        ('${south}','${other}','member','active');
      insert into application_types values ('${app}','North App',true),('${southApp}','South App',true);
    `);
    for(const name of ["company_sale_pending_catalog","company_sale_application_identity","submit_company_employee_sale_request"]){
      await db.exec(await Deno.readTextFile(new URL("../supabase/drafts/20261211_"+name+".sql.draft",import.meta.url)));
    }
    await db.query("insert into private.company_sale_pending_application_allowlist values ($1,$2,'North App'),($3,$4,'South App')",
      [north,app,south,southApp]);
    for(const role of ["anon","authenticated","service_role"]){
      assert.deepEqual((await db.query("select has_function_privilege($1,$2,'execute') as allowed",[role,signature])).rows,
        [{allowed:false}]);
    }
    await db.exec("grant execute on function "+signature+" to authenticated"); // Fixture only.
    async function submit(company:string,application:string,actor=employee,amount="120.25",phone="٠١٢-٣٤٥٦٧٨٩"){
      await db.query("select set_config('fixture.actor',$1,false)",[actor]);
      await db.exec("set role authenticated");
      try{
        return (await db.query(`select public.submit_company_employee_sale_request
          ($1,$2,$3,'2026-12-11','plus',$4,$5,null,null,'Fixture') as receipt`,
          [company,key,application,amount,phone])).rows;
      }finally{await db.exec("reset role");}
    }
    await assert.rejects(submit(south,southApp),{code:"42501"});
    await assert.rejects(submit(north,southApp),{code:"42501"});
    await assert.rejects(submit(north,app,employee,"120.251"),{code:"22023"});
    const first=await submit(north,app);
    assert.deepEqual(await submit(north,app,employee,"120.250","0123456789"),first);
    await assert.rejects(submit(north,app,employee,"120.26"),{code:"PT409"});
    await submit(south,southApp,other);
    assert.deepEqual((await db.query(`select company_id,employee_id,application,customer_phone,status,
      reviewed_by,reviewed_at,manager_comment from employee_sale_requests order by company_id`)).rows,[
      {company_id:north,employee_id:employee,application:"North App",customer_phone:"0123456789",
        status:"pending",reviewed_by:null,reviewed_at:null,manager_comment:""},
      {company_id:south,employee_id:other,application:"South App",customer_phone:"0123456789",
        status:"pending",reviewed_by:null,reviewed_at:null,manager_comment:""},
    ]);
    const [{id:request,application_type_id:stored}]=(await db.query(
      "select id,application_type_id from employee_sale_requests where company_id=$1",[north],
    )).rows as Array<{id:string;application_type_id:string}>;
    assert.equal(stored,app);
    const approval=(company=north)=>db.query(
      "select private.lock_company_sale_approval_input($1,$2) as receipt",[company,request],
    );
    await assert.rejects(approval(south),{code:"42501"});
    assert.deepEqual((await approval()).rows,[{receipt:{status:"pending",application_type_id:app,application:"North App"}}]);
    await db.query("update application_types set active=false where id=$1",[app]);
    await assert.rejects(approval(),{code:"42501"});
    await db.query("update application_types set active=true where id=$1",[app]);
    await db.query("delete from private.company_sale_pending_application_allowlist where company_id=$1",[north]);
    await assert.rejects(approval(),{code:"42501"});
    for(const table of ["sales_transactions","customer_sale_executions"]){
      assert.deepEqual((await db.query("select count(*)::int as count from "+table)).rows,[{count:0}]);
    }
    const sale=id(20),execution=id(21);
    await db.query("insert into sales_transactions values ($1,$2,$3,$4)",[sale,north,employee,request]);
    await db.query("insert into customer_sale_executions values ($1,$2,$3,$4,$5)",[execution,north,employee,request,sale]);
    await db.query("update employee_sale_requests set status='recorded' where id=$1",[request]);
    const receipt=[{receipt:{status:"already_recorded",sales_transaction_id:sale,execution_id:execution}}];
    assert.deepEqual((await approval()).rows,receipt);
    assert.deepEqual((await approval()).rows,receipt);
    for(const table of ["sales_transactions","customer_sale_executions"]){
      assert.deepEqual((await db.query("select count(*)::int as count from "+table)).rows,[{count:1}]);
    }
    await db.query("update customer_sale_executions set sales_transaction_id=null where id=$1",[execution]);
    await assert.rejects(approval(),{code:"PT409"});
  }finally{await db.close();}
});
