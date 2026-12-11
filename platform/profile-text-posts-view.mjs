import {createProfileTextPostsClient} from "./profile-text-posts-client.mjs";

export function mountProfileTextPostsView({root,supabase,sessionUserId,documentRef=globalThis.document,locale="ar"}={}) {
  const client=createProfileTextPostsClient({supabase,sessionUserId});
  const tr=(ar,en)=>locale==="en"?en:ar;
  const element=(tag,text)=>{
    const node=documentRef.createElement(tag);
    if(text!==undefined)node.textContent=text;
    return node;
  };
  const details=element("details"),summary=element("summary",tr("منشوراتي","My posts"));
  const status=element("p"),items=element("div"),form=element("form"),input=element("textarea");
  const label=element("label",tr("مسودة نصية خاصة","Private text draft")),save=element("button",tr("حفظ كمسودة خاصة","Save private draft"));
  const back=element("button",tr("السابق","Previous")),next=element("button",tr("التالي","Next"));
  const refresh=element("button",tr("تحديث القائمة","Refresh list"));
  status.setAttribute("role","status");
  input.rows=4;input.maxLength=6000;input.required=true;
  label.append(input);form.append(label,save);form.hidden=true;
  save.type="submit";back.type=next.type=refresh.type="button";back.hidden=next.hidden=true;
  details.append(summary,status,form,items,back,next,refresh);root.replaceChildren(details);
  let started=false,ready=false,busy=false,destroyed=false,currentPage=0;
  function setBusy(value){
    busy=value;input.disabled=save.disabled=refresh.disabled=back.disabled=next.disabled=value;
  }
  function render({posts,page,hasNext}){
    currentPage=page;back.hidden=page===0;next.hidden=!hasNext;
    items.replaceChildren();
    if(!posts.length)items.append(element("p",tr("مفيش منشورات في الصفحة دي.","No posts on this page.")));
    for(const post of posts){
      const card=element("article"),body=element("p",post.body);
      body.setAttribute("dir","auto");body.style.whiteSpace="pre-wrap";
      const state=post.visibility==="private"?tr("خاص","Private"):tr("عام","Public");
      card.append(element("small",state),body);items.append(card);
    }
  }
  async function load(page=0,announce=""){
    if(destroyed||busy||(!details.open&&!announce))return;
    started=true;setBusy(true);status.textContent=tr("جارٍ تحميل منشوراتك…","Loading your posts…");
    try{
      const data=await client.list(page);
      if(destroyed)return;
      render(data);ready=true;form.hidden=false;status.textContent=announce;
    }catch{
      if(!destroyed)status.textContent=announce ?
        tr("اتحفظت المسودة، لكن القائمة ما اتحدّثتش. اضغط تحديث.","Draft saved, but the list did not refresh. Try refreshing.") :
        tr("منشوراتك مش متاحة دلوقتي. جرّب تحديث القائمة.","Your posts are unavailable right now. Try refreshing.");
    }finally{if(!destroyed)setBusy(false);}
  }
  details.addEventListener("toggle",()=>{if(!started&&details.open)return load();});
  back.addEventListener("click",()=>load(currentPage-1));
  next.addEventListener("click",()=>load(currentPage+1));
  refresh.addEventListener("click",()=>load(currentPage));
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    if(!ready||busy||destroyed||!details.open)return;
    const text=input.value.trim();
    if(!text||[...text].length>3000){
      status.textContent=tr("اكتب نص لحد ٣٠٠٠ حرف.","Write a draft of up to 3,000 characters.");return;
    }
    setBusy(true);status.textContent=tr("جارٍ حفظ المسودة…","Saving your draft…");
    try{
      await client.createPrivate(text);
      if(destroyed)return;
      input.value="";
      status.textContent=tr("اتحفظت المسودة الخاصة.","Private draft saved.");
    }catch{
      if(!destroyed)status.textContent=tr("ما قدرتش أتأكد إن المسودة اتحفظت. حدّث القائمة قبل ما تحاول تاني.",
        "Could not confirm the draft was saved. Refresh the list before trying again.");
      return;
    }finally{if(!destroyed)setBusy(false);}
    if(!destroyed)await load(0,tr("اتحفظت المسودة الخاصة.","Private draft saved."));
  });
  return Object.freeze({destroy(){destroyed=true;input.value="";root.replaceChildren();}});
}
