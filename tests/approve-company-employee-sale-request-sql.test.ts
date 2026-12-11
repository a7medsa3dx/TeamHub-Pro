// deno test --allow-read tests/approve-company-employee-sale-request-sql.test.ts
import assert from "node:assert/strict";
import {PGlite} from "npm:@electric-sql/pglite@0.6.3";

const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const [north,south,northAdmin,southAdmin,northEmployee,southEmployee,app,northReq,southReq,conflictReq]=
  Array.from({length:10},(_,i)=>id(i+1));
const signature="public.approve_company_employee_sale_request(uuid,uuid)";
Deno.test("approval isolates customer identities and writes one sale and execution per request",async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create schema private;
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('fixture.actor',true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
      create function public.normalize_phone_input(p text) returns text language sql immutable
        as $$ select regexp_replace(translate(p,'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789'),'[[:space:]().-]','','g') $$;
      create function public.normalize_whatsapp_username(p text) returns text language sql immutable
        as $$ select nullif(lower(regexp_replace(btrim(translate(coalesce(p,''),
          chr(8203)||chr(8206)||chr(8207)||chr(8234)||chr(8235)||chr(8236)||chr(8237)||chr(8238)||
          chr(8294)||chr(8295)||chr(8296)||chr(8297)||chr(65279),'')),'^@+','')),'') $$;
      create table companies(id uuid primary key,status text);
      create table profiles(id uuid primary key,active boolean,account_status text);
      create table company_memberships(company_id uuid,user_id uuid,role text,status text);
      create table application_types(id uuid primary key,name text,active boolean);
      create table employee_sale_requests(id uuid primary key,company_id uuid,employee_id uuid,
        customer_phone text,whatsapp_username text,customer_name text,status text,
        sale_date date,sale_type text,amount numeric(14,2),
        reviewed_by uuid,reviewed_at timestamptz,updated_at timestamptz);
      create table master_customers(id uuid primary key default gen_random_uuid(),company_id uuid not null,
        phone text,whatsapp_username text,name text,source_employee_id uuid,
        whatsapp_username_normalized text generated always as (normalize_whatsapp_username(whatsapp_username)) stored);
      create unique index master_customers_company_whatsapp_uidx on master_customers(company_id,whatsapp_username_normalized)
        where whatsapp_username_normalized is not null;
      create unique index master_customers_phone_uidx on master_customers(phone);
      create table sales_transactions(id uuid primary key default gen_random_uuid(),company_id uuid,employee_id uuid,
        sale_date date,customer_name text,customer_phone text,sale_type text,amount numeric,created_by uuid,sale_request_id uuid unique);
      create table customer_sale_executions(id uuid primary key default gen_random_uuid(),company_id uuid,
        sale_request_id uuid unique,sales_transaction_id uuid unique references sales_transactions(id) on delete set null,
        master_customer_id uuid,employee_id uuid,customer_phone text,whatsapp_username text,customer_name text,
        application text,sale_type text,amount numeric,sale_date date);
      insert into companies values ('${north}','active'),('${south}','active');
      insert into profiles values ('${northAdmin}',true,'active'),('${southAdmin}',true,'active'),
        ('${northEmployee}',true,'active'),('${southEmployee}',true,'active');
      insert into company_memberships values ('${north}','${northAdmin}','owner','active'),
        ('${south}','${southAdmin}','admin','active'),('${north}','${northEmployee}','member','active'),
        ('${south}','${southEmployee}','member','active');
      insert into application_types values ('${app}','Fixture App',true);
    `);
    for(const name of ["company_sale_pending_catalog","company_sale_application_identity","approve_company_employee_sale_request"]){
      await db.exec(await Deno.readTextFile(new URL("../supabase/drafts/20261211_"+name+".sql.draft",import.meta.url)));
    }
    for(const role of ["anon","authenticated","service_role"]){
      assert.deepEqual((await db.query("select has_function_privilege($1,$2,'execute') as allowed",[role,signature])).rows,
        [{allowed:false}]);
    }
    await db.exec("grant execute on function "+signature+" to authenticated");
    for(const [company,employee,request,phone,user] of [
      [north,northEmployee,northReq,"+201234567890"," @Shared\u200b "],
      [south,southEmployee,southReq,"+201234567890","shared"],
      [north,northEmployee,conflictReq,"01234567890","different"],
    ]){
      await db.query("insert into private.company_sale_pending_application_allowlist values ($1,$2,'Fixture App') on conflict do nothing",[company,app]);
      await db.query(`insert into employee_sale_requests(id,company_id,employee_id,customer_phone,whatsapp_username,
        status,sale_date,sale_type,amount,application_type_id) values
        ($1,$2,$3,$4,$5,'pending','2026-12-11','plus',100,$6)`,[request,company,employee,phone,user,app]);
    }
    async function approve(actor:string,company:string,request:string){
      await db.query("select set_config('fixture.actor',$1,false)",[actor]);
      await db.exec("set role authenticated");
      try{return (await db.query<{receipt:Record<string,string>}>("select public.approve_company_employee_sale_request($1,$2) as receipt",
        [company,request])).rows[0].receipt;}
      finally{await db.exec("reset role");}
    }
    await assert.rejects(approve(northAdmin,north,northReq),{code:"55000"});
    await db.exec("drop index master_customers_phone_uidx"); // Synthetic catalog only.
    await assert.rejects(approve(northAdmin,south,southReq),{code:"42501"});
    await assert.rejects(approve(northAdmin,north,southReq),{code:"42501"});
    const receipt=await approve(northAdmin,north,northReq);
    assert.equal(receipt.status,"recorded");
    assert.deepEqual(await approve(northAdmin,north,northReq),{...receipt,status:"already_recorded"});
    assert.equal((await approve(southAdmin,south,southReq)).status,"recorded");
    await db.query("insert into master_customers(company_id,whatsapp_username) values ($1,'different')",[north]);
    await assert.rejects(approve(northAdmin,north,conflictReq),{code:"PT409"});
    await db.query("update employee_sale_requests set whatsapp_username=null, amount=101 where id=$1",[conflictReq]);
    await db.exec("alter table customer_sale_executions add check (amount<>101)");
    await assert.rejects(approve(northAdmin,north,conflictReq),{code:"23514"});
    assert.deepEqual((await db.query("select status from employee_sale_requests where id=$1",[conflictReq])).rows,
      [{status:"pending"}]);
    for(const table of ["sales_transactions","customer_sale_executions"]){
      assert.deepEqual((await db.query("select company_id,count(*)::int as n from "+table+" group by company_id order by company_id")).rows,
        [{company_id:north,n:1},{company_id:south,n:1}]);
    }
    assert.deepEqual((await db.query(`select c.company_id,c.whatsapp_username_normalized
      from master_customers c join customer_sale_executions e on c.id=e.master_customer_id and c.company_id=e.company_id
      order by c.company_id`)).rows,[
      {company_id:north,whatsapp_username_normalized:"shared"},{company_id:south,whatsapp_username_normalized:"shared"},
    ]);
    await db.query("delete from sales_transactions where id=$1",[receipt.sales_transaction_id]);
    await assert.rejects(approve(northAdmin,north,northReq),{code:"PT409"});
  }finally{await db.close();}
});
