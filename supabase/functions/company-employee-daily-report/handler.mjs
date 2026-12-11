import {readLimitedRequestBody} from "../_shared/read-limited-request-body.mjs";
import {checkCompanyEmployeeReportCounts} from "../../../platform/company-employee-report-payload.mjs";
const ID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const id=value=>typeof value==="string"&&ID.test(value);
const fields=["company_id","report_date","campaign_id","total_messages","interested","no_reply","not_interested","with_them","notes"];
function validDate(value){
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith("0000-"))return false;
  const date=new Date(value+"T00:00:00Z");
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
/** @param {{enabled?: () => boolean,getUserClient?: Function,getServiceClient?: Function,allowedOrigins?: string[]}} options */
export function buildCompanyEmployeeDailyReportHandler({enabled=()=>false,getUserClient,getServiceClient,allowedOrigins=[]}={}){
 const origins=new Set(allowedOrigins);
 return async req=>{
   const origin=req.headers.get("Origin");
   const headers={"Cache-Control":"private, no-store","Vary":"Origin, Authorization",
     "Access-Control-Allow-Methods":"POST, OPTIONS","X-Content-Type-Options":"nosniff",
     "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, x-supabase-api-version"};
   if(origins.has(origin))headers["Access-Control-Allow-Origin"]=origin;
   const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{...headers,"Content-Type":"application/json"}});
   const err=(status,code)=>json({code},status);
   if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
   if(req.method!=="POST")return err(405,"METHOD_NOT_ALLOWED");
   if(!enabled()||(origin!==null&&!origins.has(origin)))return err(403,"REPORT_SUBMISSION_UNAVAILABLE");
   const auth=req.headers.get("Authorization")??"";
   if(!auth.startsWith("Bearer ")||!auth.slice(7).trim())return err(401,"SIGN_IN_REQUIRED");
   let data;
   try{
     const body=await readLimitedRequestBody(req,24576);
     if(body===null)return err(413,"REPORT_TOO_LARGE");
     data=JSON.parse(body);
   }catch{return err(400,"INVALID_REPORT");}
   if(!data||typeof data!=="object"||Array.isArray(data)||Object.keys(data).length!==fields.length||
     !fields.every(key=>Object.hasOwn(data,key))||!id(data.company_id)||!id(data.campaign_id)||!validDate(data.report_date)||
     (data.notes!==null&&(typeof data.notes!=="string"||[...data.notes].length>4000||data.notes.includes("\u0000"))))
     return err(400,"INVALID_REPORT");
   let counts;
   try{counts=checkCompanyEmployeeReportCounts(data);}catch{return err(400,"INVALID_REPORT");}
   if(counts.with_them!==0)return err(409,"LINKED_CUSTOMERS_REQUIRED");
   try{
     const checked=await getUserClient(auth).auth.getUser(auth.slice(7));
     const actor=checked.data?.user;
     if(checked.error||!id(actor?.id)||actor.is_anonymous===true)return err(401,"SIGN_IN_REQUIRED");
     const company=data.company_id.toLowerCase(),campaign=data.campaign_id.toLowerCase();
     const written=await getServiceClient().rpc("submit_employee_daily_report_initial",{
       p_actor:actor.id,p_company_id:company,p_expected_day:data.report_date,p_expected_campaign_id:campaign,
       p_total:counts.total_messages,p_interested:counts.interested,p_no_reply:counts.no_reply,p_not_interested:counts.not_interested,
       p_with_them:counts.with_them,p_notes:data.notes,
     });
     if(written.error?.code==="42501")return err(403,"REPORT_SUBMISSION_UNAVAILABLE");
     if(written.error?.code==="22023")return err(409,"REPORT_RELOAD_REQUIRED");
     if(written.error?.code==="PT409")return err(409,"REPORT_RELOAD_REQUIRED");
     const receipt=written.data?.[0];
     if(written.error||written.data?.length!==1||!id(receipt?.report_id)||receipt.company_id!==company||
       receipt.campaign_id!==campaign||receipt.report_date!==data.report_date)return err(500,"REPORT_UNCONFIRMED");
     return json({success:true,report_id:receipt.report_id,company_id:company,campaign_id:campaign,report_date:data.report_date},201);
   }catch{return err(500,"REPORT_UNCONFIRMED");}
 };
}
