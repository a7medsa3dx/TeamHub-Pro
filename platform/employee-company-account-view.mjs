import {captureCompanyAttendanceScope} from "./company-attendance-client.mjs";

const EVENT="teamhub:company-context-change";
const USERNAME=/^[a-z0-9._-]{3,30}$/;

async function sessionFor(supabase, employeeId, current){
  if(!current())return null;
  const {data,error}=await supabase.auth.getSession();
  if(!current())return null;
  const session=data?.session;
  if(error||session?.user?.id!==employeeId||session.user.is_anonymous===true||
      typeof session.access_token!=="string"||!session.access_token.trim()) {
    throw new Error("Current employee session required.");
  }
  return session;
}

export async function updateScopedEmployeeUsername({supabase,scope,username,current=()=>true}){
  if(typeof username!=="string"||!USERNAME.test(username)) throw new Error("Invalid username.");
  const still=()=>current()&&scope.isCurrent();
  const session=await sessionFor(supabase,scope.employeeId,still);
  if(!session||!still())return null;
  // Keep the token and selected workspace from the same verified session.
  const {data,error}=await supabase.functions.invoke("employee-account-update",{
    headers:{Authorization:"Bearer "+session.access_token},
    body:{username,company_id:scope.companyId}
  });
  if(!await sessionFor(supabase,scope.employeeId,still)||!still())return null;
  if(error||data?.success!==true||data.company_id!==scope.companyId||data.username!==username) {
    throw new Error("Unable to confirm username change.");
  }
  return username;
}

export function installEmployeeCompanyAccount({windowRef=globalThis.window,provider,supabase,
  usernameEnabled=windowRef?.TEAMHUB_COMPANY_EMPLOYEE_USERNAME_ENABLED===true}={}){
  if(provider?.enabled!==true)return null;
  const doc=windowRef.document,section=doc?.getElementById("employeeDashboardSection");
  const tab=section?.querySelector('.emp-tab[data-tab="account"]');
  if(!tab)return null;
  const el=tag=>doc.createElement(tag);
  const panel=el("section"),title=el("h3"),identity=el("p"),form=el("form"),label=el("label"),
    input=el("input"),button=el("button"),status=el("p");
  panel.className="card";panel.dataset.companyEmployeeAccount="";
  panel.hidden=true;panel.style.display="none";
  identity.dir="auto";identity.dataset.companyEmployeeUsername="";
  input.autocomplete="username";input.maxLength=30;input.id="companyEmployeeUsernameInput";
  label.htmlFor=input.id;button.type="submit";button.className="btn";
  status.setAttribute("role","status");
  const canEdit=usernameEnabled===true&&typeof supabase?.auth?.getSession==="function"&&
    typeof supabase?.functions?.invoke==="function";
  if(canEdit){form.append(label,input,button,status);panel.append(title,identity,form);}
  else panel.append(title,identity);
  tab.prepend(panel);

  let scope=null,revision=0,stopped=false;
  const locale=()=>(windowRef.getAppLocale?.()??doc.documentElement.lang)==="en";
  const tr=(ar,en)=>locale()?en:ar;
  const profile=()=>windowRef.APP?.profile;
  const visible=()=>!section.hidden&&!section.classList.contains("hidden")&&tab.classList.contains("on")&&doc.body?.dataset.preview!=="1";
  const currentScope=()=>visible()&&scope?.isCurrent()&&provider.getSnapshot().authStatus==="authenticated"&&profile()?.id===scope.employeeId;
  const name=()=>typeof profile()?.username==="string"&&USERNAME.test(profile().username)?profile().username:"";
  function sync(){
    if(stopped)return;
    if(!currentScope()){
      ++revision;scope=null;input.value="";identity.textContent="";status.textContent="";button.disabled=false;
      const snap=provider.getSnapshot(),active=snap.company?.active,employee=profile()?.id;
      if(visible()&&employee&&snap.authStatus==="authenticated"){
        try{
          const candidate=captureCompanyAttendanceScope(provider,employee);
          if(active?.actor?.user_id===employee&&active.actor.role==="member"&&
              active.actor.company_id===candidate.companyId&&active.company?.id===candidate.companyId){
            scope=candidate;
            input.value=name();
          }
        }catch{ /* Stay closed with no verified employee context. */ }
      }
    }
    const display=Boolean(currentScope());
    panel.hidden=!display;panel.style.display=display?"":"none";
    if(!display)return;
    title.textContent=tr("حسابي على المنصة","My platform account");
    identity.textContent=name()||tr("مفيش اسم مستخدم متحدد.","No username set.");
    label.textContent=tr("اسم المستخدم","Username");
    button.textContent=tr("حفظ اسم المستخدم","Save username");
  }
  form.onsubmit=async event=>{
    event.preventDefault();
    if(stopped||!canEdit||button.disabled||!currentScope())return;
    const value=input.value.trim().toLowerCase();
    if(!USERNAME.test(value)){
      status.textContent=tr("اكتب من ٣ لـ٣٠ حرف أو رقم إنجليزي.","Use 3–30 English letters or numbers.");
      return;
    }
    if(value===name()){
      status.textContent=tr("اسم المستخدم ما اتغيّرش.","Username is unchanged.");return;
    }
    const request=++revision,active=scope;
    const current=()=>!stopped&&revision===request&&scope===active&&Boolean(currentScope());
    button.disabled=true;status.textContent=tr("جارٍ الحفظ…","Saving…");
    try{
      const updated=await updateScopedEmployeeUsername({supabase,scope:active,username:value,current});
      if(!updated||!current())return;
      profile().username=updated;
      identity.textContent=updated;input.value=updated;
      status.textContent=tr("تم حفظ اسم المستخدم.","Username saved.");
    }catch{
      if(current())status.textContent=tr("تعذّر تأكيد تغيير اسم المستخدم. جرّب تاني.","Could not confirm the username change. Try again.");
    }finally{if(current())button.disabled=false;}
  };
  const observer=typeof windowRef.MutationObserver==="function"?new windowRef.MutationObserver(sync):null;
  observer?.observe(section,{attributes:true,attributeFilter:["hidden","class"]});
  observer?.observe(tab,{attributes:true,attributeFilter:["class"]});
  if(doc.body)observer?.observe(doc.body,{attributes:true,attributeFilter:["data-preview"]});
  observer?.observe(doc.documentElement,{attributes:true,attributeFilter:["lang"]});
  windowRef.addEventListener(EVENT,sync);
  sync();
  return {destroy(){stopped=true;++revision;observer?.disconnect();panel.remove();windowRef.removeEventListener(EVENT,sync);}};
}
