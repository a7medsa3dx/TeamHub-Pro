import test from "node:test";
import assert from "node:assert/strict";
import {createProfileTextPostsClient} from "../platform/profile-text-posts-client.mjs";
import {mountProfileTextPostsView} from "../platform/profile-text-posts-view.mjs";

const fixturePost={id:"11111111-1111-4111-8111-111111111111",body:"<b>Literal draft</b>",visibility:"private",created_at:"2026-12-11T09:00:00Z"};
const user="signed-in-fixture";
class Node {
  constructor(tag){this.tag=tag;this.children=[];this.handlers={};this.textContent="";this.value="";this.style={};}
  append(...items){this.children.push(...items);}
  replaceChildren(...items){
    for(const item of items){
      if(item.parent)item.parent.children=item.parent.children.filter(child=>child!==item);
      item.parent=this;
    }
    this.children=items;
  }
  setAttribute(){}
  addEventListener(event,fn){this.handlers[event]=fn;}
  fire(event){return this.handlers[event]?.({preventDefault(){}});}
}
const documentRef={createElement:tag=>new Node(tag)};
function fixture(p,{publicationEnabled,posts=[fixturePost]}={}){
  const calls=[],state={user},root=new Node("root");
  const supabase={auth:{async getSession(){return {data:{session:{user:{id:state.user},access_token:"fixture-token"}}};}},
    functions:{async invoke(name,options){
      calls.push([name,options]);
      if(p)return p(options.body);
      return {data:{success:true,...(options.body.action==="list"?
        {posts,page:options.body.page,has_next:false}:{post:{...fixturePost,body:options.body.body}})}};
    }},
  };
  const view=mountProfileTextPostsView({root,documentRef,locale:"en",supabase,sessionUserId:user,publicationEnabled});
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
const secondId="22222222-2222-4222-8222-222222222222";
const listResponse=(body,posts)=>({data:{success:true,posts,page:body.page,has_next:false}});

test("publication is off by default, but a public own post can be made private",async()=>{
  const publicPost={...fixturePost,id:secondId,visibility:"public"};
  const h=fixture(body=>body.action==="list"?listResponse(body,[fixturePost,publicPost]):
    {data:{success:true,post:{...publicPost,visibility:"private"}}});
  h.details.open=true;await h.details.fire("toggle");
  assert.equal(h.items.children[0].children.length,2);
  const [,,button,slot]=h.items.children[1].children;
  assert.equal(button.textContent,"Make private…");
  button.fire("click");
  const [message,confirm]=slot.children[0].children;
  assert.match(message.textContent,/Only you/);
  assert.equal(h.calls.length,1);
  await confirm.fire("click");
  assert.deepEqual(h.calls[1][1].body,{action:"set_visibility",post_id:secondId,visibility:"private"});
  assert.equal(h.items.children[1].children[0].textContent,"Private");
  assert.equal(h.items.children[1].children.length,2);
});

test("publication requires the explicit audience confirmation for the exact displayed draft",async()=>{
  const secondPost={...fixturePost,id:secondId,body:"Second draft"};
  const h=fixture(body=>body.action==="list"?listResponse(body,[fixturePost,secondPost]):
    {data:{success:true,post:{...secondPost,visibility:"public"}}},{publicationEnabled:true});
  h.details.open=true;await h.details.fire("toggle");
  const [,,first,firstSlot]=h.items.children[0].children;
  const [,,second,secondSlot]=h.items.children[1].children;
  first.fire("click");
  const [message,confirm,cancel]=firstSlot.children[0].children;
  assert.match(message.textContent,/Signed-in platform members/);
  cancel.fire("click");
  await confirm.fire("click");
  assert.equal(h.calls.length,1);
  second.fire("click");
  assert.deepEqual(secondSlot.children[0].children,[message,confirm,cancel]);
  h.details.open=false;h.details.fire("toggle");
  h.details.open=true;h.details.fire("toggle");
  await confirm.fire("click");
  assert.equal(h.calls.length,1);
  second.fire("click");await confirm.fire("click");
  assert.deepEqual(h.calls[1][1].body,{action:"set_visibility",post_id:secondId,visibility:"public"});
  assert.equal(h.items.children[0].children[0].textContent,"Private");
  assert.equal(h.items.children[1].children[0].textContent,"Public");
});

test("stale cards, changed accounts and mismatched mutation results cannot update the view",async()=>{
  const h=fixture(body=>body.action==="list"?listResponse(body,[fixturePost]):
    {data:{success:true,post:{...fixturePost,id:secondId,visibility:"public"}}},{publicationEnabled:true});
  h.details.open=true;await h.details.fire("toggle");
  const [,,oldButton,oldSlot]=h.items.children[0].children;
  oldButton.fire("click");
  const confirm=oldSlot.children[0].children[1];
  await h.details.children.at(-1).fire("click");
  oldButton.fire("click");await confirm.fire("click");
  assert.equal(h.calls.length,2);
  h.items.children[0].children[2].fire("click");await confirm.fire("click");
  assert.equal(h.calls.length,3);
  assert.deepEqual(h.items.children,[]);
  assert.match(h.status.textContent,/Could not confirm/);
  await h.details.children.at(-1).fire("click");
  h.items.children[0].children[2].fire("click");
  h.state.user="other";await confirm.fire("click");
  assert.equal(h.calls.length,4);
  assert.deepEqual(h.items.children,[]);
});

test("duplicate confirmation is ignored and a late response cannot restore a destroyed panel",async()=>{
  let resolve,markStarted;
  const started=new Promise(r=>{markStarted=r;});
  const h=fixture(body=>body.action==="list"?listResponse(body,[fixturePost]):
    new Promise(r=>{resolve=r;markStarted();}),{publicationEnabled:true});
  h.details.open=true;await h.details.fire("toggle");
  const [,,action,slot]=h.items.children[0].children;
  action.fire("click");
  const confirm=slot.children[0].children[1];
  const pending=confirm.fire("click");
  await started;
  await confirm.fire("click");
  assert.equal(h.calls.length,2);
  h.view.destroy();
  resolve({data:{success:true,post:{...fixturePost,visibility:"public"}}});
  await pending;
  assert.deepEqual(h.root.children,[]);
});
