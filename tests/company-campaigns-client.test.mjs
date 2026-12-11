import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {loadCompanyCampaigns} from "../platform/company-campaigns-client.mjs";
const company="11111111-1111-4111-8111-111111111111",user="22222222-2222-4222-8222-222222222222";
const sample={company_id:company,campaign_id:"fixture",title:"Fixture",status:"open",starts_on:"2026-12-01",ends_on:null,archived_at:null};
function fixture(){
  const state={userId:user,company:{active:{id:company}},gate:{companyId:company,role:"admin",allowed:true,decision:"open_dashboard"}};
  const log=[], settings={data:[sample],error:null};
  const supabase={from(table){
    log.push(table);
    const q={};
    for(const f of ["select","eq","is","not","order"]) q[f]=(...args)=>(log.push([f,...args]),q);
    q.range=async(...args)=>(log.push(["range",...args]),settings);
    return q;
  }};
  return {state,settings,log,options:{supabase,contextProvider:{enabled:true,getSnapshot:()=>state}}};
}

test("campaigns reads only the company and typed status, no KPIs, with stable bounded pages",async()=>{
  const {options,settings,log}=fixture();
  settings.data=Array.from({length:41},(_,i)=>({...sample,campaign_id:String(i)}));
  const r=await loadCompanyCampaigns({...options,page:1});
  assert.equal(r.hasNext,true);assert.equal(r.campaigns.length,40);
  assert.deepEqual(log,["campaign_summary",["select","company_id,campaign_id,title,status,starts_on,ends_on,archived_at"],
    ["eq","company_id",company],["is","archived_at",null],["eq","status","open"],
    ["order","starts_on",{ascending:false}],["order","campaign_id",{ascending:false}],["range",40,80]]);
});
test("archive and closed filters are distinct and report an empty list without fallback",async()=>{
  const {options,settings,log}=fixture();
  settings.data=[{...sample,status:"closed",archived_at:"2026-12-05T11:00:00+00:00"}];
  assert.equal((await loadCompanyCampaigns({...options,category:"archived"})).campaigns.length,1);
  assert.deepEqual(log[3],["not","archived_at","is",null]);
  settings.data=[];
  log.length=0;
  const r=await loadCompanyCampaigns({...options,category:"closed"});
  assert.deepEqual(r.campaigns,[]);
  assert.equal(r.hasNext,false);
  assert.deepEqual(log.slice(3,5),[["is","archived_at",null],["eq","status","closed"]]);
});
test("campaigns requires an active owner/admin before fetching and ignores old requests after a company switch",async()=>{
  const {options,state,log}=fixture();
  await assert.rejects(loadCompanyCampaigns({...options,category:"all"}),/Invalid campaign filters/);
  await assert.rejects(loadCompanyCampaigns({...options,page:-1}),/Invalid campaign filters/);
  state.gate.role="member";
  await assert.rejects(loadCompanyCampaigns(options),/owner or admin/);
  assert.deepEqual(log,[]);
  state.gate.role="owner";
  const pending=loadCompanyCampaigns(options);
  state.company.active={id:"elsewhere"};
  assert.equal(await pending,null);
});
test("campaigns does not render rows outside selected company/status or duplicates",async()=>{
  const {options,settings}=fixture();
  for(const invalid of [{company_id:user},{status:"closed"},{archived_at:"2026-12-06"},{starts_on:null}]){
    settings.data=[{...sample,...invalid}];
    await assert.rejects(loadCompanyCampaigns(options),/Invalid company campaign response/);
  }
  settings.data=[sample,sample];
  await assert.rejects(loadCompanyCampaigns(options),/Invalid company campaign response/);
});
test("company manager navigation renders a distinct read-only view without global campaign stats or data writes",()=>{
  const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
  const ui=html.slice(html.indexOf("let companyCampaignView"),html.indexOf("Owner.renderCampaigns = async"));
  assert.match(ui,/section\.replaceChildren\(\)/);
  assert.match(ui,/filter\.value===category/);
  assert.match(ui,/!current\(\) \|\| !data\?\.isCurrent\(\)/);
  assert.doesNotMatch(ui,/A\.campaign\s*=|campaignStatsWithoutExcludedEmployee|\.insert\(|\.update\(|\.delete\(/);
  assert.match(html,/if \(companyCampaignMode\(\)\) return renderCompanyCampaigns\(sec, version\);[^]*?db\.from\('campaign_summary'\)/);
});
