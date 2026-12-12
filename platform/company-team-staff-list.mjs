import {captureCompanyAdminScope} from "./company-attendance-report-client.mjs";

const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isId=value=>typeof value==="string"&&UUID.test(value);
const PAGE=25, MAX_PAGE=999;

export async function loadCompanyTeamStaff({provider,supabase,companyId,teamId,page=0,current=()=>true}){
  const scope=captureCompanyAdminScope(provider), snap=provider.getSnapshot(), expectedUser=snap.userId;
  const active=snap.company.active;
  if(!isId(teamId)||scope.companyId!==companyId||!Number.isInteger(page)||page<0||page>MAX_PAGE||
     snap.authStatus!=="authenticated"||active.ok!==true||active.company?.id!==companyId||
     active.actor?.company_id!==companyId||active.actor.user_id!==expectedUser||active.actor.role!==snap.gate.role)
    throw new Error("Verify the selected company and team.");
  const still=()=>current()&&scope.isCurrent()&&provider.getSnapshot().authStatus==="authenticated";
  const session=async()=>{
    if(!still())return null;
    const {data,error}=await supabase.auth.getSession();
    if(!still())return null;
    const s=data?.session;
    if(error||s?.user?.id!==expectedUser||s.user.is_anonymous===true||
       typeof s.access_token!=="string"||!s.access_token.trim())throw new Error("Verify the company session.");
    return s.access_token;
  };
  if(!await session()||!still())return null;
  const offset=page*PAGE;
  const {data,error}=await supabase.from("company_team_memberships").select("company_id,team_id,user_id")
    .eq("company_id",companyId).eq("team_id",teamId).eq("status","active").eq("team_role","member")
    .order("user_id",{ascending:true}).range(offset,offset+PAGE);
  if(!still())return null;
  if(error||!Array.isArray(data)||data.length>PAGE+1)throw new Error("Could not confirm the team assignments.");
  const seen=new Set();
  for(const row of data){
    if(row?.company_id!==companyId||row.team_id!==teamId||!isId(row.user_id)||seen.has(row.user_id))
      throw new Error("Team assignments do not match the selected company and team.");
    seen.add(row.user_id);
  }
  const result=names=>Object.freeze({names:Object.freeze(names),page,hasNext:data.length>PAGE&&page<MAX_PAGE,isCurrent:still});
  const bearer=await session();
  if(!bearer||!still())return null;
  if(!data.length)return result([]);
  // Use the existing admin-gated directory. Render only assigned active staff names, not the directory itself.
  const reply=await supabase.functions.invoke("company-member-admin-directory",{
    headers:{Authorization:"Bearer "+bearer},body:{company_id:companyId},
  });
  if(!still()||!await session()||!still())return null;
  if(reply.error||reply.data?.success!==true||reply.data.company_id!==companyId||!Array.isArray(reply.data.employees))
    throw new Error("Could not confirm the company directory.");
  const names=new Map(), assigned=new Set(data.slice(0,PAGE).map(row=>row.user_id));
  for(const row of reply.data.employees){
    if(!assigned.has(row?.id))continue;
    if(names.has(row.id)||typeof row.active!=="boolean"||
       (row.full_name!==null&&(typeof row.full_name!=="string"||row.full_name.length>120)))
      throw new Error("Invalid authorized directory row.");
    names.set(row.id,row.active?row.full_name?.trim()||null:null);
  }
  return result([...assigned].map(userId=>names.get(userId)).filter(Boolean));
}

export function bindCompanyTeamStaff({details,provider,supabase,team,current,tr,assignmentEnabled=()=>false}){
  const {company_id:companyId,id:teamId}=team;
  const box=details.querySelector("[data-team-staff-result]");
  let ticket=0;
  const button=(label,listener)=>{
    const node=box.ownerDocument.createElement("button");
    node.type="button";node.className="btn sec";node.textContent=label;node.onclick=listener;box.append(node);
  };
  async function load(page=0){
    const revision=++ticket, visible=()=>revision===ticket&&details.isConnected&&details.open&&current();
    if(!visible())return;
    box.textContent=tr("جارٍ تحميل أعضاء الفريق…","Loading team staff…");
    try{
      const roster=await loadCompanyTeamStaff({provider,supabase,companyId,teamId,page,current:visible});
      if(!roster?.isCurrent()||!visible())return;
      box.replaceChildren();
      if(roster.names.length){
        const list=box.ownerDocument.createElement("ul");
        for(const name of roster.names){
          const li=box.ownerDocument.createElement("li");li.textContent=name;li.dir="auto";list.append(li);
        }
        box.append(list);
      }else box.textContent=tr("مفيش أسماء موظفين نشطين متاحة في الصفحة دي.","No active staff names are available on this page.");
      if(page>0)button(tr("الأعضاء السابقين","Previous staff"),()=>{if(visible())void load(page-1);});
      if(roster.hasNext)button(tr("الأعضاء التاليين","Next staff"),()=>{if(visible())void load(page+1);});
    }catch{
      if(!visible())return;
      box.textContent=tr("تعذّر تحميل أعضاء الفريق.","Could not load team staff.");
      button(tr("حاول تاني","Try again"),()=>{if(visible())void load(page);});
    }
  }
  let assignmentHost=null;
  if(assignmentEnabled()){
    assignmentHost=details.ownerDocument.createElement("div");details.append(assignmentHost);
    void import("./company-team-member-assignment.mjs").then(({mountCompanyTeamMemberAssignment})=>{
      const visible=()=>current()&&assignmentEnabled()&&assignmentHost.isConnected;
      if(!visible())return;
      mountCompanyTeamMemberAssignment({host:assignmentHost,provider,supabase,team,current:visible,
        canSubmit:()=>details.open,refreshRoster:()=>load(),tr});
    }).catch(()=>{
      if(current()&&assignmentEnabled()&&assignmentHost.isConnected)
        assignmentHost.textContent=tr("إسناد الموظفين مش متاح دلوقتي.","Staff assignment is unavailable right now.");
    });
  }
  details.ontoggle=()=>{
    if(details.open)void load();
    else {++ticket;box.replaceChildren();assignmentHost?.querySelector("details")?.removeAttribute("open");}
  };
}
