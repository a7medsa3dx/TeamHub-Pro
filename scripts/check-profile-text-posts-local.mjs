/** Verify real profile-post SQL with synthetic global identities, entirely in memory. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";

const {PGlite}=await import(process.env.TEAMHUB_PGLITE_MODULE ?
  pathToFileURL(process.env.TEAMHUB_PGLITE_MODULE).href : "@electric-sql/pglite");
const draft=name=>readFile(new URL("../supabase/drafts/"+name+".sql.draft",import.meta.url),"utf8");
const [author,reader,blocked,blocker,suspended,unlisted,privateProfile]=Array.from(
  {length:7},(_,i)=>"00000000-0000-4000-8000-"+String(i+1).padStart(12,"0"));
const db=new PGlite();
try{
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private;
    grant usage on schema auth,private to authenticated;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('fixture.actor',true),'')::uuid $$;
    create table public.profiles(id uuid primary key,username text,active boolean,account_status text);
    alter table public.profiles enable row level security;
    insert into public.profiles values
      ('${author}','author',true,'active'),('${reader}','reader',true,'active'),
      ('${blocked}','blocked',true,'active'),('${blocker}','blocker',true,'active'),
      ('${suspended}','suspended',true,'suspended'),('${unlisted}','unlisted',true,'active'),
      ('${privateProfile}','private-profile',true,'active');
  `);
  await db.exec(await draft("20261207_global_discovery_privacy"));
  await db.exec(await draft("20261211_profile_text_posts_foundation"));
  await db.exec(`
    update profiles set discoverable=true,profile_visibility='public' where id in ('${author}','${suspended}');
    update profiles set profile_visibility='public' where id='${unlisted}';
    update profiles set discoverable=true where id='${privateProfile}';
    insert into user_blocks(blocker_id,blocked_id) values ('${author}','${blocked}'),('${blocker}','${author}');
    insert into profile_text_posts(author_id,body) values ('${author}','Default private');
    insert into profile_text_posts(author_id,body,visibility) values
      ('${author}','Public text','public'),('${suspended}','Suspended account','public'),
      ('${unlisted}','Not discoverable','public'),('${privateProfile}','Private profile','public');
  `);
  async function as(actor,query,params=[],role="authenticated"){
    await db.exec("set role "+role);
    try{
      if(role==="authenticated") await db.query("select set_config('fixture.actor',$1,false)",[actor??""]);
      return (await db.query(query,params)).rows;
    }finally{await db.exec("reset role; reset fixture.actor");}
  }
  const list=actor=>as(actor,"select body,visibility from profile_text_posts order by body");
  assert.deepEqual(await list(author),[
    {body:"Default private",visibility:"private"},{body:"Public text",visibility:"public"}]);
  assert.deepEqual(await list(reader),[{body:"Public text",visibility:"public"}]);
  for(const person of [blocked,blocker,suspended,null]) assert.deepEqual(await list(person),[]);
  await assert.rejects(as(null,"select body from profile_text_posts",[],"anon"),{code:"42501"});
  const privileges=(await db.query(`select
    has_table_privilege('authenticated','public.profile_text_posts','INSERT') as can_insert,
    has_table_privilege('authenticated','public.profile_text_posts','UPDATE') as can_update,
    has_table_privilege('authenticated','public.profile_text_posts','DELETE') as can_delete`)).rows;
  assert.deepEqual(privileges,[{can_insert:false,can_update:false,can_delete:false}]);
  await db.query("update profiles set profile_visibility='connections' where id=$1",[author]);
  assert.deepEqual(await list(reader),[]);
  assert.equal((await list(author)).length,2);
  await db.query("update profiles set active=false where id=$1",[author]);
  assert.deepEqual(await list(author),[]);
  await db.exec(await draft("20261211_create_private_profile_text_post"));
  const createSql="select body,visibility from public.create_private_profile_text_post($1,$2)";
  await assert.rejects(as(author,createSql,[author,"Synthetic private post"]),{code:"42501"});
  assert.deepEqual(await as(null,createSql,[reader,"  Synthetic private post  "],"service_role"),
    [{body:"Synthetic private post",visibility:"private"}]);
  assert.deepEqual(await list(reader),[{body:"Synthetic private post",visibility:"private"}]);
  assert.deepEqual(await list(author),[]);
  await assert.rejects(as(null,createSql,[suspended,"Synthetic suspended post"],"service_role"),{code:"42501"});
  await assert.rejects(as(null,createSql,[reader," "],"service_role"),{code:"22023"});
  console.log("Profile text post SQL: default private, author only, public opt-in, blocks, active accounts, and service-only creation.");
}finally{await db.close();}
