import {captureCompanyAttendanceScope} from "./company-attendance-client.mjs";

const MAX_PAGE=99,PAGE_SIZE=25;
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const textOrNull=value=>value===null||typeof value==="string";

export async function loadCompanyEmployeePendingAssignments({supabase,provider,employeeId,page=0}){
  if(!Number.isInteger(page)||page<0||page>MAX_PAGE)throw new Error("Invalid assignment page.");
  const scope=captureCompanyAttendanceScope(provider,employeeId);
  const snapshot=provider.getSnapshot(),active=snapshot.company?.active;
  if(snapshot.authStatus!=="authenticated"||active?.actor?.user_id!==scope.employeeId||
    active.actor.company_id!==scope.companyId||active.company?.id!==scope.companyId){
    throw new Error("Confirm an active employee workspace.");
  }
  const {data,error}=await supabase.rpc("list_company_employee_pending_assignments",{p_company_id:scope.companyId,p_page:page});
  if(!scope.isCurrent())return null;
  if(error)throw error;
  const seen=new Set();
  if(!Array.isArray(data)||data.length>PAGE_SIZE+1||data.some(row=>{
    if(row?.company_id!==scope.companyId||row.assigned_to!==scope.employeeId||
      typeof row.id!=="string"||!UUID.test(row.id)||seen.has(row.id)||
      !textOrNull(row.phone)||!textOrNull(row.whatsapp_username)||
      typeof row.assigned_at!=="string"||!Number.isFinite(Date.parse(row.assigned_at)))return true;
    seen.add(row.id);return false;
  }))throw new Error("Assignments do not match the employee workspace.");
  return {items:data.slice(0,PAGE_SIZE).map(({id,phone,whatsapp_username,assigned_at})=>({id,phone,whatsapp_username,assigned_at})),
    page,hasNext:data.length>PAGE_SIZE&&page<MAX_PAGE,isCurrent:scope.isCurrent};
}

/** Lazily render read-only pending assignments in the exact selected workspace. */
export function mountEmployeePendingAssignments({root,add,text,provider,supabase,employeeId,isCurrent}){
  const panel=add(root,"details");
  add(panel,"summary",text("تكليفات العملاء المعلّقة","Pending customer assignments"));
  const items=add(panel,"div");
  let request=0;
  async function load(page){
    if(!panel.open||!isCurrent())return;
    const generation=++request;
    items.replaceChildren();
    const status=add(items,"p",text("جارٍ تحميل التكليفات…","Loading assignments…"));
    status.setAttribute("role","status");
    const isLatest=()=>panel.open&&isCurrent()&&generation===request;
    try{
      const result=await loadCompanyEmployeePendingAssignments({supabase,provider,employeeId,page});
      if(!isLatest()||!result?.isCurrent())return;
      status.textContent=result.items.length?
        text("عرض فقط. الرد على التكليفات لسه مش متاح.","Read only. Assignment responses are not available yet.") :
        text("مفيش تكليفات معلّقة للعرض.","No pending assignments to show.");
      if(result.items.length){
        const list=add(items,"ul");
        for(const row of result.items){
          const label=[row.phone,row.whatsapp_username].filter(Boolean).join(" · ");
          add(list,"li",label||"—").setAttribute("dir","auto");
        }
      }
      const controls=add(items,"div");controls.className="row";
      const button=(copy,nextPage)=>{
        const b=add(controls,"button",copy);b.type="button";b.className="btn sec";
        b.addEventListener("click",()=>{if(isLatest()&&result.isCurrent())return load(nextPage);});
      };
      if(page>0)button(text("السابق","Previous"),page-1);
      if(result.hasNext)button(text("التالي","Next"),page+1);
      button(text("تحديث التكليفات","Refresh assignments"),page);
    }catch{
      if(isLatest())status.textContent=text("تعذر عرض التكليفات. اقفل القائمة وافتحها للمحاولة تاني.",
        "Could not load assignments. Close and reopen the list to retry.");
    }
  }
  panel.addEventListener("toggle",()=>{
    if(panel.open)return load(0);
    ++request;items.replaceChildren();
  });
}
