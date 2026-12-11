/** Real DOM with synthetic local-only tenant/account responses. */
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const {chromium}=await import(pathToFileURL(process.env.TEAMHUB_PLAYWRIGHT_MODULE).href);
const html=`<!DOCTYPE html><html lang="en"><body><section id="dashboardSection"></section><script type="module">
import {installCompanyStaffRoster} from "/platform/company-staff-roster-view.mjs";
const uid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const actor=uid(1),north=uid(10),south=uid(20);
let role="owner",userId=actor,companyId=north,snapshot;
const company=()=>companyId===north?"Fixture North":"Fixture South";
function set(){
  snapshot={authStatus:userId?"authenticated":"unauthenticated",userId,
    gate:{allowed:true,decision:"open_dashboard",companyId,role},
    company:{active:{actor:{user_id:userId,company_id:companyId,role},company:{id:companyId,name:company()}}}};
  window.dispatchEvent(new Event("teamhub:company-context-change"));
}
window.choose=name=>{companyId=name==="South"?south:north;set();};
window.member=()=>{role="member";set();};
window.signOut=()=>{userId=null;set();};
window.calls=[];window.hold=false;
set();
const supabase={
  auth:{async getSession(){return {data:{session:userId?{user:{id:userId},access_token:"roster-fixture"}:null}};}},
  functions:{async invoke(name,options){
    if(name!=="company-member-admin-directory"||options.headers.Authorization!=="Bearer roster-fixture"||
       options.body.company_id!==companyId)throw Error("Wrong company or session");
    const scope=companyId,label=company();
    window.calls.push({name,scope});
    if(window.hold){window.hold=false;await new Promise(resolve=>window.release=resolve);}
    return {data:{success:true,company_id:scope,employees:[{id:uid(scope===north?31:32),
      full_name:label+" staff",active:scope===north,job_title:"Support",email:"not-shown@example.invalid"}]}};
  }}
};
if(location.search!=="?off")window.TEAMHUB_COMPANY_STAFF_ROSTER_ENABLED=true;
const provider={enabled:true,getSnapshot:()=>snapshot};
installCompanyStaffRoster({windowRef:window,provider,supabase});
</script></body></html>`;
const server=createServer(async(req,res)=>{
  if(req.url==="/"||req.url==="/?off")return res.writeHead(200,{"Content-Type":"text/html"}).end(html);
  if(!/^\/platform\/[a-z-]+\.mjs$/.test(req.url))return res.writeHead(404).end();
  try{const data=await readFile(new URL(".."+req.url,import.meta.url));res.writeHead(200,{"Content-Type":"text/javascript"}).end(data);}
  catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const origin="http://127.0.0.1:"+server.address().port;
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.TEAMHUB_CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
  const p=await browser.newPage();p.setDefaultTimeout(7000);
  await p.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const panel=p.locator("[data-company-staff-roster]"),open=()=>panel.locator("summary").click();
  await p.goto(origin+"/?off");assert.equal(await panel.count(),0);
  await p.goto(origin+"/");assert.equal(await p.evaluate(()=>window.calls.length),0);
  await p.evaluate(()=>{window.hold=true;});await open();
  await p.waitForFunction(()=>typeof window.release==="function");
  await p.evaluate(()=>{window.choose("South");window.release();});
  await p.waitForFunction(()=>!document.querySelector("[data-company-staff-roster]").open);
  assert.doesNotMatch(await panel.textContent(),/Fixture North staff/);
  await open();
  await panel.getByText("Fixture South staff · Support · Suspended in workspace").waitFor();
  assert.doesNotMatch(await panel.textContent(),/not-shown/);
  await p.evaluate(()=>window.member());await panel.waitFor({state:"hidden"});
  assert.doesNotMatch(await panel.textContent(),/Fixture South staff/);
  await p.goto(origin+"/");await open();await panel.getByText("Fixture North staff · Support · Active").waitFor();
  await p.evaluate(()=>window.signOut());await panel.waitFor({state:"hidden"});
  assert.doesNotMatch(await panel.textContent(),/Fixture North staff/);
  console.log("Chromium staff roster: default off, two workspaces, late response fenced, minimal fields, role and sign-out cleanup.");
}finally{
  await browser?.close();await new Promise(resolve=>server.close(resolve));
}
