import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {loadCompanyCustomerCatalog} from "../platform/company-customer-catalog-client.mjs";
const companyId="11111111-1111-4111-8111-111111111111",userId="22222222-2222-4222-8222-222222222222";
const sample={company_id:companyId,application_type_id:1,app_name:"Offer",customers_count:"1",application_rows_count:2,registered_amount:"101.25"};
function fixture(){
  const state={userId,company:{active:{id:companyId}},gate:{companyId,role:"admin",allowed:true,decision:"open_dashboard"}};
  const settings={data:[sample]},log=[];
  const options={contextProvider:{enabled:true,getSnapshot:()=>state},supabase:{from(table){
    log.push(table);
    const q={};
    for(const f of ["select","eq","order"])q[f]=(...args)=>(log.push([f,...args]),q);
    q.range=async(...args)=>(log.push(["range",...args]),settings);
    return q;
  }}};
  return {state,settings,options,log};
}
test("overview selects aggregate columns only with scoped and bounded deterministic paging",async()=>{
  const {settings,options,log}=fixture();
  settings.data=Array.from({length:41},(_,i)=>({...sample,application_type_id:i+1}));
  const r=await loadCompanyCustomerCatalog({...options,page:2});
  assert.deepEqual(log,["company_customer_catalog_metrics",["select","company_id,application_type_id,app_name,customers_count,application_rows_count,registered_amount"],
    ["eq","company_id",companyId],["order","app_name"],["order","application_type_id"],["range",80,120]]);
  assert.equal(r.hasNext,true);
  assert.equal(r.items.length,40);
});
test("no request with invalid page or unauthorized role, and pending results stop on context changes",async()=>{
  const {state,options,log}=fixture();
  await assert.rejects(loadCompanyCustomerCatalog({...options,page:500}),/Invalid customer overview page/);
  state.gate.role="member";
  await assert.rejects(loadCompanyCustomerCatalog(options),/owner or admin/);
  assert.deepEqual(log,[]);
  state.gate.role="owner";
  const pending=loadCompanyCustomerCatalog(options);
  state.company.active={id:"changed"};
  assert.equal(await pending,null);
});
test("invalid tenant, duplicate catalog rows and bad counts are not presented",async()=>{
  const {settings,options}=fixture();
  for(const patch of [{company_id:userId},{customers_count:3},{registered_amount:"  "},{application_type_id:null}]){
    settings.data=[{...sample,...patch}];
    await assert.rejects(loadCompanyCustomerCatalog(options),/Invalid company customer overview response/);
  }
  settings.data=[sample,sample];
  await assert.rejects(loadCompanyCustomerCatalog(options),/Invalid company customer overview response/);
});
test("manager customer entry and child legacy tabs cannot use global tables in company mode",()=>{
  const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
  const ui=html.slice(html.indexOf("let companyCustomerView"),html.indexOf("Owner.renderCustomers = async"));
  assert.match(ui,/section\.replaceChildren\(\)/);
  assert.match(ui,/Owner\.master=\[\]; Owner\.inbox=\[\]; Owner\.follow=\[\];/);
  assert.doesNotMatch(ui,/\.from\(|\.insert\(|masterModal|cuBody"/);
  assert.match(html,/if \(companyCustomerMode\(\)\) return renderCompanyCustomerOverview\(sec,version\);[^]*?await Promise\.all\(\[loadTypes\(\), loadEmployees\(\)\]\)/);
  for(const fn of ["inboxTab","masterTab","followTab"])assert.ok(html.includes(`async function ${fn}() {\n  const legacyBody=legacyCustomerBody();\n  if (!legacyBody) return;`));
  assert.match(html,/table:'customer_sale_executions'\},\(\)=>\{if\(owner\(\)&&Owner\.cTab==='master'&&window\.teamHubCompanyContextBootstrapEnabled!==true&&window\.teamHubCompanyContextProvider\?\.enabled!==true\)masterTab\(\)/);
});
test("view scope joins canonical catalog records to a same-company parent, without identifiers from that parent",()=>{
  const sql=readFileSync(new URL("../supabase/drafts/20261211_company_customer_catalog_metrics.sql.draft",import.meta.url),"utf8");
  assert.match(sql,/security_invoker = true/);
  assert.match(sql,/c\.company_id = a\.company_id and c\.id = a\.master_customer_id/);
  assert.match(sql,/private\.has_company_role\(a\.company_id,array\['owner','admin'\]::text\[\]\)/);
  assert.doesNotMatch(sql,/phone|username|notes|employee_customers|customer_sale_executions/);
});
