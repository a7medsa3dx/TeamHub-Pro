/** Manager report controls entry point, synthetic two-company responses only. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const source=await readFile(new URL("../index.html",import.meta.url),"utf8");
const start=source.indexOf("let companyReportControlsView = 0;");
const code=source.slice(start,source.indexOf("  await loadEmployees();",source.indexOf("Owner.renderDailyReportControls",source.indexOf("async function renderCompanyReportControls",start))))+"\n};";
const origin="http://report-exemption-fixture.invalid";
const html=`<!doctype html><section id="dailyReportControlsSection"></section><script type="module">
const $=id=>document.getElementById(id), Owner={},A={activeNav:"dailycontrols"};
const esc=str=>{const e=document.createElement("span");e.textContent=str;return e.innerHTML;};
const cairoToday=()=>"2026-12-12",getAppLocale=()=>"en",pageHead=(title,desc)=>"<h2>"+title+"</h2><p>"+desc+"</p>";
const uid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const [north,south,actor]=[1,2,3].map(uid);
let scope,snap;
const rows=[],deferrals=[];
const staffFor=company=>[{id:uid(company===north?10:20),active:true,full_name:company===north?"North worker":"South worker",employee_code:company===north?"N10":"S20"},
  {id:uid(company===north?11:21),active:false,full_name:"Suspended worker",employee_code:"S00"}];
const loadCompanyAdminEmployeeChoices=()=>staffFor(scope);
window.writes=[];window.mode="normal";window.failRead=false;
const db={
  auth:{async getSession(){return {data:{session:{user:{id:actor},access_token:"reports-fixture"}}};}},
  functions:{async invoke(name,{headers,body}){
    if(name!=="company-member-admin-directory"||headers.Authorization!=="Bearer reports-fixture"||body.company_id!==scope)throw Error("Wrong roster scope");
    return {data:{success:true,company_id:scope,employees:staffFor(scope)}};
  }},
  from(table){
    const filters={};
    return {select(){return this;},eq(k,v){filters[k]=v;return this;},order(){return this;},async range(){
      if(filters.company_id!==scope)throw Error("Wrong report scope");
      if(window.failRead)return {error:Error("Fixture read unavailable")};
      return {data:(table==="daily_report_exemptions"?rows:deferrals).filter(r=>r.company_id===scope&&r.report_date===filters.report_date)};
    }};
  },
  async rpc(name,input){
    if(name!=="write_company_report_control"||!["exempt","defer"].includes(input.p_action)||
       input.p_company_id!==scope||input.p_employee_id!==staffFor(scope)[0].id)throw Error("Wrong report control contract.");
    const defer=input.p_action==="defer";
    if(defer ? typeof input.p_deadline_at!=="string" : input.p_deadline_at!==null)throw Error("Wrong report deadline");
    window.writes.push(input);
    const target=defer?deferrals:rows;
    const row={company_id:scope,employee_id:input.p_employee_id,report_date:input.p_report_date,
      ...(defer?{deadline_at:input.p_deadline_at}: {})};
    const current=target.findIndex(r=>r.company_id===row.company_id&&r.employee_id===row.employee_id&&r.report_date===row.report_date);
    const repeated=current>=0&&JSON.stringify(target[current])===JSON.stringify(row);
    if(!repeated&&current>=0)target[current]=row;
    else if(!repeated)target.push(row);
    if(window.mode==="hold")await new Promise(resolve=>window.release=resolve);
    if(window.mode==="lost")return {error:Error("Fixture response lost")};
    return {data:!repeated};
  }
};
window.teamHubCompanyContextProvider={enabled:true,getSnapshot:()=>snap};
window.TEAMHUB_COMPANY_REPORT_EXEMPTION_ENABLED=!["?off","?deferral"].includes(location.search);
window.TEAMHUB_COMPANY_REPORT_DEFERRAL_ENABLED=location.search==="?deferral";
${code}
window.choose=name=>{
  scope=name==="North"?north:south;
  snap={authStatus:"authenticated",userId:actor,company:{active:{ok:true,company:{id:scope,name},actor:{company_id:scope,user_id:actor,role:"owner"}}},
    gate:{allowed:true,decision:"open_dashboard",companyId:scope,role:"owner"}};
  void Owner.renderDailyReportControls();
};
window.choose("North");
</script>`;
const {chromium}=await import(pathToFileURL(process.env.TEAMHUB_PLAYWRIGHT_MODULE).href);
const browser=await chromium.launch({executablePath:process.env.TEAMHUB_CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
  const page=await browser.newPage({timezoneId:"America/Los_Angeles"});
  page.setDefaultTimeout(6000);
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:html});
    if(!/^\/platform\/[a-z-]+\.mjs$/.test(url.pathname))return route.abort();
    return route.fulfill({contentType:"text/javascript",body:await readFile(new URL(".."+url.pathname,import.meta.url),"utf8")});
  });
  const opener=page.getByText("Exempt an employee from reporting",{exact:true}), choose=page.getByLabel("Employee",{exact:true});
  const save=page.getByRole("button",{name:"Exempt from report",exact:true}), date=page.getByLabel("Report date",{exact:true});
  const writes=()=>page.evaluate(()=>window.writes);
  await page.goto(origin+"/?off");await page.getByRole("heading",{name:"Exemptions (0)"}).waitFor();
  assert.equal(await opener.count(),0);
  await page.goto(origin);await opener.click();
  await choose.selectOption({label:"North worker · N10"});
  assert.equal(await choose.locator("option").filter({hasText:"Suspended worker"}).count(),0);
  page.once("dialog",async d=>{assert.match(d.message(),/North · North worker · N10 · 2026-12-12/);await d.dismiss();});
  await save.click();assert.equal((await writes()).length,0);
  page.once("dialog",d=>d.accept());
  await save.click();await page.getByText("Exemption recorded.",{exact:true}).waitFor();
  await page.getByRole("heading",{name:"Exemptions (1)"}).waitFor();
  assert.deepEqual((await writes())[0],{p_company_id:"00000000-0000-4000-8000-000000000001",
    p_employee_id:"00000000-0000-4000-8000-000000000010",p_report_date:"2026-12-12",p_action:"exempt",p_deadline_at:null});
  page.once("dialog",d=>d.accept());await save.click();await page.getByText(/already recorded/).waitFor();
  await date.fill("2026-12-11");
  await page.evaluate(()=>{window.mode="lost";window.failRead=true;});
  page.once("dialog",d=>d.accept());await save.click();
  await page.getByText(/Save was not confirmed/).waitFor();
  assert.ok(await save.isDisabled());
  await date.fill("2026-12-10");
  await page.evaluate(()=>{window.mode="hold";window.failRead=false;});
  page.once("dialog",d=>d.accept());await save.click();
  await page.waitForFunction(()=>typeof window.release==="function");
  await page.evaluate(()=>{window.choose("South");window.release();});
  await page.getByRole("heading",{name:"Exemptions (0)"}).waitFor();
  assert.equal(await page.getByText("Exemption recorded.",{exact:true}).count(),0);
  assert.equal((await writes()).length,4);
  assert.equal(await page.getByText("Defer an employee report",{exact:true}).count(),0);
  await page.clock.setFixedTime(new Date("2026-12-12T10:00:00Z"));
  await page.goto(origin+"/?deferral");
  const openDeferral=page.getByText("Defer an employee report",{exact:true}),
    deadline=page.getByLabel("Submission deadline (Cairo time)",{exact:true}),
    saveDeferral=page.getByRole("button",{name:"Save deferral",exact:true});
  await openDeferral.click();await choose.selectOption({label:"North worker · N10"});
  assert.equal(await opener.count(),0);
  await deadline.fill("2027-04-30T00:30");await saveDeferral.click();
  await page.getByText(/Choose an unambiguous future Cairo time/).waitFor();
  assert.equal((await writes()).length,0);
  await deadline.fill("2027-07-15T16:30");
  page.once("dialog",async d=>{assert.match(d.message(),/North · North worker · N10 · 2026-12-12 · 2027-07-15 16:30/);await d.accept();});
  await saveDeferral.click();
  await page.getByText("Deferral recorded.",{exact:true}).waitFor();
  await page.getByRole("heading",{name:"Deferrals (1)"}).waitFor();
  assert.deepEqual((await writes())[0],{p_company_id:"00000000-0000-4000-8000-000000000001",
    p_employee_id:"00000000-0000-4000-8000-000000000010",p_report_date:"2026-12-12",p_action:"defer",
    p_deadline_at:"2027-07-15T13:30:00.000Z"});
  page.once("dialog",d=>d.accept());await saveDeferral.click();
  await page.getByText("This deadline is already recorded.",{exact:true}).waitFor();
  console.log("Chromium manager exemptions: default off, selected company and date, real confirmation UI, duplicate, uncertain write, stale result discarded, Cairo DST gap blocked and July deadline independent of browser time zone.");
}finally{await browser.close();}
