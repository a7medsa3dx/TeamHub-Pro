import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {loadCompanyManagerReports} from "../platform/company-manager-reports-client.mjs";

const companyId="11111111-1111-4111-8111-111111111111", userId="22222222-2222-4222-8222-222222222222";
const day="2026-12-10", today="2026-12-11";
function setup() {
  const snapshot={userId,company:{active:{id:companyId}},gate:{companyId,role:"owner",allowed:true,decision:"open_dashboard"}};
  const calls=[], rows={employee_task_settings:[
    {employee_id:"hidden",setting_value:false},{employee_id:"hidden",setting_value:true},
    {employee_id:"shown",setting_value:null}
  ],daily_reports:[{id:"1",employee_id:"shown",report_date:day,campaign_title_snapshot:"Campaign A"}]};
  const options={date:day,policyDate:today,contextProvider:{enabled:true,getSnapshot:()=>snapshot},
    loadEmployeeChoices:async ({activeOnly})=>{
      assert.equal(activeOnly,false);
      return [{id:"shown",full_name:"Former member"},{id:"hidden",full_name:"Hidden"}];
    },
    supabase:{from(table){
      const c={table,args:[]};calls.push(c);
      const q={};
      for(const name of ["select","eq","lte","in","order"]) q[name]=(...args)=>(c.args.push([name,...args]),q);
      q.range=async(start,end)=>({data:rows[table].slice(start,end+1)});
      return q;
    }}};
  return {snapshot,calls,rows,options};
}
test("filters company reporting visibility before reading only date-scoped rows, including inactive company employees",async()=>{
  const {calls,options}=setup();
  const r=await loadCompanyManagerReports(options);
  assert.equal(r.rows.length,1);
  assert.equal(r.rows[0].employeeName,"Former member");
  assert.equal(r.rows[0].campaign_title_snapshot,"Campaign A");
  assert.deepEqual(calls.map(x=>x.table),["employee_task_settings","daily_reports"]);
  for(const x of calls) assert.deepEqual(x.args.find(a=>a[0]==="eq"&&a[1]==="company_id"),["eq","company_id",companyId]);
  assert.ok(calls[0].args.some(a=>a[0]==="lte"&&a[2]===today));
  assert.deepEqual(calls[1].args.find(a=>a[0]==="in"),["in","employee_id",["shown"]]);
  assert.deepEqual(calls[1].args.find(a=>a[0]==="eq"&&a[1]==="report_date"),["eq","report_date",day]);
  assert.doesNotMatch(calls[1].args[0][1],/\*|notes|phone/);
});
test("future dates and non-admin roles fail before reading; a changed active company stops report retrieval",async()=>{
  const {snapshot,calls,options}=setup();
  await assert.rejects(loadCompanyManagerReports({...options,date:"2026-12-12"}),/Invalid report date/);
  snapshot.gate.role="member";
  await assert.rejects(loadCompanyManagerReports(options),/owner or admin/);
  assert.equal(calls.length,0);
  snapshot.gate.role="owner";
  const pending=loadCompanyManagerReports(options);
  snapshot.company.active={id:"other"};
  assert.equal(await pending,null);
  assert.deepEqual(calls.map(x=>x.table),["employee_task_settings"]);
});
test("selected company report navigation renders read-only summaries and drops earlier date results",async()=>{
  const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
  const block=html.slice(html.indexOf("let ownerReportsLoadId = 0;"),html.indexOf("async function loadReports()"));
  const input={isConnected:true,value:today}, results={textContent:"",innerHTML:""};
  const sec={innerHTML:"",replaceChildren(){this.innerHTML="";input.isConnected=false;}};
  const el={reportsSection:sec,rpCompanyDate:input,rpCompanyResults:results};
  const pending=[];
  const snapshot={company:{active:{id:companyId}}};
  const ctx={window:{addEventListener(){},teamHubCompanyContextProvider:{enabled:true,getSnapshot:()=>snapshot}},
    Owner:{},$:id=>el[id],db:{from(){throw Error("Legacy read");}},cairoToday:()=>today,
    getAppLocale:()=>"en",esc:String,num:String,pageHead:(title)=>title,console:{warn(){}},
    loadEmployeeChoices(){},loadCompanyAdminEmployeeChoices(){},mockLoad:args=>new Promise(resolve=>pending.push({args,resolve}))};
  vm.runInNewContext(block.replace('import("./platform/company-manager-reports-client.mjs")',
    'Promise.resolve({loadCompanyManagerReports:mockLoad})'),ctx);
  const older=ctx.Owner.renderReports("legacy-report-link");
  await new Promise(setImmediate);
  input.value=day;
  const newer=input.onchange();
  await new Promise(setImmediate);
  assert.equal(pending[0].args.date,today);
  assert.equal(pending[1].args.date,day);
  const rows=name=>({rows:[{employeeName:name}],isCurrent:()=>true});
  pending[1].resolve(rows("New date"));await newer;
  pending[0].resolve(rows("Old date"));await older;
  assert.match(results.innerHTML,/New date/);
  assert.doesNotMatch(results.innerHTML,/Old date|data-open-report/);
  assert.doesNotMatch(sec.innerHTML,/rpExport/);
});
