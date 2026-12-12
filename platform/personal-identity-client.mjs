const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** No auto-mount, company context, session mutation, credentials storage or fallback. */
export async function loadVerifiedPersonalIdentity({supabase,userId,enabled=false,isCurrent}={}){
  if(enabled!==true)return null;
  if(typeof userId!=="string"||!UUID.test(userId)||typeof isCurrent!=="function"||!isCurrent())return null;
  async function exactSession(){
    if(!isCurrent())return null;
    const {data,error}=await supabase.auth.getSession();
    const session=data?.session;
    if(!isCurrent()||error||session?.user?.id!==userId||session.user.is_anonymous===true||
      typeof session.access_token!=="string"||!session.access_token)return null;
    return session.access_token;
  }
  const token=await exactSession();
  if(!token||!isCurrent())return null;
  const {data,error}=await supabase.functions.invoke("personal-identity",{
    body:{},headers:{Authorization:"Bearer "+token},
  });
  if(!isCurrent()||await exactSession()!==token||!isCurrent())return null;
  const i=data?.identity;
  if(error||data?.success!==true||i?.userId!==userId||i.accountStatus!=="active"||i.emailVerified!==true||
    i.anonymous!==false||Object.keys(i).length!==4)return null;
  return Object.freeze({userId,accountStatus:"active",emailVerified:true,anonymous:false});
}
