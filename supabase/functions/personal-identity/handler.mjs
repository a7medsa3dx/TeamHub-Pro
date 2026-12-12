import {readLimitedRequestBody} from "../_shared/read-limited-request-body.mjs";

const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Own account only. This result cannot grant company access.
 * @param {{enabled?: ()=>boolean, allowedOrigins?: string[], getAuthClient?: Function, getAccountClient?: Function}} dependencies
 */
export function buildPersonalIdentityHandler({enabled=()=>false,allowedOrigins=[],getAuthClient,getAccountClient}={}){
  const origins=new Set(allowedOrigins);
  return async request=>{
    const origin=request.headers.get("Origin");
    const allowed=origin===null||origins.has(origin);
    const headers={
      "Cache-Control":"private, no-store",
      "Vary":"Origin, Authorization",
      "X-Content-Type-Options":"nosniff",
      "Access-Control-Allow-Methods":"POST, OPTIONS",
      "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, x-supabase-api-version",
    };
    if(origin!==null&&allowed)headers["Access-Control-Allow-Origin"]=origin;
    const send=(body,status)=>new Response(JSON.stringify(body),{status,headers:{...headers,"Content-Type":"application/json"}});
    if(!allowed||!enabled())return send({code:"PERSONAL_IDENTITY_UNAVAILABLE"},403);
    if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
    if(request.method!=="POST")return send({code:"METHOD_NOT_ALLOWED"},405);
    const authorization=/^Bearer ([^\s,]+)$/.exec(request.headers.get("Authorization")??"");
    if(!authorization)return send({code:"AUTH_REQUIRED"},401);

    try{
      const raw=await readLimitedRequestBody(request,512);
      if(raw===null)return send({code:"REQUEST_TOO_LARGE"},413);
      if(raw!==""){
        const body=JSON.parse(raw);
        if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).length!==0)
          return send({code:"INVALID_REQUEST"},400);
      }
    }catch{return send({code:"INVALID_REQUEST"},400);}

    try{
      const jwt=authorization[1],auth=getAuthClient().auth;
      const {data,error}=await auth.getUser(jwt);
      const user=data?.user;
      if(error||typeof user?.id!=="string"||!UUID.test(user.id)||user.is_anonymous!==false)
        return send({code:"AUTH_REQUIRED"},401);
      if(typeof user.email!=="string"||!user.email.trim()||typeof user.email_confirmed_at!=="string"||
        !Number.isFinite(Date.parse(user.email_confirmed_at)))
        return send({code:"PERSONAL_IDENTITY_UNAVAILABLE"},403);

      if(user.factors?.some(factor=>factor.status==="verified")){
        const assurance=await auth.getClaims(jwt),claims=assurance.data?.claims;
        if(assurance.error||claims?.sub!==user.id||claims.aal!=="aal2")
          return send({code:"PERSONAL_IDENTITY_UNAVAILABLE"},403);
      }

      const result=await getAccountClient().from("profiles").select("id, active, account_status")
        .eq("id",user.id).maybeSingle();
      if(result.error)return send({code:"PERSONAL_IDENTITY_UNCONFIRMED"},503);
      const account=result.data;
      if(account?.id!==user.id||account.active!==true||account.account_status!=="active")
        return send({code:"PERSONAL_IDENTITY_UNAVAILABLE"},403);
      return send({success:true,identity:{userId:user.id,accountStatus:"active",emailVerified:true,anonymous:false}},200);
    }catch{return send({code:"PERSONAL_IDENTITY_UNCONFIRMED"},503);}
  };
}
