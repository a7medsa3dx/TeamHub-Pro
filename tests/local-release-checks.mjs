// Run with restricted Deno permissions as shown in docs/TEAMHUB_LOCAL_RELEASE_CHECKS.md.
import assert from "node:assert/strict";

const origin = "http://127.0.0.1:54321";
const project = "supabase_db_teamhub-release-stack";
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

async function api(path, {token,key=anonKey,body,type="application/json",base=origin} = {}) {
  const headers = {apikey:key,Authorization:"Bearer "+(token??key)};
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
const image = "00000000-0000-4000-8000-000000000044";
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
  await sql(`
    insert into public.profile_text_posts(id,author_id,body,visibility)
      values (${uuid(post)},${uuid(employee.id)},'Synthetic private post','private');
    notify pgrst, 'reload schema';
  `);
  const objectPath=bucket+"/"+[employee.id,post,image].join("/");
  const png=Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2QAAAAASUVORK5CYII="),ch=>ch.charCodeAt(0));
  await json(await api("/storage/v1/object/"+objectPath,{key:serviceKey,body:png,type:"image/png"}),"store fixture PNG");
  assert.equal(await json(await api("/rest/v1/rpc/attach_private_profile_post_image",{
    key:serviceKey,body:{p_actor:employee.id,p_post:post,p_image:image,p_position:1,p_mime:"image/png",p_bytes:png.length},
  }),"attach local object"),image);

  Deno.env.set("SUPABASE_URL",origin);
  Deno.env.set("SUPABASE_ANON_KEY",anonKey);
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY",serviceKey);
  Deno.env.set("TENANT_PROFILE_POST_IMAGE_READ_ENABLED","true");
  const serve=Deno.serve;
  let edge;
  Deno.serve=handler => {
    edge=serve({hostname:"127.0.0.1",port:54331,onListen(){}},handler);
    return edge;
  };
  try {
    await import("../supabase/functions/profile-post-images/index.ts");
    const body={action:"download",post_id:post,image_id:image};
    const options={base:"http://127.0.0.1:54331",body};
    const allowed=await api("/functions/v1/profile-post-images",{...options,token:employee.token});
    assert.equal(allowed.status,200);
    assert.equal(allowed.headers.get("content-type"),"image/png");
    assert.deepEqual(new Uint8Array(await allowed.arrayBuffer()),png);
    const denied=await api("/functions/v1/profile-post-images",{...options,token:outsider.token});
    assert.ok([401,403,404].includes(denied.status));
    assert.doesNotMatch(denied.headers.get("content-type")??"",/^image\//);
    for (const path of ["/storage/v1/object/authenticated/","/storage/v1/object/public/"]) {
      const direct=await api(path+objectPath,{token:outsider.token});
      assert.ok(direct.status>=400&&direct.status<500,"Expected Storage to deny "+path+", got "+direct.status);
    }
    console.log("PASS private post image | real local Auth, PostgREST/RLS and Storage, actual Edge read");
  } finally {
    Deno.serve=serve;
    await edge?.shutdown();
  }
}

const actors=await setup();
let failed=false;
for (const [label,check] of [["employee sales and requests",checkEmployee],["manager workspace",checkManager],["private image",checkImage]]) {
  try { await check(actors); }
  catch (error) { console.error("FAIL "+label,error); failed=true; }
}
if (failed) Deno.exit(1);
