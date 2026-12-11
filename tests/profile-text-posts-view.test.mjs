import test from "node:test";
import assert from "node:assert/strict";
import {createProfileTextPostsClient} from "../platform/profile-text-posts-client.mjs";
import {mountProfileTextPostsView} from "../platform/profile-text-posts-view.mjs";

const fixturePost={id:"11111111-1111-4111-8111-111111111111",body:"<b>Literal draft</b>",visibility:"private",created_at:"2026-12-11T09:00:00Z"};
const user="signed-in-fixture";
class Node {
  constructor(tag){this.tag=tag;this.children=[];this.handlers={};this.textContent="";this.value="";this.style={};}
  append(...items){this.children.push(...items);}
  replaceChildren(...items){this.children=items;}
  setAttribute(){}
  addEventListener(event,fn){this.handlers[event]=fn;}
  fire(event){return this.handlers[event]?.({preventDefault(){}});}
}
const documentRef={createElement:tag=>new Node(tag)};
function fixture(p){
  const calls=[],state={user},root=new Node("root");
  const supabase={auth:{async getSession(){return {data:{session:{user:{id:state.user},access_token:"fixture-token"}}};}},
    functions:{async invoke(name,options){
      calls.push([name,options]);
      if(p)return p(options.body);
      return {data:{success:true,...(options.body.action==="list"?
        {posts:[fixturePost],page:options.body.page,has_next:false}:{post:{...fixturePost,body:options.body.body}})}};
    }},
  };
  const view=mountProfileTextPostsView({root,documentRef,locale:"en",supabase,sessionUserId:user});
  const details=root.children[0],[,status,form,items]=details.children,input=form.children[0].children[0];
  return {view,root,details,status,form,items,input,calls,state,supabase};
}
test("reads own posts only when opened, renders text, and saves only an explicit private draft",async()=>{
  const h=fixture();
  assert.equal(h.form.hidden,true);assert.deepEqual(h.calls,[]);
  h.details.open=true;await h.details.fire("toggle");
  assert.equal(h.items.children[0].children[1].textContent,"<b>Literal draft</b>");
  assert.equal(h.form.hidden,false);
  h.input.value="  مصر  ";await h.form.fire("submit");
  assert.equal(h.input.value,"");
  assert.equal(h.status.textContent,"Private draft saved.");
  assert.deepEqual(h.calls.map(c=>c[1].body),[{action:"list",page:0},{action:"create_private",body:"مصر"},{action:"list",page:0}]);
  for(const [name,options] of h.calls){
    assert.equal(name,"profile-text-posts");
    assert.deepEqual(options.headers,{Authorization:"Bearer fixture-token"});
  }
});
test("does not reveal defaults on failure and leaves draft text intact when save is uncertain",async()=>{
  let listFails=true;
  const h=fixture(body=>body.action==="list"&&!listFails?
    {data:{success:true,posts:[],page:0,has_next:false}}:{error:new Error("Unavailable")});
  h.details.open=true;await h.details.fire("toggle");
  assert.equal(h.form.hidden,true);
  listFails=false;await h.details.children.at(-1).fire("click");
  assert.equal(h.form.hidden,false);
  h.input.value="My draft";await h.form.fire("submit");
  assert.equal(h.input.value,"My draft");
  assert.match(h.status.textContent,/Could not confirm/);
});
test("changed session prevents request or display, and destruction clears the draft and late list result",async()=>{
  let resolve,started;
  const before=new Promise(r=>{started=r;});
  const h=fixture(()=>new Promise(r=>{resolve=r;started();}));
  h.details.open=true;
  const pending=h.details.fire("toggle");
  await before;h.state.user="other";h.input.value="old draft";h.view.destroy();
  resolve({data:{success:true,posts:[fixturePost],page:0,has_next:false}});
  await pending;
  assert.equal(h.input.value,"");assert.deepEqual(h.root.children,[]);
  const client=createProfileTextPostsClient({supabase:h.supabase,sessionUserId:user});
  await assert.rejects(client.createPrivate("old draft"),/session changed/);
  assert.equal(h.calls.length,1);
});
