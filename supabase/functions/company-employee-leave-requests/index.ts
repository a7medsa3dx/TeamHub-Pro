import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { buildCompanyEmployeeLeaveRequestsHandler } from "./handler.mjs";

function required(name: string): string {
  const value=Deno.env.get(name);
  if(!value)throw new Error("Company leave requests are not configured.");
  return value;
}
const auth={persistSession:false,autoRefreshToken:false};
const allowedOrigins=["https://teamhub-pro.pages.dev","https://el-lithy-group.pages.dev"];
const staged=Deno.env.get("TEAMHUB_STAGING_PREVIEW_ORIGIN");
if(staged&&/^https:\/\/(?:[a-z0-9-]+-)?(?:staging|stage|qa|preview)(?:-[a-z0-9-]+)?\.pages\.dev$/.test(staged)){
  allowedOrigins.push(staged);
}
Deno.serve(buildCompanyEmployeeLeaveRequestsHandler({
  enabled:()=>Deno.env.get("TENANT_EMPLOYEE_LEAVE_REQUESTS_ENABLED")==="true",
  allowedOrigins,
  getUserClient:(authorization:string)=>createClient(required("SUPABASE_URL"),required("SUPABASE_ANON_KEY"),
    {auth,global:{headers:{Authorization:authorization}}}),
  getServiceClient:()=>createClient(required("SUPABASE_URL"),required("SUPABASE_SERVICE_ROLE_KEY"),{auth}),
}));
