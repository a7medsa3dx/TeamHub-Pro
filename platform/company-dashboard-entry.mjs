/** Opt-in tenant entry guard. No legacy/profile data is fetched here. */
const REVOKED=new Set(["account_inactive","no_active_membership","auth_required"]);
const isOpen=(snapshot,userId)=>snapshot?.authStatus==="authenticated"&&snapshot.userId===userId&&
  snapshot.gate?.allowed===true&&snapshot.gate.decision==="open_dashboard";

export function installCompanyDashboardEntry({windowRef=globalThis.window,provider,onAccessRevoked=()=>{}}={}){
  if(provider?.enabled!==true)return null;
  const doc=windowRef.document,form=doc.getElementById("loginForm"),login=doc.getElementById("loginSection");
  if(!form||!login)throw new Error("Missing workspace login surface.");
  const box=doc.createElement("section");
  box.className="card";box.setAttribute("data-company-dashboard-entry","");box.hidden=true;
  login.append(box);
  const tr=(ar,en)=>(windowRef.getAppLocale?.()??doc.documentElement?.lang)==="en"?en:ar;
  let pending=null,entered=null,selecting=false;
  const hide=()=>{
    box.hidden=true;box.replaceChildren();form.hidden=false;form.inert=false;
  };
  function settle(error){
    const run=pending;
    if(!run)return;
    pending=null;selecting=false;clearTimeout(run.timer);hide();
    if(error)run.reject(error);else run.resolve();
  }
  const message=reason=>reason==="account_inactive"?
    tr("تم إيقاف حسابك عن استخدام TEAMHUB حاليًا.","Your access to TEAMHUB is currently suspended."):
    reason==="no_active_membership"?tr("لا توجد عضوية شركة نشطة لحسابك.","Your account has no active company access."):
      tr("تعذر التحقق من الشركة. سجّل الدخول وحاول مرة أخرى.","Workspace access could not be verified. Sign in and try again.");
  function renderChoices(snapshot,run){
    if(run.timer){clearTimeout(run.timer);run.timer=null;}
    box.hidden=false;form.hidden=true;form.inert=true;
    doc.body.classList.add("el-app-ready");
    const title=doc.createElement("h2");
    title.textContent=tr("اختار الشركة","Choose your workspace");
    box.replaceChildren(title);
    for(const offered of snapshot.company?.companies??[]){
      const button=doc.createElement("button");button.type="button";button.textContent=offered.name;
      button.disabled=selecting;
      button.onclick=async()=>{
        const current=provider.getSnapshot();
        if(pending!==run||selecting||current.userId!==run.userId||current.gate.decision!=="select_company"||
          !current.company?.companies?.some(item=>item.id===offered.id))return;
        selecting=true;
        for(const item of box.querySelectorAll("button"))item.disabled=true;
        run.timer=setTimeout(()=>settle(new Error(message())),10000);
        try{await provider.selectCompany(offered.id);}
        catch{if(pending===run)settle(new Error(message()));}
      };
      box.append(button);
    }
    const cancel=doc.createElement("button");cancel.type="button";cancel.disabled=selecting;
    cancel.textContent=tr("رجوع لتسجيل الدخول","Back to sign-in");
    cancel.onclick=()=>{if(pending===run&&!selecting)settle(new Error(tr("اختيار الشركة اتلغى.","Workspace selection cancelled.")));};
    box.append(cancel);
  }
  function sync(){
    const snapshot=provider.getSnapshot(),reason=snapshot.gate?.reason;
    if(entered&&(snapshot.userId!==entered||snapshot.gate?.decision==="blocked"||snapshot.gate?.decision==="login")){
      const previous=entered;entered=null;
      onAccessRevoked(message(reason),snapshot.userId===previous&&REVOKED.has(reason),previous);
    }
    const run=pending;if(!run)return;
    if(snapshot.userId&&snapshot.userId!==run.userId){settle(new Error(message()));return;}
    if(snapshot.userId===run.userId)run.seen=true;
    if(isOpen(snapshot,run.userId)){settle();return;}
    if(snapshot.userId===run.userId&&snapshot.gate?.decision==="select_company"){renderChoices(snapshot,run);return;}
    if(snapshot.gate?.decision==="blocked"||(run.seen&&snapshot.authStatus==="unauthenticated")){
      settle(new Error(message(reason)));
    }
  }
  windowRef.addEventListener("teamhub:company-context-change",sync);
  return Object.freeze({
    async awaitAccess(userId){
      if(!userId)throw new Error(message());
      if(pending)throw new Error(tr("اختيار الشركة جاري بالفعل.","Workspace selection is already in progress."));
      if(isOpen(provider.getSnapshot(),userId))return;
      await new Promise((resolve,reject)=>{
        pending={userId,resolve,reject,seen:false,timer:setTimeout(()=>settle(new Error(message())),10000)};
        sync();
      });
    },
    enter(userId){
      if(!isOpen(provider.getSnapshot(),userId))return false;
      entered=userId;return true;
    },
    destroy(){
      windowRef.removeEventListener("teamhub:company-context-change",sync);
      entered=null;settle(new Error(message()));box.remove();
    },
  });
}
