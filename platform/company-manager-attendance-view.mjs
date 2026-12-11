import {captureCompanyAdminScope,loadCompanyAttendanceReport} from "./company-attendance-report-client.mjs";
import {loadCompanyMemberAdminRoster} from "./company-member-admin-directory-client.mjs";
import {resolveTenantDashboardRoute} from "./company-dashboard-entry.mjs";

const ID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PAGE=30;
const clean=(value,max)=>typeof value==="string"?value.trim().slice(0,max):"";
const cairoDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Cairo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const dateValid=value=>typeof value==="string"&&/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)&&
  Number.isFinite(Date.parse(value+"T00:00:00Z"))&&new Date(value+"T00:00:00Z").toISOString().slice(0,10)===value;

export function projectManagerCompanyAttendance({employees,records,daysOff}){
  const attendance=new Map(),leaves=new Set(),seen=new Set();
  for(const row of records){
    if(!ID.test(row?.employee_id??"")||attendance.has(row.employee_id))throw new Error("Invalid attendance record.");
    attendance.set(row.employee_id,row);
  }
  for(const row of daysOff){
    if(!ID.test(row?.employee_id??""))throw new Error("Invalid leave record.");
    leaves.add(row.employee_id);
  }
  return employees.flatMap(employee=>{
    if(!ID.test(employee?.id??"")||seen.has(employee.id)||typeof employee.active!=="boolean")throw new Error("Invalid staff record.");
    seen.add(employee.id);
    const record=attendance.get(employee.id),hours=value=>typeof value==="string"&&
      /^\d{4}-\d\d-\d\dT/.test(value)&&Number.isFinite(Date.parse(value))?value:null;
    const arrival=hours(record?.check_in),departure=hours(record?.check_out),
      rest=hours(record?.break_start),returned=hours(record?.break_end);
    const state=departure?"checked_out":rest&&!returned?"on_break":arrival?
      (record?.attendance_type==="offsite"?"offsite":"present"):leaves.has(employee.id)?"leave":"no_record";
    // Current workspace suspension must not erase attendance already recorded
    // for the selected date, or count suspended staff as missing today.
    if(!employee.active&&state==="no_record")return [];
    return [{name:clean(employee.full_name,120)||clean(employee.employee_code,32),state,arrival,departure,suspended:!employee.active,
      late:arrival&&Number.isInteger(record?.late_minutes)&&record.late_minutes>0?record.late_minutes:0}];
  });
}

export function installCompanyManagerAttendance({windowRef=globalThis.window,provider,supabase,
  enabled=windowRef?.TEAMHUB_COMPANY_MANAGER_ATTENDANCE_ENABLED===true}={}){
  if(enabled!==true||provider?.enabled!==true||!supabase?.auth?.getSession)return null;
  const doc=windowRef.document,section=doc?.getElementById("dashboardSection");
  if(!section)return null;
  const tr=(ar,en)=>(windowRef.getAppLocale?.()??doc.documentElement.lang)==="en"?en:ar;
  const build=(tag)=>doc.createElement(tag);
  const panel=build("details"),title=build("summary"),workspace=build("p"),status=build("p"),items=build("ul");
  const label=build("label"),date=build("input"),submit=build("button"),previous=build("button"),next=build("button");
  date.type="date";date.value=cairoDate();
  [submit,previous,next].forEach(button=>{button.type="button";button.className="btn sec";});
  label.append(tr("تاريخ الحضور ","Attendance date "),date);
  status.setAttribute("role","status");panel.className="card";panel.setAttribute("data-company-manager-attendance","");
  panel.append(title,workspace,label,submit,status,items,previous,next);section.append(panel);
  let scope=null,version=0,page=0,displayed=[],closed=false;
  const visible=()=>!section.hidden&&!section.classList.contains("hidden")&&doc.body?.dataset?.preview!=="1";
  function clear(){version++;page=0;displayed=[];items.replaceChildren();previous.hidden=next.hidden=true;status.textContent="";submit.disabled=false;}
  function sync(){
    if(closed)return;
    if(!visible()||!scope?.secure.isCurrent()){
      scope=null;panel.open=false;clear();date.value=cairoDate();
      if(visible()){
        const snapshot=provider.getSnapshot(),route=resolveTenantDashboardRoute(snapshot,snapshot.userId);
        if(route?.shell==="manager")try{scope={secure:captureCompanyAdminScope(provider),userId:snapshot.userId,
          name:clean(snapshot.company?.active?.company?.name,120)};}catch{ /* Keep closed. */ }
      }
    }
    panel.hidden=!scope||!visible();
    title.textContent=tr("تقرير الحضور اليومي","Daily attendance report");
    workspace.textContent=scope?tr("الشركة: ","Workspace: ")+scope.name:"";
    submit.textContent=tr("اعرض التقرير","Load report");previous.textContent=tr("السابق","Previous");next.textContent=tr("التالي","Next");
  }
  function render(){
    const labels={
      checked_out:tr("انصرف","Checked out"),on_break:tr("في راحة","On break"),offsite:tr("مأمورية","Offsite"),
      present:tr("حاضر","Present"),leave:tr("إجازة","Approved leave"),no_record:tr("بدون تسجيل","No record"),
    };
    const fmt=new Intl.DateTimeFormat(tr("ar-EG","en-GB"),{timeZone:"Africa/Cairo",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
    items.replaceChildren(...displayed.slice(page*PAGE,(page+1)*PAGE).map(row=>{
      const node=build("li");
      node.textContent=[row.name||tr("موظف","Employee"),labels[row.state],
        row.arrival?tr("دخول ","In ")+fmt.format(new Date(row.arrival)):"",
        row.departure?tr("انصراف ","Out ")+fmt.format(new Date(row.departure)):"",
        row.late?tr(`تأخير ${row.late} د`,`${row.late} min late`):"",
        row.suspended?tr("موقوف حاليًا في الشركة","Currently suspended in workspace"):""].filter(Boolean).join(" · ");
      return node;
    }));
    status.textContent=displayed.length?tr(`${displayed.length} موظف`,`${displayed.length} employees`):
      tr("مفيش موظفين لعرضهم في التاريخ ده.","No staff to show for this date.");
    previous.hidden=page===0;next.hidden=(page+1)*PAGE>=displayed.length;
  }
  async function load(){
    if(closed||!scope?.secure.isCurrent()||!visible()||!panel.open||submit.disabled||!dateValid(date.value))return;
    clear();const ticket=version,day=date.value,captured=scope;
    const current=()=>!closed&&ticket===version&&scope===captured&&captured.secure.isCurrent()&&panel.open&&visible()&&day===date.value;
    async function verifySession(){
      const {data,error}=await supabase.auth.getSession();
      if(!current())return false;
      if(error||data?.session?.user?.id!==captured.userId||data.session.user.is_anonymous===true)
        throw new Error("Manager session has changed.");
      return true;
    }
    submit.disabled=true;status.textContent=tr("جارٍ تحميل التقرير…","Loading report…");
    try{
      if(!await verifySession()||!current())return;
      const result=await loadCompanyAttendanceReport({supabase,contextProvider:provider,date:day,verifyRowScope:true,
        loadEmployeeChoices:()=>loadCompanyMemberAdminRoster({supabase,contextProvider:provider})});
      if(!current()||!result?.isCurrent()||!await verifySession()||!current())return;
      displayed=projectManagerCompanyAttendance(result);render();
    }catch{if(current())status.textContent=tr("مقدرناش نحمّل تقرير الشركة. جرّب تاني.","Could not load this workspace’s report. Try again.");}
    finally{if(current())submit.disabled=false;}
  }
  panel.addEventListener("toggle",()=>panel.open?void load():clear());
  submit.addEventListener("click",()=>void load());
  date.addEventListener("change",clear);
  previous.addEventListener("click",()=>{if(panel.open&&visible()&&scope?.secure.isCurrent()&&!previous.hidden){page--;render();}});
  next.addEventListener("click",()=>{if(panel.open&&visible()&&scope?.secure.isCurrent()&&!next.hidden){page++;render();}});
  const observer=typeof windowRef.MutationObserver==="function"?new windowRef.MutationObserver(sync):null;
  observer?.observe(section,{attributes:true,attributeFilter:["class","hidden"]});
  if(doc.body)observer?.observe(doc.body,{attributes:true,attributeFilter:["data-preview"]});
  windowRef.addEventListener("teamhub:company-context-change",sync);sync();
  return Object.freeze({destroy(){closed=true;clear();observer?.disconnect();panel.remove();
    windowRef.removeEventListener("teamhub:company-context-change",sync);}});
}
