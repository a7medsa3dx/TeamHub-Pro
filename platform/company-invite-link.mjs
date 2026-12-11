const TOKEN=/^[0-9a-f]{64}$/i;
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const INVITED_ROLES=new Set(["admin","manager","team_leader","member"]);
const EVENT="teamhub:company-context-change";

/** Keep the one-time token out of history, DOM and persistent browser storage. */
export function consumeCompanyInviteLink(windowRef){
  let url;
  try{url=new URL(windowRef.location.href);}catch{return null;}
  if(url.pathname!=="/invite"&&url.pathname!=="/invite/")return null;
  const candidates=url.searchParams.getAll("token");
  try{
    windowRef.history.replaceState(windowRef.history.state,"","/invite");
  }catch{return {token:null};} // Never submit from a URL we could not scrub.
  return {token:candidates.length===1&&TOKEN.test(candidates[0])?candidates[0].toLowerCase():null};
}

export function installCompanyInviteLink({windowRef=globalThis.window,provider,supabase,invite,
  enabled=windowRef?.TEAMHUB_COMPANY_INVITE_LINKS_ENABLED===true}={}){
  if(!invite||enabled!==true||provider?.enabled!==true||!supabase?.auth?.getSession)return null;
  const doc=windowRef.document,root=doc?.querySelector("main.container"),login=doc?.getElementById("loginSection");
  if(!root||!login)return null;
  const tr=(ar,en)=>(windowRef.getAppLocale?.()??doc.documentElement?.lang)==="en"?en:ar;
  const make=(tag)=>doc.createElement(tag);
  const panel=make("section"),heading=make("h2"),plain=make("p"),status=make("p"),accept=make("button"),
    refresh=make("button"),open=make("button"),dismiss=make("button");
  const buttons=[accept,refresh,open,dismiss];
  for(const button of buttons){button.type="button";button.className="btn sec";}
  panel.dataset.companyInviteLink="";panel.className="card";status.setAttribute("role","status");
  panel.append(heading,plain,status,...buttons);root.insertBefore(panel,login);
  let token=invite.token,receipt=null,ready=false,busy=false,closed=false,revision=0,startedFor=null;
  invite.token=null;
  const show=(el,on)=>{el.hidden=!on;el.style.display=on?"":"none";};
  const liveUser=()=>{
    const snap=provider.getSnapshot();
    return snap.authStatus==="authenticated"&&UUID.test(snap.userId??"")?snap.userId:null;
  };
  const current=(key,user)=>!closed&&panel.isConnected&&key===revision&&liveUser()===user;
  async function session(key,user){
    const {data,error}=await supabase.auth.getSession();
    if(!current(key,user))return null;
    const value=data?.session;
    if(error||value?.user?.id!==user||value.user.is_anonymous===true||
      typeof value.access_token!=="string"||!value.access_token.trim())throw new Error("Invalid invitation session.");
    return value;
  }
  function render(){
    if(closed)return;
    const user=liveUser();
    heading.textContent=tr("دعوة للانضمام لشركة","Company invitation");
    plain.textContent=receipt?tr("اختار الشركة بعد ما تظهر في حسابك.","Open the company once it appears in your account."):
      token?(user?tr("اتأكد إن ده الحساب اللي استلم الدعوة قبل ما توافق.","Use the account that received the invitation before accepting."):
        tr("سجّل دخولك بالحساب اللي استلم الدعوة.","Sign in with the account that received the invitation.")):
        tr("الدعوة مش متاحة من الصفحة دي. افتح الرابط الأصلي لو لسه صالح.","The invitation is unavailable on this page. Open the original link if it is still valid.");
    accept.textContent=tr("اقبل الدعوة","Accept invitation");
    refresh.textContent=tr("حدّث قائمة الشركات","Refresh my companies");
    open.textContent=tr("افتح الشركة","Open the company");
    dismiss.textContent=tr("إغلاق","Close");
    show(accept,Boolean(token&&user&&!receipt));
    show(refresh,Boolean(receipt&&!ready&&user===receipt.user));
    show(open,Boolean(receipt&&ready&&user===receipt.user));
    for(const button of [accept,refresh,open])button.disabled=busy;
  }
  async function refreshMembership(key,user){
    const snap=await provider.reloadCompanyChoices();
    if(!current(key,user)||!receipt||snap?.userId!==user)return;
    ready=Boolean(snap.company?.companies?.some(company=>company.id===receipt.company&&company.role===receipt.role));
    status.textContent=ready?tr("اتقبلت الدعوة والشركة ظهرت في حسابك.","Invitation accepted. The company is available in your account."):
      tr("اتقبلت الدعوة، لكن قائمة الشركات لسه ما اتحدّثتش.","Invitation accepted, but the company list has not updated yet.");
  }
  async function work(action){
    const user=liveUser(),key=revision;
    if(!user||busy||!current(key,user))return;
    busy=true;render();
    try{
      const signed=await session(key,user);if(!signed)return;
      if(action==="refresh"&&receipt?.user===user){await refreshMembership(key,user);return;}
      if(action==="open"&&receipt?.user===user&&ready){
        const selected=await provider.selectCompany(receipt.company);
        if(!current(key,user))return;
        if(selected.gate?.allowed&&selected.gate.companyId===receipt.company){destroy();return;}
        status.textContent=tr("الشركة لسه مش متاحة للفتح بالدور ده.","The company dashboard is not available for this role yet.");
        return;
      }
      if(action!=="accept"||!token||receipt)return;
      startedFor=user;const bearer=signed.access_token;
      if(!current(key,user))return;
      status.textContent=tr("جارٍ قبول الدعوة…","Accepting the invitation…");
      const {data,error}=await supabase.functions.invoke("company-invitations",{
        headers:{Authorization:"Bearer "+bearer},body:{action:"accept",token},
      });
      if(!current(key,user)||!await session(key,user)||!current(key,user))return;
      const code=error?.context?.status;
      if(code===410||code===409){token=null;status.textContent=tr(
        "الدعوة منتهية أو مستخدمة. راجع قائمة شركاتك.","The invitation is no longer available. Check your company list.");return;}
      if(code===403){
        // Reopen the original invite after switching accounts to avoid retaining a token across sessions.
        token=null;status.textContent=tr("الحساب ده مش قادر يقبل الدعوة. افتح الرابط بالحساب المدعو.",
          "This account could not accept the invitation. Open the link with the invited account.");return;
      }
      const member=data?.membership;
      if(error||data?.success!==true||member?.status!=="accepted"||!UUID.test(member.company_id??"")||
        !INVITED_ROLES.has(member.role)||(member.team_id!==null&&!UUID.test(member.team_id??"")))
        throw new Error("Invitation receipt could not be confirmed.");
      token=null;receipt={company:member.company_id,role:member.role,user};
      await refreshMembership(key,user);
    }catch{
      if(current(key,user)){
        if(action==="accept"){
          token=null;
          status.textContent=receipt?tr("اتقبلت الدعوة، لكن قائمة الشركات لسه ما اتحدّثتش.","Invitation accepted, but the company list has not updated yet."):
            tr("مقدرناش نأكد قبول الدعوة. راجع قائمة شركاتك قبل ما تحاول تاني.",
              "Acceptance could not be confirmed. Check your companies before trying again.");
        }else status.textContent=tr("تعذر تحديث الشركة. جرّب مرة تانية.","Could not refresh the company. Try again.");
      }
    }finally{if(!closed&&key===revision){busy=false;render();}}
  }
  function onContext(){
    const user=liveUser();
    if(startedFor&&user!==startedFor){
      ++revision;token=null;receipt=null;ready=false;busy=false;startedFor=null;status.textContent="";
    }
    render();
  }
  function destroy(){
    closed=true;++revision;token=receipt=null;panel.remove();
    windowRef.removeEventListener(EVENT,onContext);
  }
  accept.onclick=()=>void work("accept");refresh.onclick=()=>void work("refresh");
  open.onclick=()=>void work("open");dismiss.onclick=destroy;
  windowRef.addEventListener(EVENT,onContext);render();
  return Object.freeze({destroy});
}
