import test from "node:test";
import assert from "node:assert/strict";
import {mountPublicProfileTextPostsView} from "../platform/public-profile-text-posts-view.mjs";

class Element{
  constructor(tag){this.tag=tag;this.children=[];this.handlers={};this.style={};this.textContent="";}
  append(...items){this.children.push(...items);}
  replaceChildren(...items){this.children=items;}
  setAttribute(){}
  addEventListener(event,fn){this.handlers[event]=fn;}
  fire(event){return this.handlers[event]?.();}
}
const profileId="22222222-2222-4222-8222-222222222222",sessionUserId="11111111-1111-4111-8111-111111111111";
const post={id:"77777777-7777-4777-8777-777777777777",body:"<b>literal</b>",visibility:"public",created_at:"2026-12-11T09:00:00Z"};
const reply=(body,posts=[post])=>({data:{success:true,profile_id:profileId,page:body.page,posts,has_next:false}});
function fixture(handler=reply){
  const root=new Element("root"),calls=[],session={id:sessionUserId};
  const supabase={auth:{async getSession(){return {data:{session:{user:session,access_token:"signed-fixture"}}};}},
    functions:{async invoke(name,opts){calls.push([name,opts]);return handler(opts.body);}}};
  const view=mountPublicProfileTextPostsView({root,profileId,sessionUserId,supabase,locale:"en",documentRef:{createElement:tag=>new Element(tag)}});
  const panel=root.children[0],[,status,items]=panel.children;
  return {root,panel,status,items,session,view,calls};
}
test("public profile posts load only when opened, using a pinned account and target, and render as text",async()=>{
  const h=fixture();
  assert.deepEqual(h.calls,[]);
  h.panel.open=true;await h.panel.fire("toggle");
  assert.equal(h.items.children[0].textContent,"<b>literal</b>");
  assert.deepEqual(h.calls,[["profile-text-posts",{body:{action:"list_public",profile_id:profileId,page:0},
    headers:{Authorization:"Bearer signed-fixture"}}]]);
  h.panel.open=false;h.panel.fire("toggle");
  assert.deepEqual(h.items.children,[]);
});
test("private data or a mismatched profile response is never shown",async()=>{
  for(const getResponse of [b=>reply(b,[{...post,visibility:"private"}]),
    b=>({data:{...reply(b).data,profile_id:sessionUserId}})]){
    const h=fixture(getResponse);
    h.panel.open=true;await h.panel.fire("toggle");
    assert.deepEqual(h.items.children,[]);
    assert.match(h.status.textContent,/Could not load/);
  }
});
test("closing, switching or destroying invalidates pending public posts",async()=>{
  for(const invalidate of [h=>{h.panel.open=false;h.panel.fire("toggle");},
    h=>{h.session.id="different-user";},h=>{h.view.destroy();}]){
    let release,markStarted;
    const started=new Promise(r=>{markStarted=r;});
    const h=fixture(body=>new Promise(r=>{release=()=>r(reply(body));markStarted();}));
    h.panel.open=true;const pending=h.panel.fire("toggle");
    await started;invalidate(h);release();await pending;
    assert.deepEqual(h.items.children,[]);
  }
});
