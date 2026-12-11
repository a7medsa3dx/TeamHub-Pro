/** Browser startup regression with no backend and entirely synthetic identities. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const {chromium}=await import(pathToFileURL(process.env.TEAMHUB_PLAYWRIGHT_MODULE).href);
const browser=await chromium.launch({executablePath:process.env.TEAMHUB_CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
const origin="http://session-fixture.invalid";
try {
  const page=await browser.newPage();
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:"<!doctype html><output></output>"});
    if(!/^\/platform\/[a-z-]+\.mjs$/.test(url.pathname))return route.abort();
    await route.fulfill({contentType:"text/javascript",body:await readFile(new URL(".."+url.pathname,import.meta.url),"utf8")});
  });
  for(const mode of ["new sign-in","new sign-out","no auth event"]) {
    await page.goto(origin);
    const output=await page.evaluate(async mode=>{
      const {bootLegacyCompanySession}=await import("/platform/legacy-app-company-session.mjs");
      const wait=Promise.withResolvers();
      const company={id:"workspace-fixture",name:"Fixture Workspace",role:"member"};
      const session={user:{id:"employee-fixture"}};
      let authListener,calls=0;
      const bridge=bootLegacyCompanySession({enabled:true,supabase:{
        auth:{
          getSession:()=>wait.promise,
          onAuthStateChange(fn){
            authListener=fn;
            if(mode==="new sign-out")fn("SIGNED_OUT",null);
            return {data:{subscription:{unsubscribe(){}}}};
          },
        },
        functions:{async invoke(){
          calls++;
          return {data:{success:true,actor:{user_id:session.user.id,company_id:company.id,role:company.role},
            company,available_companies:[company]}};
        }},
      }});
      window.addEventListener("teamhub:company-session-change",({detail})=>{
        document.querySelector("output").textContent=detail.company.active?.company?.name??detail.authStatus;
      });
      const start=bridge.start();
      if(mode==="new sign-out")wait.resolve({data:{session}});
      else {
        if(mode==="new sign-in")authListener("SIGNED_IN",session);
        wait.reject(new Error("Fixture storage read failed"));
      }
      const final=await start;
      const text=document.querySelector("output").textContent;
      bridge.stop();
      return {text,calls,status:final.authStatus};
    },mode);
    assert.deepEqual(output,mode==="new sign-in"
      ? {text:"Fixture Workspace",calls:1,status:"authenticated"}
      : mode==="new sign-out" ? {text:"unauthenticated",calls:0,status:"unauthenticated"}
        : {text:"error",calls:0,status:"error"});
  }
  await page.goto(origin);
  const selection=await page.evaluate(async()=>{
    const {bootLegacyCompanySession}=await import("/platform/legacy-app-company-session.mjs");
    const {buildCompanySelectionViewModel}=await import("/platform/company-selection-view-model.mjs");
    const companies=[{id:"fixture-north",name:"North Fixture",role:"owner"},
      {id:"fixture-south",name:"South Fixture",role:"member"}];
    let wrong=true;
    const published=[];
    const bridge=bootLegacyCompanySession({enabled:true,supabase:{
      auth:{async getSession(){return {data:{session:{user:{id:"fixture-user"}}}};},
        onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}};}},
      functions:{async invoke(_name,{body}){
        if(!body.company_id)return {data:{code:"COMPANY_SELECTION_REQUIRED",requires_company_selection:true,companies}};
        const company=companies[wrong?0:1];
        return {data:{success:true,actor:{user_id:"fixture-user",company_id:company.id,role:company.role},
          company,available_companies:companies}};
      }},
    }});
    window.addEventListener("teamhub:company-session-change",({detail})=>{
      const state=buildCompanySelectionViewModel(detail,"en");
      const panel=document.querySelector("output");
      if(detail.company.active) {
        published.push(detail.company.active.company.name);
        panel.textContent=detail.company.active.company.name;
      } else panel.textContent=state.text?.message??state.status;
    });
    await bridge.start();
    const mismatch=await bridge.selectCompany("fixture-south");
    const message=document.querySelector("output").textContent;
    wrong=false;
    await bridge.reloadCompanyChoices();
    const recovered=await bridge.selectCompany("fixture-south");
    bridge.stop();
    return {rejected:mismatch.reason,message,opened:recovered.active?.company?.name,published};
  });
  assert.deepEqual(selection,{rejected:"company_context_mismatch",
    message:"Could not load your available companies. Please try again.",
    opened:"South Fixture",published:["South Fixture"]});
  console.log("Chromium company session: auth events, closed fallback, mismatched company rejected, retry opens the selected company only.");
} finally {
  await browser.close();
}
