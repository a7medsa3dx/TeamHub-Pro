import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { buildProfilePostImagesHandler } from "./handler.mjs";

function required(name: string): string {
  const value=Deno.env.get(name);
  if(!value)throw new Error("Post image service is not configured.");
  return value;
}
const auth={persistSession:false,autoRefreshToken:false};
const allowedOrigins=["https://teamhub-pro.pages.dev","https://el-lithy-group.pages.dev"];
const staged=Deno.env.get("TEAMHUB_STAGING_PREVIEW_ORIGIN");
if(staged&&/^https:\/\/(?:[a-z0-9-]+-)?(?:staging|stage|qa|preview)(?:-[a-z0-9-]+)?\.pages\.dev$/.test(staged)){
  allowedOrigins.push(staged);
}
Deno.serve(buildProfilePostImagesHandler({
  enabled:()=>Deno.env.get("TENANT_PROFILE_POST_IMAGE_READ_ENABLED")==="true",
  allowedOrigins,
  getUserClient:(authorization:string)=>createClient(required("SUPABASE_URL"),required("SUPABASE_ANON_KEY"),
    {auth,global:{headers:{Authorization:authorization}}}),
  getServiceClient:()=>createClient(required("SUPABASE_URL"),required("SUPABASE_SERVICE_ROLE_KEY"),{auth}),
  openImage:async(service:SupabaseClient,path:string,requestSignal:AbortSignal)=>{
    const signal=AbortSignal.any([requestSignal,AbortSignal.timeout(10000)]);
    const {data,error}=await service.storage.from("teamhub-profile-post-images")
      .download(path,{}, {cache:"no-store",signal}).asStream();
    return error?null:data;
  },
}));
