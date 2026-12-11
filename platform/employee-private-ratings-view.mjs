import {captureReceivedRatingScope,loadReceivedCompanyRatings} from "./company-private-employee-ratings-client.mjs";

export function installEmployeePrivateRatings({
  windowRef=globalThis.window,provider,supabase,
  enabled=windowRef?.TEAMHUB_PRIVATE_EMPLOYEE_RATINGS_ENABLED===true,
}={}){
  if(enabled!==true||provider?.enabled!==true)return null;
  const doc=windowRef?.document,account=doc?.querySelector('#employeeDashboardSection .emp-tab[data-tab="account"]');
  if(!account||!doc?.createElement)return null;
  const translate=(ar,en)=>(windowRef.getAppLocale?.()??doc.documentElement?.lang)==="en"?en:ar;
  const el=(tag,copy)=>{
    const node=doc.createElement(tag);
    if(copy!==undefined)node.textContent=copy;
    return node;
  };
  const panel=el("details"),title=el("summary"),workspace=el("p"),status=el("p"),list=el("div");
  const back=el("button"),next=el("button"),refresh=el("button");
  panel.className="card";panel.setAttribute("data-employee-private-ratings","");
  status.setAttribute("role","status");
  for(const button of [back,next,refresh]){button.type="button";button.className="btn sec";}
  panel.append(title,workspace,status,list,back,next,refresh);account.append(panel);

  let destroyed=false,revision=0,busy=false,page=0,scope=null;
  const accountOpen=()=>account.classList.contains("on")&&doc.body?.dataset?.preview!=="1";
  const current=ticket=>!destroyed&&ticket===revision&&panel.open&&accountOpen()&&scope?.isCurrent();
  const reset=()=>{
    ++revision;busy=false;page=0;list.replaceChildren();status.textContent="";
    back.hidden=next.hidden=refresh.hidden=true;back.disabled=next.disabled=refresh.disabled=false;
  };
  function sync(){
    if(destroyed)return;
    let nextScope=null;
    if(accountOpen()){
      try{nextScope=captureReceivedRatingScope(provider,windowRef.APP?.profile?.id);}catch{ /* Closed until ready. */ }
    }
    const same=scope?.isCurrent()&&nextScope&&scope.companyId===nextScope.companyId&&scope.employeeId===nextScope.employeeId;
    if(!same){panel.open=false;reset();}
    scope=nextScope;panel.hidden=!scope;
    title.textContent=translate("تقييماتي الخاصة","My private ratings");
    workspace.textContent=scope?translate("الشركة: ","Workspace: ")+scope.companyName:"";
    back.textContent=translate("السابق","Previous");
    next.textContent=translate("التالي","Next");
    refresh.textContent=translate("تحديث التقييمات","Refresh ratings");
  }
  async function load(target){
    if(busy||!current(revision))return;
    const ticket=++revision;busy=true;
    back.disabled=next.disabled=refresh.disabled=true;
    list.replaceChildren();status.textContent=translate("جارٍ تحميل تقييماتك…","Loading your ratings…");
    try{
      const ratings=await loadReceivedCompanyRatings({supabase,scope,page:target});
      if(!current(ticket)||!ratings)return;
      page=ratings.page;back.hidden=page===0;next.hidden=!ratings.hasNext;refresh.hidden=false;
      for(const item of ratings.items){
        const card=el("article"),score=el("strong",translate("التقييم: ","Rating: ")+item.score+" / 5");
        const feedback=el("p",item.feedback??"");
        feedback.setAttribute("dir","auto");feedback.style.whiteSpace="pre-wrap";
        card.append(score,feedback);list.append(card);
      }
      status.textContent=ratings.items.length?"":translate("مفيش تقييمات خاصة هنا.","No private ratings here.");
    }catch{
      if(!current(ticket))return;
      back.hidden=next.hidden=true;refresh.hidden=false;
      status.textContent=translate("تعذر تحميل التقييمات. جرّب التحديث.","Could not load ratings. Try refreshing.");
    }finally{
      if(ticket===revision){busy=false;back.disabled=next.disabled=refresh.disabled=false;}
    }
  }
  panel.addEventListener("toggle",()=>{if(panel.open)return load(0);reset();});
  back.addEventListener("click",()=>{if(!back.hidden)return load(page-1);});
  next.addEventListener("click",()=>{if(!next.hidden)return load(page+1);});
  refresh.addEventListener("click",()=>{if(!refresh.hidden)return load(page);});
  windowRef.addEventListener("teamhub:company-context-change",sync);
  const observer=typeof windowRef.MutationObserver==="function"?new windowRef.MutationObserver(sync):null;
  observer?.observe(account,{attributes:true,attributeFilter:["class"]});
  if(doc.body)observer?.observe(doc.body,{attributes:true,attributeFilter:["data-preview"]});
  if(doc.documentElement)observer?.observe(doc.documentElement,{attributes:true,attributeFilter:["lang"]});
  sync();
  return Object.freeze({destroy(){
    destroyed=true;reset();scope=null;panel.remove();observer?.disconnect();
    windowRef.removeEventListener("teamhub:company-context-change",sync);
  }});
}
