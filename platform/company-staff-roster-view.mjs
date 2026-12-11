import { companyMemberRevision } from "./company-member-revision.mjs";
import { updateCompanyMemberProfile } from "./company-member-admin-client.mjs";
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
    return Object.freeze({id:row.id,revision:companyMemberRevision(row.revision),name:text(row.full_name,120)||code,code,job:text(row.job_title,100),active:row.active});
  });
}

/** Explicitly enabled manager surface; edits require an independent opt-in. */
export function installCompanyStaffRoster({windowRef=globalThis.window,provider,supabase,
  enabled=windowRef?.TEAMHUB_COMPANY_STAFF_ROSTER_ENABLED===true,
  editEnabled=windowRef?.TEAMHUB_COMPANY_STAFF_EDITOR_ENABLED===true}={}){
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
  const editor=build("form");editor.hidden=true;
  const displayName=build("input"),jobTitle=build("input"),active=build("input"),save=build("button"),cancel=build("button");
  displayName.required=true;displayName.maxLength=jobTitle.maxLength=100;active.type="checkbox";
  save.type="submit";cancel.type="button";save.className=cancel.className="btn sec";
  const field=(input,ar,en)=>{const label=build("label");label.textContent=tr(ar,en)+" ";label.append(input);return label;};
  editor.append(field(displayName,"الاسم في الشركة","Workspace name"),field(jobTitle,"المسمى الوظيفي","Job title"),
    field(active,"نشط في الشركة","Active in this workspace"),save,cancel);
  panel.append(title,workspace,status,items,editor,refresh,previous,next);section.append(panel);
  let scope=null,rows=[],page=0,version=0,stopped=false,selected=null,saving=false;
  const visible=()=>!section.hidden&&!section.classList.contains("hidden")&&doc.body?.dataset?.preview!=="1";
  const live=ticket=>!stopped&&ticket===version&&visible()&&panel.open&&scope?.secure.isCurrent();
  function closeEditor(){
    selected=null;editor.reset();editor.hidden=true;save.disabled=cancel.disabled=false;
  }
  function clear(){
    version++;rows=[];page=0;saving=false;items.replaceChildren();closeEditor();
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
    save.textContent=tr("احفظ","Save changes");cancel.textContent=tr("إلغاء","Cancel");
    refresh.textContent=tr("حدّث القائمة","Refresh roster");
    next.textContent=tr("التالي","Next");previous.textContent=tr("السابق","Previous");
  }
  function render(){
    const range=rows.slice(page*PAGE,(page+1)*PAGE);
    items.replaceChildren(...range.map(row=>{
      const node=build("li");
      node.textContent=[row.name||tr("موظف","Employee"),row.code!==row.name?row.code:"",row.job,
        row.active?tr("نشط","Active"):tr("موقوف في الشركة","Suspended in workspace")].filter(Boolean).join(" · ");
      if(editEnabled===true&&row.revision){
        const edit=build("button");edit.type="button";edit.className="btn sec";
        edit.textContent=tr("تعديل","Edit");
        edit.setAttribute("aria-label",tr("تعديل ","Edit ")+(row.name||row.code||row.id));
        edit.onclick=()=>{
          if(saving||!live(version)||!rows.includes(row))return;
          selected=row;displayName.value=row.name;jobTitle.value=row.job;active.checked=row.active;
          editor.hidden=false;displayName.focus();
        };
        node.append(" ",edit);
      }
      return node;
    }));
    status.textContent=rows.length?tr(`${Math.min((page+1)*PAGE,rows.length)} من ${rows.length}`,
      `${Math.min((page+1)*PAGE,rows.length)} of ${rows.length} employees`):tr("مفيش موظفين في الشركة دي.","No employees in this workspace.");
    previous.hidden=page===0;next.hidden=(page+1)*PAGE>=rows.length;
  }
  async function verifiedSession(current,captured){
    const {data,error}=await supabase.auth.getSession();
    if(!current())return null;
    if(error||data?.session?.user?.id!==captured.userId||data.session.user.is_anonymous===true||
      typeof data.session.access_token!=="string"||!data.session.access_token)throw new Error("Verify the admin session.");
    return data.session.access_token;
  }
  async function load(notice=""){
    if(!live(version)||refresh.disabled||saving)return;
    clear();const ticket=version,captured=scope;
    refresh.disabled=true;status.textContent=tr("جارٍ تحميل الموظفين…","Loading staff…");
    const current=()=>live(ticket)&&scope===captured;
    try{
      const bearer=await verifiedSession(current,captured);
      if(!bearer||!current())return;
      const companyId=captured.secure.companyId;
      const {data,error}=await supabase.functions.invoke("company-member-admin-directory",{
        headers:{Authorization:"Bearer "+bearer},body:{company_id:companyId},
      });
      if(!current()||!await verifiedSession(current,captured)||!current())return;
      if(error||data?.success!==true||data.company_id!==companyId)throw new Error("Unable to verify the staff roster.");
      rows=projectStaffRoster(data.employees);render();
      if(notice)status.textContent=notice+" "+status.textContent;
    }catch{
      if(current())status.textContent=tr("مقدرناش نحمّل قائمة الشركة. جرّب تاني.","Could not load this workspace’s staff. Try again.");
    }finally{if(current())refresh.disabled=false;}
  }
  editor.addEventListener("submit",event=>{
    event.preventDefault();
    void saveMember();
  });
  cancel.onclick=()=>{if(!saving)closeEditor();};
  async function saveMember(){
    if(editEnabled!==true||saving||!selected||!live(version)||!rows.includes(selected))return;
    const row=selected,captured=scope,ticket=version;
    const inScope=()=>live(ticket)&&scope===captured;
    const editing=()=>inScope()&&selected===row;
    const name=displayName.value.trim(),job=jobTitle.value.trim(),state=active.checked;
    if(!name||name.length>100||job.length>100||!row.revision)return;
    if(name===row.name&&job===row.job&&state===row.active){closeEditor();return;}
    const nextState=state?tr("نشط","Active"):tr("موقوف داخل الشركة","Suspended in workspace");
    const details=[captured.name,row.name||row.code||row.id,name,job||tr("بدون مسمى","No job title"),nextState].join(" · ");
    if(!windowRef.confirm(tr("تأكيد تعديل: ","Confirm staff change: ")+details)||!editing())return;
    saving=true;refresh.disabled=save.disabled=cancel.disabled=true;
    status.textContent=tr("جارٍ حفظ التعديل…","Saving staff change…");
    try{
      const accessToken=await verifiedSession(editing,captured);
      if(!accessToken||!editing())return;
      await updateCompanyMemberProfile({supabase,contextProvider:provider,employeeId:row.id,displayName:name,jobTitle:job,
        active:state,expectedCompanyId:captured.secure.companyId,expectedRevision:row.revision,accessToken});
      if(!editing()||!await verifiedSession(editing,captured)||!editing())return;
      clear();
      await load(tr("تم حفظ التعديل.","Staff change saved."));
    }catch(error){
      if(!editing())return;
      clear();
      status.textContent=error?.code==="MEMBERSHIP_CHANGED"?
        tr("بيانات الموظف اتغيرت. حدّث القائمة قبل التعديل.","Staff record changed. Refresh the roster before editing again."):
        tr("مقدرناش نأكد الحفظ. حدّث القائمة قبل أي محاولة.","Could not confirm the save. Refresh the roster before trying again.");
    }finally{
      if(editing()){saving=false;refresh.disabled=save.disabled=cancel.disabled=false;}
    }
  }
  panel.addEventListener("toggle",()=>panel.open?void load():clear());
  refresh.addEventListener("click",()=>void load());
  previous.addEventListener("click",()=>{if(!saving&&live(version)&&!previous.hidden){closeEditor();page--;render();}});
  next.addEventListener("click",()=>{if(!saving&&live(version)&&!next.hidden){closeEditor();page++;render();}});
  windowRef.addEventListener("teamhub:company-context-change",sync);
  const observer=typeof windowRef.MutationObserver==="function"?new windowRef.MutationObserver(sync):null;
  observer?.observe(section,{attributes:true,attributeFilter:["hidden","class"]});
  if(doc.body)observer?.observe(doc.body,{attributes:true,attributeFilter:["data-preview"]});
  sync();
  return Object.freeze({destroy(){stopped=true;clear();observer?.disconnect();panel.remove();
    windowRef.removeEventListener("teamhub:company-context-change",sync);}});
}
