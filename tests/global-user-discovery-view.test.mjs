import test from "node:test";
import assert from "node:assert/strict";
import { mountGlobalUserDiscoveryView } from "../platform/global-user-discovery-view.mjs";

class FakeElement {
  constructor(tag) { this.tagName=tag; this.children=[]; this.listeners={}; this.attributes={}; this.textContent=""; this.value=""; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children=[...items]; }
  setAttribute(name,value) { this.attributes[name]=value; }
  addEventListener(name,fn) { (this.listeners[name] ||= new Set()).add(fn); }
  removeEventListener(name,fn) { this.listeners[name]?.delete(fn); }
  async fire(name) { for (const fn of this.listeners[name] || []) await fn(); }
}
class FakeDocument { createElement(tag) { return new FakeElement(tag); } }
function setup(client, options={}) {
  const documentRef=new FakeDocument();
  const root=new FakeElement("root");
  const view=mountGlobalUserDiscoveryView({root,client,documentRef,...options});
  const section=root.children[0];
  return {view,root,section,input:section.children[2],status:section.children[3],results:section.children[4]};
}

test("shows the localized search view and waits for three characters",async()=>{
  let calls=0;
  const h=setup({async search(){calls++;return [];}});
  h.input.value="ab";
  await h.input.fire("input");
  assert.match(h.status.textContent,/3/);
  assert.equal(calls,0);
});

test("searches instantly and renders only safe profile text",async()=>{
  const h=setup({async search(){return [{userId:"u1",username:"<img>",displayName:"<script>alert(1)</script>",headline:"Sales"}];}});
  let opened="";
  const h2=setup({async search(){return [{userId:"u1",username:"<img>",displayName:"<script>alert(1)</script>",headline:"Sales"}];}},{onProfileOpen:id=>{opened=id;}});
  h2.input.value="ahm";
  await h2.input.fire("input");
  assert.equal(h2.results.children.length,1);
  assert.equal(h2.results.children[0].children[0].textContent,"<script>alert(1)</script>");
  assert.equal(h2.results.children[0].children[1].textContent,"@<img>");
  await h2.results.children[0].children[3].fire("click");
  assert.equal(opened,"u1");
  assert.equal(h.results.children.length,0);
});

test("shows empty and error states",async()=>{
  const empty=setup({async search(){return [];}});
  empty.input.value="ahmed";
  await empty.input.fire("input");
  assert.match(empty.status.textContent,/لم يتم العثور/);
  const failed=setup({async search(){throw new Error("secret");}});
  failed.input.value="ahmed";
  await failed.input.fire("input");
  assert.match(failed.status.textContent,/تعذر البحث/);
  assert.doesNotMatch(failed.status.textContent,/secret/);
});

test("ignores stale responses when a newer query completes first",async()=>{
  const pending=[];
  const h=setup({search(query){return new Promise(resolve=>pending.push({query,resolve}));}});
  h.input.value="first";
  const first=h.input.fire("input");
  h.input.value="second";
  const second=h.input.fire("input");
  pending[1].resolve([{userId:"new",username:"second",displayName:"Second"}]);
  await second;
  pending[0].resolve([{userId:"old",username:"first",displayName:"First"}]);
  await first;
  assert.equal(h.results.children.length,1);
  assert.equal(h.results.children[0].children[0].textContent,"Second");
});

test("destroy clears the view and prevents late updates",async()=>{
  let resolve;
  const h=setup({search(){return new Promise(r=>{resolve=r;});}});
  h.input.value="ahmed";
  const pending=h.input.fire("input");
  h.view.destroy();
  resolve([]);
  await pending;
  assert.equal(h.root.children.length,0);
  assert.equal(h.input.listeners.input.size,0);
});

test("rejects incomplete mount dependencies",()=>{
  assert.throws(()=>mountGlobalUserDiscoveryView({}),/root, discovery client/);
});
