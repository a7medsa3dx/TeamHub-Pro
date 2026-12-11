const PNG = "image/png";
const MAX_BYTES = 5 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function createProfilePostImageUploader({supabase,sessionUserId}){
  async function session(){
    const {data,error}=await supabase.auth.getSession();
    const value=data?.session;
    if(error||value?.user?.id!==sessionUserId||!value.access_token)throw new Error("Profile post session changed");
    return value;
  }
  return async ({post,attempt,canStart})=>{
    if(post.visibility!=="private"||!UUID.test(post.id)||!UUID.test(attempt.id)||
      !Number.isInteger(attempt.slot)||attempt.slot<1||attempt.slot>4||!validPngFile(attempt.file)){
      throw new Error("Invalid profile post image upload");
    }
    const current=await session();
    if(!canStart())throw new Error("Profile post editor closed");
    const {data,error}=await supabase.functions.invoke("profile-post-images",{
      method:"POST",
      body:attempt.file,
      headers:{
        Authorization:"Bearer "+current.access_token,
        "Content-Type":PNG,
        "X-TeamHub-Post-Id":post.id,
        "X-TeamHub-Upload-Id":attempt.id,
        "X-TeamHub-Image-Slot":String(attempt.slot),
      },
    });
    await session();
    if(error)throw error;
    if(typeof data?.image_id!=="string"||!UUID.test(data.image_id)||
      data.ordinal!==attempt.slot||data.mime_type!==PNG)throw new Error("Invalid image upload receipt");
    return data.image_id;
  };
}

function validPngFile(file){
  return file?.type===PNG&&file.size>0&&file.size<=MAX_BYTES;
}

// A shared per-post map keeps in-flight and unconfirmed attempts stable across editor reopens.
export function mountProfilePostImageUpload({root,element,tr,post,attempts,upload,isCurrent}){
  const slotLabel=element("label",tr("مكان الصورة","Image slot")),slot=element("select");
  const label=element("label",tr("صورة PNG (لحد ٥ ميبيبايت)","PNG image (up to 5 MiB)"));
  const file=element("input"),preview=element("img"),status=element("p");
  const submit=element("button"),cancel=element("button",tr("إلغاء اختيار الصورة","Cancel image selection"));
  file.type="file";file.accept=PNG;submit.type=cancel.type="button";
  status.setAttribute("role","status");
  preview.alt=tr("معاينة الصورة المختارة","Selected image preview");
  preview.style.maxWidth="100%";preview.style.maxHeight="16rem";preview.style.objectFit="contain";
  for(let i=1;i<=4;i++){
    const option=element("option",String(i));
    option.value=String(i);slot.append(option);
  }
  slot.value=String([...attempts].find(([,attempt])=>!attempt.imageId)?.[0]??1);
  slotLabel.append(slot);label.append(file);
  root.replaceChildren(slotLabel,label,preview,status,submit,cancel);

  let selected=null,shownFile=null,previewUrl=null,destroyed=false,observed=null,message="";
  const current=()=>!destroyed&&isCurrent();
  const attemptAtSlot=()=>attempts.get(Number(slot.value));
  function setPreview(blob){
    if(shownFile===blob)return;
    if(previewUrl)URL.revokeObjectURL(previewUrl);
    shownFile=blob;previewUrl=blob?URL.createObjectURL(blob):null;
    preview.hidden=!previewUrl;
    if(previewUrl)preview.src=previewUrl;
    else preview.removeAttribute("src");
  }
  function render(){
    if(!current())return;
    const attempt=attemptAtSlot(),pending=attempt?.pending;
    setPreview(attempt?.file??selected);
    preview.hidden=!previewUrl;
    label.hidden=Boolean(attempt);
    slot.disabled=Boolean(pending);
    cancel.hidden=!selected;
    submit.disabled=Boolean(pending)||Boolean(attempt?.imageId)||!(attempt?.file||selected);
    submit.textContent=attempt?.file&&!pending?tr("إعادة محاولة الرفع","Retry upload"):tr("رفع الصورة","Upload image");
    status.textContent=pending?tr("جارٍ رفع الصورة…","Uploading image…"):
      attempt?.imageId?tr("اترفعت الصورة.","Image uploaded."):attempt?.error||message;
    if(pending&&pending!==observed){
      observed=pending;
      pending.then(render);
    }
  }
  function clearSelection(){
    selected=null;file.value="";message="";
  }
  file.addEventListener("change",()=>{
    if(!current()||attemptAtSlot())return;
    const choice=file.files?.[0];
    selected=validPngFile(choice)?choice:null;
    message=choice&&!selected?tr("اختار ملف PNG لحد ٥ ميبيبايت.","Choose a PNG file up to 5 MiB."):"";
    if(!selected)file.value="";
    render();
  });
  cancel.addEventListener("click",()=>{
    if(!current())return;
    clearSelection();render();file.focus?.();
  });
  slot.addEventListener("change",()=>{
    if(!current())return;
    clearSelection();render();
  });
  submit.addEventListener("click",()=>{
    if(!current())return;
    const ordinal=Number(slot.value);
    let attempt=attemptAtSlot();
    if(attempt?.pending||attempt?.imageId||(!attempt&&!selected))return;
    if(!attempt){
      attempt={id:crypto.randomUUID(),slot:ordinal,file:selected};
      attempts.set(ordinal,attempt);
      clearSelection();
    }
    attempt.pending=Promise.resolve().then(async()=>{
      try{
        attempt.imageId=await upload({post,attempt,canStart:current});
        attempt.file=null;
        attempt.error="";
      }catch(error){
        const statusCode=error?.context?.status;
        attempt.error=statusCode===409?
          tr("المكان أو الطلب متعارض. جرّب مكان تاني.","The image slot or request conflicts. Try another slot."):
          statusCode===429?tr("وصلت لحد الرفع. استنى وحاول تاني.","Upload limit reached. Wait and retry."):
          tr("ما قدرناش نأكد الرفع. حاول تاني بنفس الصورة.","Could not confirm the upload. Retry with the same image.");
      }finally{attempt.pending=null;}
    });
    render();
    return attempt.pending;
  });
  render();
  return Object.freeze({destroy(){destroyed=true;setPreview(null);root.replaceChildren();}});
}
