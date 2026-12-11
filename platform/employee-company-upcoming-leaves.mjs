import {captureCompanyAttendanceScope} from "./company-attendance-client.mjs";

const LIMIT=25;
const leaveLabels={
  weekly_day_off:["إجازة أسبوعية","Weekly day off"],
  annual_leave:["إجازة سنوية","Annual leave"],
  public_holiday:["إجازة رسمية","Public holiday"],
};
function isDate(value){
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(value+"T00:00:00Z");
  return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===value;
}
function cairoToday(){
  const values=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Cairo",
    year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts().map(({type,value})=>[type,value]));
  return [values.year,values.month,values.day].join("-");
}
export function captureUpcomingLeaveScope(provider,employeeId){
  const scope=captureCompanyAttendanceScope(provider,employeeId);
  const snapshot=provider.getSnapshot(),active=snapshot.company?.active;
  if(snapshot.authStatus!=="authenticated"||active?.actor?.user_id!==employeeId||
    active.actor.company_id!==scope.companyId||active.company?.id!==scope.companyId)
    throw new Error("Verify employee and selected company before reading leave.");
  return Object.freeze({...scope,isCurrent:()=>scope.isCurrent()&&provider.getSnapshot().authStatus==="authenticated"});
}
export async function loadCompanyUpcomingLeaves({supabase,scope,day,beforeRead=()=>true}){
  if(!isDate(day))throw new Error("Invalid leave date.");
  const current=()=>beforeRead()&&scope.isCurrent();
  async function sessionMatches(){
    if(!current())return false;
    const {data,error}=await supabase.auth.getSession();
    if(!current())return false;
    if(error||data?.session?.user?.id!==scope.employeeId||data.session.user.is_anonymous===true||
      typeof data.session.access_token!=="string"||!data.session.access_token)throw new Error("Verify employee leave session.");
    return true;
  }
  if(!await sessionMatches()||!current())return null;
  const {data,error}=await supabase.from("employee_days_off")
    .select("company_id,employee_id,leave_date,leave_type")
    .eq("company_id",scope.companyId).eq("employee_id",scope.employeeId).gte("leave_date",day)
    .order("leave_date",{ascending:true}).limit(LIMIT+1);
  if(!await sessionMatches()||!current())return null;
  if(error)throw error;
  if(!Array.isArray(data)||data.length>LIMIT+1)throw new Error("Unexpected leave rows.");
  let previous=day;
  const dates=new Set();
  for(const row of data){
    if(row?.company_id!==scope.companyId||row.employee_id!==scope.employeeId||!isDate(row.leave_date)||
      row.leave_date<previous||dates.has(row.leave_date))throw new Error("Leave row does not match current workspace.");
    dates.add(row.leave_date);previous=row.leave_date;
  }
  return {items:data.slice(0,LIMIT).map(row=>({date:row.leave_date,
    type:Object.hasOwn(leaveLabels,row.leave_type)?row.leave_type:null})),hasMore:data.length>LIMIT};
}

export function installEmployeeCompanyUpcomingLeaves({windowRef=globalThis.window,provider,supabase}={}){
  if(provider?.enabled!==true)return null;
  const doc=windowRef?.document,section=doc?.getElementById("employeeDashboardSection");
  const tab=section?.querySelector('.emp-tab[data-tab="today"]'),host=doc?.getElementById("employeeLeavesList");
  if(!tab||!host||!doc.createElement)return null;
  let revision=0,stopped=false;
  const text=(ar,en)=>(windowRef.getAppLocale?.()??doc.documentElement?.lang)==="en"?en:ar;
  const visible=()=>!section.classList.contains("hidden")&&tab.classList.contains("on")&&doc.body?.dataset?.preview!=="1";
  async function render(){
    if(stopped)return;
    const ticket=++revision;
    const employeeId=windowRef.APP?.profile?.id;
    host.replaceChildren();
    if(!visible()||!employeeId||provider.getSnapshot()?.authStatus!=="authenticated")return;
    let scope;
    try{scope=captureUpcomingLeaveScope(provider,employeeId);}catch{
      host.textContent=text("اختار الشركة عشان تشوف إجازاتك.","Select a workspace to see your upcoming leave.");
      return;
    }
    const current=()=>!stopped&&ticket===revision&&visible()&&windowRef.APP?.profile?.id===employeeId&&scope.isCurrent();
    host.textContent=text("جارٍ تحميل إجازاتك…","Loading your upcoming leave…");
    try{
      const result=await loadCompanyUpcomingLeaves({supabase,scope,day:cairoToday(),beforeRead:current});
      if(!current()||!result)return;
      host.replaceChildren();
      if(!result.items.length){host.textContent=text("مفيش إجازات قادمة في الشركة دي.","No upcoming leave in this workspace.");return;}
      const list=doc.createElement("ul");
      for(const item of result.items){
        const line=doc.createElement("li"),labels=leaveLabels[item.type]??["إجازة معتمدة","Approved leave"];
        line.textContent=item.date+" · "+text(...labels);
        list.append(line);
      }
      host.append(list);
      if(result.hasMore){
        const notice=doc.createElement("p");
        notice.textContent=text("ظاهر أول ٢٥ يوم إجازة جايين.","Showing the next 25 approved leave days.");host.append(notice);
      }
    }catch{
      if(current())host.textContent=text("تعذر تحميل إجازات الشركة دي.","Could not load upcoming leave for this workspace.");
    }
  }
  const observer=typeof windowRef.MutationObserver==="function"?new windowRef.MutationObserver(render):null;
  observer?.observe(section,{attributes:true,attributeFilter:["class"]});
  observer?.observe(tab,{attributes:true,attributeFilter:["class"]});
  if(doc.body)observer?.observe(doc.body,{attributes:true,attributeFilter:["data-preview"]});
  if(doc.documentElement)observer?.observe(doc.documentElement,{attributes:true,attributeFilter:["lang"]});
  windowRef.addEventListener("teamhub:company-context-change",render);
  void render();
  return Object.freeze({destroy(){
    stopped=true;++revision;observer?.disconnect();host.replaceChildren();
    windowRef.removeEventListener("teamhub:company-context-change",render);
  }});
}
