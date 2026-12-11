import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {loadCompanyCustomDepartments} from "../platform/company-custom-departments-client.mjs";

const id=i=>"01111111-1111-4111-8111-"+String(i).padStart(12,"0");
const company=id(1),user=id(2);
const row={company_id:company,id:id(3),title:"Returns",description:null,active:false,field_count:"2"};
function fixture(){
  const state={userId:user,company:{active:{id:company}},gate:{companyId:company,role:"admin",allowed:true,decision:"open_dashboard"}};
  const log=[],result={data:[row]};
  const args={contextProvider:{enabled:true,getSnapshot:()=>state},supabase:{from(table){
    log.push(table);const q={};
    for(const f of ["select","eq","order"]) q[f]=(...a)=>(log.push([f,...a]),q);
    q.range=async (...a)=>(log.push(["range",...a]),result);return q;
  }}};
  return {args,log,result,state};
}
test("company department settings are selected from a scoped read-only view in bounded pages",async()=>{
  const {args,log,result}=fixture();
  result.data=Array.from({length:31},(_,i)=>({...row,id:id(i+3)}));
  const out=await loadCompanyCustomDepartments({...args,page:1});
  assert.equal(out.rows.length,30);
  assert.equal(out.hasNext,true);
  assert.deepEqual(log,["company_custom_departments",["select","company_id,id,title,description,active,field_count"],
    ["eq","company_id",company],["order","sort_order",{ascending:true}],["order","id",{ascending:true}],["range",30,60]]);
});
test("department client rejects invalid responses, does not read for employees, drops old company results",async()=>{
  const {args,state,log,result}=fixture();
  state.gate.role="member";await assert.rejects(loadCompanyCustomDepartments(args),/owner or admin/);
  assert.deepEqual(log,[]);
  state.gate.role="owner";
  for(const data of [[row,row],[{...row,company_id:id(4)}],[{...row,field_count:"-1"}],[{...row,active:"true"}]]){
    result.data=data;await assert.rejects(loadCompanyCustomDepartments(args),/Invalid company department response/);
  }
  result.data=[row];const pending=loadCompanyCustomDepartments(args);state.company.active={id:id(5)};
  assert.equal(await pending,null);
});
test("legacy department editor, records, and cached entries are not used in company mode",()=>{
  const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
  const companyUi=html.slice(html.indexOf("async function stCompanyCustom"),html.indexOf("function stCustom("));
  assert.match(companyUi,/esc\(row.title\)/);
  assert.match(companyUi,/!result\?\.isCurrent\(\)/);
  assert.match(companyUi,/A\.customSections = \[\]/);
  assert.doesNotMatch(companyUi,/stCustom\(|db\.from|custom_records/);
  assert.match(html,/Owner\.renderCustom = async function \(id, editRec\) \{\s*if \(companyCustomMode\(\)\) return;/);
  assert.match(html,/if \(!companyCustomMode\(\)\) A\.customSections\.filter/);
});
