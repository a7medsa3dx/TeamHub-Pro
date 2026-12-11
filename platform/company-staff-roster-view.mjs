import { captureCompanyAdminScope } from "./company-attendance-report-client.mjs";
import { resolveTenantDashboardRoute } from "./company-dashboard-entry.mjs";

const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PAGE=25;
const text=(value,max)=>typeof value==="string"?value.trim().slice(0,max):"";

export function projectStaffRoster(rows){
  if(!Array.isArray(rows))throw new Error("Invalid staff roster.");
  const seen=new Set();
  return rows.map(row=>{
    if(typeof row?.id!=="string"||!UUID.test(row.id)||seen.has(row.id.toLowerCase())||
      typeof row.active!=="boolean")throw new Error("Invalid staff roster record.");
    seen.add(row.id.toLowerCase());
    const code=text(row.employee_code,32);
    return Object.freeze({name:text(row.full_name,120)||code,code,job:text(row.job_title,100),active:row.active});
  });
}

/** Explicitly enabled, read-only manager surface. Never reads the legacy profiles table. */
export function installCompanyStaffRoster({windowRef=globalThis.window,provider,supabase,
  enabled=windowRef?.TEAMHUB_COMPANY_STAFF_ROSTER_ENABLED===true}={}){
  if(enabled!==true||provider?.enabled!==true||!supabase?.auth?.getSession||!supabase?.functions?.invoke)return null;
  const doc=windowRef.document,section=doc?.getElementById("dashboardSection");
  if(!section?.append)return null;
  const tr=(ar,en)=>(windowRef.getAppLocale?.()??doc.documentElement.lang)==="en"?en:ar;
  const build=(tag)=>doc.createElement(tag);
  const panel=build("details"),title=build("summary"),workspace=build("p"),status=build("p"),items=build("ul");
  const refresh=build("button"),next=build("button"),previous=build("button");
  [refresh,next,previous].forEach(b=>{b.type="button";b.className="btn sec";});
  panel.className="card";panel.setAttribute("data-company-staff-roster","");
  status.setAttribute("role","status");
  panel.append(title,workspace,status,items,refresh,previous,next);section.append(panel);
  let scope=null,rows=[],page=0,version=0,stopped=false;
  const visible=()=>!section.hidden&&!section.classList.contains("hidden")&&doc.body?.dataset?.preview!=="1";
  const live=ticket=>!stopped&&ticket===version&&visible()&&panel.open&&scope?.secure.isCurrent();
  function clear(){
    version++;rows=[];page=0;items.replaceChildren();
    status.textContent="";refresh.disabled=false;next.hidden=previous.hidden=true;
  }
  function sync(){
    if(stopped)return;
    if(!visible()||!scope?.secure.isCurrent()){
      scope=null;panel.open=false;clear();
      if(visible()){
        const snapshot=provider.getSnapshot(), route=resolveTenantDashboardRoute(snapshot,snapshot.userId);
        if(route?.shell==="manager"){
          const name=text(snapshot.company?.active?.company?.name,120);
          if(name)try{scope={secure:captureCompanyAdminScope(provider),userId:snapshot.userId,name};}catch{ /* Missing verified admin scope. */ }
        }
      }
    }
    panel.hidden=!visible()||!scope;
    title.textContent=tr("موظفو الشركة","Workspace staff");
    workspace.textContent=scope?tr("الشركة: ","Workspace: ")+scope.name:"";
    refresh.textContent=tr("حدّث القائمة","Refresh roster");
    next.textContent=tr("التالي","Next");previous.textContent=tr("السابق","Previous");
  }
  function render(){
    const range=rows.slice(page*PAGE,(page+1)*PAGE);
    items.replaceChildren(...range.map(row=>{
      const node=build("li");
      node.textContent=[row.name||tr("موظف","Employee"),row.code!==row.name?row.code:"",row.job,
        row.active?tr("نشط","Active"):tr("موقوف في الشركة","Suspended in workspace")].filter(Boolean).join(" · ");
      return node;
    }));
    status.textContent=rows.length?tr(`${Math.min((page+1)*PAGE,rows.length)} من ${rows.length}`,
      `${Math.min((page+1)*PAGE,rows.length)} of ${rows.length} employees`):tr("مفيش موظفين في الشركة دي.","No employees in this workspace.");
    previous.hidden=page===0;next.hidden=(page+1)*PAGE>=rows.length;
  }
  async function load(){
    if(!live(version)||refresh.disabled)return;
    clear();const ticket=version,captured=scope;
    refresh.disabled=true;status.textContent=tr("جارٍ تحميل الموظفين…","Loading staff…");
    const current=()=>live(ticket)&&scope===captured;
    async function verifiedSession(){
      const {data,error}=await supabase.auth.getSession();
      if(!current())return null;
      if(error||data?.session?.user?.id!==captured.userId||data.session.user.is_anonymous===true||
        typeof data.session.access_token!=="string"||!data.session.access_token)throw new Error("Verify the admin session.");
      return data.session.access_token;
    }
    try{
      const bearer=await verifiedSession();
      if(!bearer||!current())return;
      const companyId=captured.secure.companyId;
      const {data,error}=await supabase.functions.invoke("company-member-admin-directory",{
        headers:{Authorization:"Bearer "+bearer},body:{company_id:companyId},
      });
      if(!current()||!await verifiedSession()||!current())return;
      if(error||data?.success!==true||data.company_id!==companyId)throw new Error("Unable to verify the staff roster.");
      rows=projectStaffRoster(data.employees);render();
    }catch{
      if(current())status.textContent=tr("مقدرناش نحمّل قائمة الشركة. جرّب تاني.","Could not load this workspace’s staff. Try again.");
    }finally{if(current())refresh.disabled=false;}
  }
  panel.addEventListener("toggle",()=>panel.open?void load():clear());
  refresh.addEventListener("click",()=>void load());
  previous.addEventListener("click",()=>{if(live(version)&&!previous.hidden){page--;render();}});
  next.addEventListener("click",()=>{if(live(version)&&!next.hidden){page++;render();}});
  windowRef.addEventListener("teamhub:company-context-change",sync);
  const observer=typeof windowRef.MutationObserver==="function"?new windowRef.MutationObserver(sync):null;
  observer?.observe(section,{attributes:true,attributeFilter:["hidden","class"]});
  if(doc.body)observer?.observe(doc.body,{attributes:true,attributeFilter:["data-preview"]});
  sync();
  return Object.freeze({destroy(){stopped=true;clear();observer?.disconnect();panel.remove();
    windowRef.removeEventListener("teamhub:company-context-change",sync);}});
}
