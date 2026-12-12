/** Verify Settings > Work teams in Chromium; requests only to in-memory fixtures. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const source=await readFile(new URL("../index.html",import.meta.url),"utf8");
const start=source.indexOf("async function stCompanyTeams()");
const entry=source.slice(start,source.indexOf("\nfunction stCustom(",start));
const origin="http://team-staff-fixture.invalid";
const body=`<!doctype html><div id="stBody"></div><script type="module">
const $=id=>document.getElementById(id),q=(s,root)=>root.querySelector(s);
const esc=s=>{const e=document.createElement("span");e.textContent=s;return e.innerHTML;};
const Owner={sTab:"teams"}, A={activeNav:"settings"}, getAppLocale=()=>"en", companyCustomMode=()=>true;
const uid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const north=uid(10),south=uid(20),actor=uid(1);
let scope,snap;
window.callCount=0;window.held=false;window.fail=false;
const teams={[north]:[uid(11),uid(12)],[south]:[uid(21)]};
const users={[uid(11)]:Array.from({length:26},(_,i)=>uid(i+100)),[uid(12)]:[uid(126)],[uid(21)]:[uid(200)]};
const db={
  auth:{async getSession(){return {data:{session:{user:{id:actor},access_token:"fixture"}}};}},
  from(table){
    const f={};
    return {select(){return this;},eq(k,v){f[k]=v;return this;},order(){return this;},async range(from,to){
      if(f.company_id!==scope)throw Error("Wrong company.");
      if(table==="company_team_overview")return {data:teams[scope].map((id,i)=>({company_id:scope,id,name:(scope===north?"North ":"South ")+(i+1),description:null,member_count:i===0?26:1,has_leader:true}))};
      if(table!=="company_team_memberships"||!teams[scope].includes(f.team_id)||f.status!=="active"||f.team_role!=="member")
        throw Error("Wrong assignment contract.");
      window.callCount++;
      const result=users[f.team_id].slice(from,to+1).map(user_id=>({company_id:f.company_id,team_id:f.team_id,user_id}));
      if(window.held)await new Promise(resolve=>window.release=resolve);
      return window.fail?{error:Error("Fixture unavailable")}:{data:result};
    }};
  },
  functions:{async invoke(which,{headers,body}){
    if(which!=="company-member-admin-directory"||headers.Authorization!=="Bearer fixture"||body.company_id!==scope)
      throw Error("Wrong directory contract.");
    const directory=teams[scope].flatMap(team=>users[team]).map((id,i)=>({id,active:true,full_name:(scope===north?"North staff ":"South staff ")+(i+1),employee_code:"hidden-personnel-code"}));
    directory.push({id:uid(999),active:true,full_name:"Unassigned employee"});
    return {data:{success:true,company_id:scope,employees:directory}};
  }}
};
window.teamHubCompanyContextProvider={enabled:true,getSnapshot:()=>snap};
window.TEAMHUB_COMPANY_TEAM_STAFF_ENABLED=location.search!=="?off";
${entry}
window.choose=label=>{
  scope=label==="North"?north:south;
  snap={authStatus:"authenticated",userId:actor,gate:{allowed:true,decision:"open_dashboard",companyId:scope,role:"owner"},
    company:{active:{ok:true,company:{id:scope,name:label},actor:{user_id:actor,company_id:scope,role:"owner"}}}};
  void stCompanyTeams();
};
window.choose("North");
</script>`;
const {chromium}=await import(pathToFileURL(process.env.TEAMHUB_PLAYWRIGHT_MODULE).href);
const browser=await chromium.launch({executablePath:process.env.TEAMHUB_CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
  const page=await browser.newPage();page.setDefaultTimeout(5500);
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==="/")return route.fulfill({contentType:"text/html",body});
    if(!/^\/platform\/[a-z-]+\.mjs$/.test(url.pathname))return route.abort();
    return route.fulfill({contentType:"text/javascript",body:await readFile(new URL(".."+url.pathname,import.meta.url),"utf8")});
  });
  const cards=page.locator("#companyTeamOverview article");
  await page.goto(origin+"/?off");
  await cards.first().waitFor();
  assert.equal(await cards.locator("summary").count(),0);
  await page.goto(origin);
  const first=cards.filter({has:page.getByRole("heading",{name:"North 1",exact:true})});
  const second=cards.filter({has:page.getByRole("heading",{name:"North 2",exact:true})});
  await first.waitFor();
  assert.equal(await page.evaluate(()=>window.callCount),0);
  await first.locator("summary").click();
  await first.getByText("North staff 25",{exact:true}).waitFor();
  assert.equal(await first.getByRole("listitem").count(),25);
  assert.doesNotMatch(await first.textContent(),/Unassigned employee|hidden-personnel-code|North staff 26/);
  await first.getByRole("button",{name:"Next staff"}).click();
  await first.getByText("North staff 26",{exact:true}).waitFor();
  assert.equal(await first.getByRole("listitem").count(),1);
  await page.evaluate(()=>{window.fail=true;});
  await first.getByRole("button",{name:"Previous staff"}).click();
  await first.getByText("Could not load team staff.").waitFor();
  await page.evaluate(()=>{window.fail=false;});
  await first.getByRole("button",{name:"Try again"}).click();
  await first.getByText("North staff 25",{exact:true}).waitFor();
  await first.locator("summary").click();
  await first.locator("li").first().waitFor({state:"detached"});
  await page.evaluate(()=>{window.held=true;});
  await second.locator("summary").click();
  await page.waitForFunction(()=>typeof window.release==="function");
  await page.evaluate(()=>{window.choose("South");window.held=false;window.release();});
  const south=cards.filter({has:page.getByRole("heading",{name:"South 1",exact:true})});
  await south.locator("summary").click();
  await south.getByText("South staff 1",{exact:true}).waitFor();
  assert.doesNotMatch(await page.locator("#companyTeamOverview").textContent(),/North staff/);
  console.log("Chromium Settings team roster: default off; lazy names, exact team/company, 25+ members, retry, close and workspace switch cleanup.");
}finally{await browser.close();}
