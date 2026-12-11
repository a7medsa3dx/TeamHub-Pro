// In-memory SQL fallback. It exercises actual drafts with synthetic Auth claims.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";

const {PGlite} = await import(process.env.TEAMHUB_PGLITE_MODULE
  ? pathToFileURL(process.env.TEAMHUB_PGLITE_MODULE).href : "@electric-sql/pglite");
const draft = name => readFile(new URL("../supabase/drafts/"+name+".sql.draft",import.meta.url),"utf8");
const db = new PGlite();
const id = number => "00000000-0000-4000-8000-"+String(number).padStart(12,"0");
const [north,south,employee,outsider,manager,admin] = [1,2,3,4,5,6].map(id);
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('fixture.actor',true),'')::uuid $$;
    grant usage on schema auth to authenticated;
  `);
  await db.exec(await readFile(new URL("./fixtures/local-release-schema.sql",import.meta.url),"utf8"));
  await db.exec(await draft("20261205_workspace_membership_rls"));
  const guards=await draft("20261206_operational_tenant_rls_guards");
  for (const table of ["sales_transactions","employee_sale_requests"]) {
    const policy=guards.match(new RegExp("create policy tenant_guard_"+table+"\\b[\\s\\S]*?;"))?.[0];
    assert.ok(policy);
    await db.exec(policy);
  }
  const views=await draft("20261206_tenant_aware_views");
  const start=views.indexOf("create or replace view public.company_sales_history");
  const end=views.indexOf("-- No anonymous reporting",start);
  assert.ok(start>=0&&end>start);
  await db.exec(views.slice(start,end));
  await db.exec(await draft("20261211_company_sale_request_queue"));
  await db.exec(`
    insert into auth.users values ('${employee}'),('${outsider}'),('${manager}'),('${admin}');
    insert into public.profiles(id,username,full_name) values
      ('${employee}','employee','Employee'),('${outsider}','outsider','Outsider'),
      ('${manager}','manager','Manager'),('${admin}','admin','Admin');
    insert into public.companies(id) values ('${north}'),('${south}');
    insert into public.company_memberships(company_id,user_id,role) values
      ('${north}','${employee}','member'),('${south}','${outsider}','member'),
      ('${north}','${manager}','manager'),('${north}','${admin}','admin');
    insert into public.sales_transactions values
      (11,'${north}','${employee}','2026-12-01','plus',100),
      (22,'${south}','${outsider}','2026-12-02','plus',200);
    insert into public.employee_sale_requests values
      (111,'${north}','${employee}','2026-12-03','plus',101,'pending'),
      (222,'${south}','${outsider}','2026-12-04','plus',201,'pending');
  `);
  async function visible(actor,table,company) {
    await db.exec("set role authenticated");
    try {
      await db.query("select set_config('fixture.actor',$1,false)",[actor]);
      const query=await db.query("select * from public."+table+" where company_id=$1",[company]);
      return query.rows;
    } finally {
      await db.exec("reset role; reset fixture.actor");
    }
  }
  for (const [table, ids] of [["sales_transactions",[11,22]],["employee_sale_requests",[111,222]]]) {
    assert.deepEqual((await visible(employee,table,north)).map(row=>Number(row.id)),[ids[0]]);
    assert.deepEqual(await visible(employee,table,south),[]);
    assert.deepEqual((await visible(outsider,table,south)).map(row=>Number(row.id)),[ids[1]]);
    assert.deepEqual(await visible(manager,table,south),[]);
  }
  assert.equal((await visible(manager,"company_memberships",north)).length,2);
  assert.deepEqual(await visible(manager,"company_memberships",south),[]);
  for (const table of ["company_sales_history","company_sale_request_queue"]) {
    assert.equal((await visible(admin,table,north)).length,1);
    assert.deepEqual(await visible(admin,table,south),[]);
  }
  console.log("PASS employee and manager isolation | PGlite with synthetic Auth claims, no Storage");
} finally {
  await db.close();
}
