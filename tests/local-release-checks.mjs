// Run with restricted Deno permissions as shown in docs/TEAMHUB_LOCAL_RELEASE_CHECKS.md.
import assert from "node:assert/strict";
import {Buffer} from "node:buffer";
import {crc32,deflateSync} from "node:zlib";

const profile = Deno.env.get("TEAMHUB_LOCAL_RELEASE_PROFILE") ?? "original";
assert.ok(["original","acceptance"].includes(profile),"Unknown local test stack");
const alternate = profile === "acceptance";
const resume = Deno.args[0] === "--employee-only";
assert.ok(Deno.args.length===0||(alternate&&resume&&Deno.args.length===1),"Employee-only mode requires the acceptance stack");
const origin = alternate ? "http://127.0.0.1:56321" : "http://127.0.0.1:54321";
const project = alternate ? "supabase_db_teamhub-release-acceptance-17afc17" : "supabase_db_teamhub-release-stack";
function required(name) {
  const value = Deno.env.get(name);
  if (!value) throw new Error("Missing local fixture setting " + name);
  return value;
}
assert.equal(required("TEAMHUB_LOCAL_RELEASE_CONFIRM"),"disposable-teamhub-release-stack");
const anonKey = required("TEAMHUB_LOCAL_ANON_KEY");
const serviceKey = required("TEAMHUB_LOCAL_SERVICE_ROLE_KEY");

async function sql(source) {
  const job = new Deno.Command("docker", {
    args:["exec","-i",project,"psql","-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1","-q"],
    stdin:"piped",stdout:"piped",stderr:"piped",
  }).spawn();
  const writer = job.stdin.getWriter();
  await writer.write(new TextEncoder().encode(source));
  await writer.close();
  const result = await job.output();
  assert.equal(result.code,0,new TextDecoder().decode(result.stderr));
}

async function api(path, {token,key=anonKey,body,type="application/json",base=origin,extraHeaders={}} = {}) {
  const headers = {apikey:key,Authorization:"Bearer "+(token??key),...extraHeaders};
  if (body !== undefined) headers["Content-Type"] = type;
  return fetch(base+path,{
    method:body===undefined?"GET":"POST",headers,redirect:"error",
    body:body===undefined||type!=="application/json"?body:JSON.stringify(body),
  });
}
async function json(response,label) {
  if (!response.ok) throw new Error(label+" returned "+response.status+" "+await response.text());
  return response.json();
}
const draft = name => Deno.readTextFile(new URL("../supabase/drafts/"+name+".sql.draft",import.meta.url));
const uuid = value => {
  assert.match(value,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
  return "'"+value+"'";
};
const north = "00000000-0000-4000-8000-000000000011";
const south = "00000000-0000-4000-8000-000000000022";
const post = "00000000-0000-4000-8000-000000000033";
function fixturePng() {
  function chunk(type,bytes) {
    const output=Buffer.alloc(12+bytes.length);
    output.writeUInt32BE(bytes.length,0);
    output.write(type,4,"ascii");
    output.set(bytes,8);
    output.writeUInt32BE(crc32(output.subarray(4,-4)),output.length-4);
    return output;
  }
  const header=Buffer.alloc(13);
  header.writeUInt32BE(1,0);
  header.writeUInt32BE(1,4);
  header.set([8,6],8);
  return Buffer.concat([
    Buffer.of(137,80,78,71,13,10,26,10),chunk("IHDR",header),
    chunk("IDAT",deflateSync(Buffer.of(0,34,65,17,255))),chunk("IEND",Buffer.alloc(0)),
  ]);
}
const bucket = "teamhub-profile-post-images";

async function account(name) {
  const email = name+"@example.invalid", password = crypto.randomUUID();
  const user = await json(await api("/auth/v1/admin/users",{
    key:serviceKey,body:{email,password,email_confirm:true},
  }),"create synthetic identity");
  const session = await json(await api("/auth/v1/token?grant_type=password",{body:{email,password}}),"real local Auth sign-in");
  assert.equal(session.user.id,user.id);
  uuid(user.id);
  return {id:user.id, token:session.access_token};
}

async function signInExistingFixture(name) {
  const email=name+"@example.invalid";
  const link=await json(await api("/auth/v1/admin/generate_link",{
    key:serviceKey,body:{type:"magiclink",email},
  }),"create local fixture sign-in token");
  assert.equal(link.email,email);
  assert.equal(link.verification_type,"magiclink");
  assert.ok(typeof link.hashed_token==="string"&&link.hashed_token.length>0,"Missing local sign-in token");
  const session=await json(await api("/auth/v1/verify",{
    body:{type:"magiclink",token_hash:link.hashed_token},
  }),"verify local fixture sign-in");
  assert.equal(session.user.id,link.id);
  uuid(session.user.id);
  return {id:session.user.id,token:session.access_token};
}

async function resumeEmployeeCheck() {
  await sql(`do $$ begin
    if (select count(*) from auth.users where email in
      ('fixture-north-employee@example.invalid','fixture-south-employee@example.invalid')) <> 2
      or not exists (select 1 from public.employee_sale_requests where id=111 and company_id='${north}')
      or not exists (select 1 from public.employee_sale_requests where id=222 and company_id='${south}')
    then raise exception 'Employee acceptance fixtures are not present'; end if;
  end $$;
  notify pgrst, 'reload schema';`);
  const [employee,outsider]=await Promise.all(
    ["fixture-north-employee","fixture-south-employee"].map(signInExistingFixture),
  );
  await checkEmployee({employee,outsider});
}

async function setup() {
  await sql(`do $$ begin
    if to_regclass('public.profiles') is not null or to_regclass('auth.users') is null
       or exists (select 1 from auth.users)
    then raise exception 'Use an empty disposable Supabase stack'; end if;
  end $$;`);
  const [employee, outsider, manager, admin] = await Promise.all(
    ["fixture-north-employee","fixture-south-employee","fixture-north-manager","fixture-north-admin"].map(account),
  );
  await sql(await Deno.readTextFile(new URL("./fixtures/local-release-schema.sql",import.meta.url)));
  await sql(await draft("20261205_workspace_membership_rls"));
  const guards = await draft("20261206_operational_tenant_rls_guards");
  for (const table of ["sales_transactions","employee_sale_requests"]) {
    const policy = guards.match(new RegExp("create policy tenant_guard_"+table+"\\b[\\s\\S]*?;"))?.[0];
    assert.ok(policy,"Missing exact tenant guard for "+table);
    await sql(policy);
  }
  const views=await draft("20261206_tenant_aware_views");
  const start=views.indexOf("create or replace view public.company_sales_history");
  const end=views.indexOf("-- No anonymous reporting",start);
  assert.ok(start>=0&&end>start);
  await sql(views.slice(start,end));
  await sql(await draft("20261211_company_sale_request_queue"));
  await sql(await draft("20261211_company_employee_sale_request_history"));
  await sql(`
    insert into public.profiles(id,username,full_name) values
      (${uuid(employee.id)},'north-employee','Fixture North employee'),
      (${uuid(outsider.id)},'south-employee','Fixture South employee'),
      (${uuid(manager.id)},'north-manager','Fixture North manager'),
      (${uuid(admin.id)},'north-admin','Fixture North admin');
    insert into public.companies(id) values (${uuid(north)}),(${uuid(south)});
    insert into public.company_memberships(company_id,user_id,role) values
      (${uuid(north)},${uuid(employee.id)},'member'),(${uuid(south)},${uuid(outsider.id)},'member'),
      (${uuid(north)},${uuid(manager.id)},'manager'),(${uuid(north)},${uuid(admin.id)},'admin');
    insert into public.sales_transactions values
      (11,${uuid(north)},${uuid(employee.id)},'2026-12-01','plus',100),
      (22,${uuid(south)},${uuid(outsider.id)},'2026-12-02','plus',200);
    insert into public.employee_sale_requests values
      (111,${uuid(north)},${uuid(employee.id)},'2026-12-03','plus',101,'pending'),
      (222,${uuid(south)},${uuid(outsider.id)},'2026-12-04','plus',201,'pending');
    notify pgrst, 'reload schema';
  `);
  return {employee, outsider, manager, admin};
}

async function rows(table,actor,company) {
  return json(await api("/rest/v1/"+table+"?select=*&"+(company?"company_id=eq."+company:"order=id"),
    {token:actor.token}),table);
}
async function checkEmployee({employee, outsider}) {
  for (const [table, ids] of [["sales_transactions",[11,22]],["employee_sale_requests",[111,222]]]) {
    assert.deepEqual((await rows(table,employee,north)).map(row=>row.id),[ids[0]]);
    assert.deepEqual(await rows(table,employee,south),[]);
    assert.deepEqual((await rows(table,employee)).map(row=>row.id),[ids[0]]);
    assert.deepEqual((await rows(table,outsider,south)).map(row=>row.id),[ids[1]]);
  }
  const history=(actor,company)=>api("/rest/v1/rpc/get_company_employee_sale_request_history",{
    token:actor.token,body:{p_company_id:company,p_page:0},
  });
  let ownHistory;
  for(let attempt=0;attempt<20;attempt++){
    ownHistory=await history(employee,north);
    if(ownHistory.status!==404||(await ownHistory.clone().json()).code!=="PGRST202")break;
    if(attempt<19)await new Promise(resolve=>setTimeout(resolve,500));
  }
  assert.equal(ownHistory.status,403,"The checked-in draft must remain disabled");
  assert.match((await ownHistory.json()).message,/permission denied for function/);

  const signature="public.get_company_employee_sale_request_history(uuid, integer)";
  // Exercise the planned grant only in this disposable test database.
  await sql("grant execute on function "+signature+" to authenticated;");
  try {
    assert.deepEqual((await json(await history(employee,north),"own request history"))
      .map(row=>[row.request_id,row.status]),[["111","pending"]]);
    const foreign=await history(employee,south);
    assert.equal(foreign.status,403);
    assert.equal((await foreign.json()).message,"Sale request history is not available in this workspace");
    assert.deepEqual((await json(await history(outsider,south),"other employee's own history"))
      .map(row=>row.request_id),["222"]);
    assert.equal((await history({},north)).status,401);
  } finally {
    await sql("revoke execute on function "+signature+" from authenticated;");
  }
  console.log("PASS employee sales and requests | real local Auth + PostgREST/RLS | Storage not used");
}
async function checkManager({employee, manager, admin}) {
  assert.deepEqual((await rows("company_memberships",manager,north)).map(row=>row.user_id).sort(),
    [employee.id,manager.id].sort());
  assert.deepEqual(await rows("company_memberships",manager,south),[]);
  for (const table of ["sales_transactions","employee_sale_requests","company_sales_history","company_sale_request_queue"]) {
    assert.deepEqual(await rows(table,manager,south),[]);
    assert.deepEqual(await rows(table,admin,south),[]);
    assert.equal((await rows(table,admin,north)).length,1);
  }
  console.log("PASS manager foreign workspace and admin views | real local Auth + PostgREST/RLS | Storage not used");
}

async function checkImage({employee,outsider}) {
  await sql(`do $$ begin
    if exists (select 1 from storage.buckets)
    then raise exception 'Use empty disposable Storage'; end if;
  end $$;
  create policy fixture_legacy_storage on storage.objects for select to authenticated using (true);`);
  await sql(await draft("20261207_global_discovery_privacy"));
  await sql(await draft("20261211_profile_text_posts_foundation"));
  await json(await api("/storage/v1/bucket",{
    key:serviceKey,body:{id:bucket,name:bucket,public:false,file_size_limit:5242880,
      allowed_mime_types:["image/jpeg","image/png","image/webp"]},
  }),"create a private bucket via local Storage");
  await sql(await draft("20261211_profile_post_images_foundation"));
  await sql(await draft("20261211_profile_post_image_upload_reservations"));
  await sql(`
    insert into public.profile_text_posts(id,author_id,body,visibility)
      values (${uuid(post)},${uuid(employee.id)},'Synthetic private post','private');
    notify pgrst, 'reload schema';
  `);
  Deno.env.set("SUPABASE_URL",origin);
  Deno.env.set("SUPABASE_ANON_KEY",anonKey);
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY",serviceKey);
  Deno.env.set("TENANT_PROFILE_POST_IMAGE_READ_ENABLED","true");
  Deno.env.set("TENANT_PROFILE_POST_IMAGE_UPLOAD_ENABLED","true");
  const serve=Deno.serve;
  let edge;
  Deno.serve=handler => {
    edge=serve({hostname:"127.0.0.1",port:0,onListen(){}},handler);
    return edge;
  };
  try {
    await import("../supabase/functions/profile-post-images/index.ts");
    const endpoint="/functions/v1/profile-post-images", base="http://127.0.0.1:"+edge.addr.port;
    const upload={base,body:fixturePng(),type:"image/png",token:employee.token,extraHeaders:{
      "X-TeamHub-Post-Id":post,"X-TeamHub-Upload-Id":crypto.randomUUID(),"X-TeamHub-Image-Slot":"1",
    }};
    assert.equal((await api(endpoint,{...upload,token:outsider.token})).status,404);
    const receipt=await json(await api(endpoint,upload),"upload through local Edge and Storage");
    uuid(receipt.image_id);
    assert.equal(receipt.ordinal,1);
    assert.equal(receipt.mime_type,"image/png");
    assert.deepEqual(await json(await api(endpoint,upload),"retry the same upload"),receipt);
    const image=receipt.image_id, objectPath=bucket+"/"+[employee.id,post,image].join("/");
    const body={action:"download",post_id:post,image_id:image};
    const options={base,body};
    const allowed=await api("/functions/v1/profile-post-images",{...options,token:employee.token});
    assert.equal(allowed.status,200);
    assert.equal(allowed.headers.get("content-type"),"image/png");
    const stored=await api("/storage/v1/object/authenticated/"+objectPath,{key:serviceKey});
    assert.equal(stored.status,200);
    const bytes=new Uint8Array(await allowed.arrayBuffer());
    assert.deepEqual(bytes,new Uint8Array(await stored.arrayBuffer()));
    assert.deepEqual(Array.from(bytes.slice(0,8)),[137,80,78,71,13,10,26,10]);
    const denied=await api("/functions/v1/profile-post-images",{...options,token:outsider.token});
    assert.ok([401,403,404].includes(denied.status));
    assert.doesNotMatch(denied.headers.get("content-type")??"",/^image\//);
    for (const path of ["/storage/v1/object/authenticated/","/storage/v1/object/public/"]) {
      const direct=await api(path+objectPath,{token:outsider.token});
      assert.ok(direct.status>=400&&direct.status<500,"Expected Storage to deny "+path+", got "+direct.status);
    }
    console.log("PASS private post image | real local Auth, PostgREST/RLS and Storage, actual Edge upload, retry and read");
  } finally {
    Deno.serve=serve;
    await edge?.shutdown();
  }
}

if(resume){
  await resumeEmployeeCheck();
  Deno.exit(0);
}
const actors=await setup();
let failed=false;
for (const [label,check] of [["employee sales and requests",checkEmployee],["manager workspace",checkManager],["private image",checkImage]]) {
  try { await check(actors); }
  catch (error) { console.error("FAIL "+label,error); failed=true; }
}
if (failed) Deno.exit(1);
