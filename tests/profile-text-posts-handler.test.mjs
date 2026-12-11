import test from "node:test";
import assert from "node:assert/strict";
import {buildProfileTextPostsHandler} from "../supabase/functions/profile-text-posts/handler.mjs";
const post={id:"fixture-post",body:"First post",visibility:"private",created_at:"2026-12-11T09:00:00Z"};
function fixture({enabled=true,actor="fixture-user",rows=[post],createError}={}){
  const calls=[];
  const handler=buildProfileTextPostsHandler({enabled:()=>enabled,getUserClient:authorization=>{
    calls.push(["viewer header",authorization]);
    return {auth:{async getUser(token){calls.push(["validate token",token]);return {data:{user:actor?{id:actor}:null}};}},
      from(table){calls.push(["from",table]);const q={};
        for(const f of ["select","eq","order"])q[f]=(...args)=>(calls.push([f,...args]),q);
        q.range=async(...args)=>(calls.push(["range",...args]),{data:rows});return q;}};
    },getServiceClient:()=>{
      calls.push(["service"]);return {rpc(name,args){
        calls.push(["rpc",name,args]);return {async single(){return createError?{error:{code:createError}}:{data:{...post,body:args.p_body}};}};
      }};
    }});
  const send=(body,token="Bearer fixture-token")=>handler(new Request("https://fixture.invalid",{
    method:"POST",headers:token?{authorization:token}:{},body:JSON.stringify(body),
  }));
  return {calls,send};
}
test("profile post actions are disabled by default and unavailable without verified auth",async()=>{
  const disabled=fixture({enabled:false});
  assert.equal((await disabled.send({action:"list"})).status,403);
  assert.deepEqual(disabled.calls,[]);
  const unsigned=fixture({actor:null});
  assert.equal((await unsigned.send({action:"create_private",body:"Draft"})).status,401);
  assert.equal((await unsigned.send({action:"list"},"")).status,401);
  assert.ok(!unsigned.calls.some(item=>item[0]==="service"||item[0]==="from"));
});
test("own list uses the signed-in user's RLS client and stable bounded pagination",async()=>{
  const h=fixture({rows:Array.from({length:21},(_,i)=>({...post,id:String(i)}))});
  const response=await h.send({action:"list",page:1});
  assert.equal(response.status,200);
  assert.equal(response.headers.get("Cache-Control"),"no-store");
  const result=await response.json();
  assert.equal(result.posts.length,20);assert.equal(result.has_next,true);
  assert.deepEqual(h.calls,[["viewer header","Bearer fixture-token"],["validate token","fixture-token"],
    ["from","profile_text_posts"],["select","id,body,visibility,created_at"],["eq","author_id","fixture-user"],
    ["order","created_at",{ascending:false}],["order","id",{ascending:false}],["range",20,40]]);
});
test("creation uses only the private RPC and a text body under the verified account",async()=>{
  const h=fixture();
  const response=await h.send({action:"create_private",body:"  مسودة خاصة  "});
  assert.equal(response.status,201);
  assert.equal((await response.json()).post.visibility,"private");
  assert.deepEqual(h.calls.at(-1),["rpc","create_private_profile_text_post",{p_actor_id:"fixture-user",p_body:"مسودة خاصة"}]);
  const suspended=fixture({createError:"42501"});
  assert.equal((await suspended.send({action:"create_private",body:"Draft"})).status,403);
});
test("the draft API accepts neither publication nor other account identifiers",async()=>{
  const h=fixture();
  for(const body of [{action:"publish",id:"fixture-post"},{action:"list",author_id:"other"},
    {action:"list",page:100},{action:"create_private",body:"Post",visibility:"public"},
    {action:"create_private",body:"  "},{action:"create_private",body:"م".repeat(3001)}]){
    assert.equal((await h.send(body)).status,400);
  }
  assert.deepEqual(h.calls,[]);
});
