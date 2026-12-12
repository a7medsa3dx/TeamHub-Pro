import {captureCompanyAdminScope} from "./company-attendance-report-client.mjs";

const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const id=value=>typeof value==="string"&&UUID.test(value);
export function isReportExemptionDate(date,today){
  if(typeof date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<"0001-01-01"||date>today)return false;
  const parsed=new Date(date+"T00:00:00Z");
  return Number.isFinite(+parsed)&&parsed.toISOString().slice(0,10)===date;
}

export function mountCompanyReportExemption({host,dateControl,today,provider,supabase,current,enabled,refresh,tr}){
  if(!enabled()||!current())return;
  let scope;
  try{scope=captureCompanyAdminScope(provider);}catch{return;}
  const initial=provider.getSnapshot(), active=initial.company.active, user=initial.userId, company=scope.companyId;
  if(initial.authStatus!=="authenticated"||active.ok!==true||active.company?.id!==company||!active.company.name||
    active.actor?.user_id!==user||active.actor.company_id!==company||active.actor.role!==initial.gate.role)return;
  const doc=host.ownerDocument, make=(tag,txt)=>{
    const el=doc.createElement(tag);if(txt)el.textContent=txt;return el;
  };
  const panel=make("details"), status=make("p"), form=make("form"), label=make("label",tr("الموظف","Employee")),
    staff=make("select"), save=make("button",tr("إعفاء من التقرير","Exempt from report"));
  panel.append(make("summary",tr("إعفاء موظف من التقرير","Exempt an employee from reporting")),status,form);
  status.setAttribute("role","status");
  staff.id="companyReportExemptionEmployee";label.htmlFor=staff.id;
  staff.required=true;save.type="submit";save.className="btn";
  form.append(label,staff,save);host.append(panel);
  let generation=0, rosterTicket=0, roster=new Map(), pending=false;
  const blocked=new Set();
  const still=()=>enabled()&&current()&&panel.isConnected&&scope.isCurrent()&&
    provider.getSnapshot().authStatus==="authenticated";
  const session=async()=>{
    if(!still())return null;
    const {data,error}=await supabase.auth.getSession();
    if(!still())return null;
    const s=data?.session;
    if(error||s?.user?.id!==user||s.user.is_anonymous===true||typeof s.access_token!=="string"||!s.access_token.trim())
      throw new Error("Verify the signed-in administrator.");
    return s.access_token;
  };
  const tell=(ar,en)=>{status.textContent=tr(ar,en);};
  const update=()=>{
    const valid=still()&&panel.open&&!pending&&isReportExemptionDate(dateControl.value,today);
    staff.disabled=!valid||!roster.size;
    save.disabled=!valid||!roster.has(staff.value)||blocked.has(dateControl.value+"|"+staff.value);
  };
  const blank=()=>{
    const opt=make("option",tr("اختار موظف","Choose an employee"));opt.value="";staff.replaceChildren(opt);roster=new Map();update();
  };
  blank();
  staff.onchange=update;
  dateControl.addEventListener("change",()=>{++generation;status.textContent="";update();});
  panel.ontoggle=async()=>{
    const ticket=++rosterTicket, opened=()=>panel.open&&still()&&rosterTicket===ticket;
    if(!panel.open){blank();return;}
    if(pending||!still())return;
    blank();tell("جارٍ تحميل الموظفين النشطين…","Loading active staff…");
    try{
      const token=await session();if(!token||!opened())return;
      const {data,error}=await supabase.functions.invoke("company-member-admin-directory",{
        body:{company_id:company},headers:{Authorization:"Bearer "+token},
      });
      if(!opened()||!await session()||!opened())return;
      if(error||data?.success!==true||data.company_id!==company||!Array.isArray(data.employees))
        throw new Error("Could not verify the company directory.");
      const seen=new Set(), rows=[], count=new Map();
      for(const row of data.employees){
        if(!id(row?.id)||seen.has(row.id)||typeof row.active!=="boolean")throw new Error("Invalid staff record.");
        seen.add(row.id);
        if(!row.active||row.id===user)continue;
        const name=typeof row.full_name==="string"&&row.full_name.length<=120?row.full_name.trim():"";
        const code=typeof row.employee_code==="string"&&/^[A-Za-z0-9_-]{1,32}$/.test(row.employee_code)?row.employee_code:"";
        if(!name)continue;
        const copy=[name,code].filter(Boolean).join(" · "),key=copy.normalize("NFKC").toLowerCase();
        rows.push({id:row.id,copy,key});count.set(key,(count.get(key)??0)+1);
      }
      for(const row of rows){
        if(count.get(row.key)!==1)continue;
        const opt=make("option",row.copy);opt.value=row.id;staff.append(opt);roster.set(row.id,row.copy);
      }
      if(!roster.size)tell("مفيش موظفين نشطين متاحين للاختيار.","No active staff are available.");else status.textContent="";
      update();
    }catch{
      if(opened())tell("تعذّر تحميل الموظفين. اقفل وافتح القائمة عشان تحاول تاني.","Could not load staff. Close and reopen the panel to retry.");
    }
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    const date=dateControl.value, employee=staff.value, display=roster.get(employee), key=date+"|"+employee, revision=generation;
    const same=()=>still()&&generation===revision&&dateControl.value===date;
    if(pending||!same()||!panel.open||!display||blocked.has(key)||!isReportExemptionDate(date,today))return;
    if(!doc.defaultView.confirm(tr("تأكيد إعفاء الموظف من تقرير اليوم المحدد؟ ","Exempt this employee from reporting on the selected date? ")+
      [active.company.name,display,date].join(" · ")))return;
    if(!same()||!panel.open)return;
    pending=true;update();
    tell("جارٍ حفظ الإعفاء…","Saving exemption…");
    let sent=false;
    try{
      if(!await session()||!same())return;
      sent=true;
      const result=await supabase.rpc("write_company_report_control",{
        p_company_id:company,p_employee_id:employee,p_report_date:date,p_action:"exempt",p_deadline_at:null,
      });
      if(!same()||!await session()||!same())return;
      if(result.error||typeof result.data!=="boolean")throw new Error("Could not confirm the exemption.");
      tell(result.data?"تم تسجيل الإعفاء.":"الإعفاء لليوم ده متسجّل بالفعل.",
        result.data?"Exemption recorded.":"An exemption is already recorded for this date.");
      void refresh();
    }catch{
      if(!same())return;
      if(sent){
        blocked.add(key);
        tell("الحفظ ما اتأكدش. راجع إعفاءات اليوم قبل ما تحاول تاني.","Save was not confirmed. Check this date’s exemptions before retrying.");
        void refresh();
      }else tell("تعذّر التحقق من تسجيل الدخول.","Could not verify sign-in.");
    }finally{
      pending=false;
      if(still())update();
    }
  };
}
