import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const controller = source.slice(source.indexOf("function ownerHomeHeader()"), source.indexOf("// حارس أخطاء لوحة المدير:"));
function harness(load) {
  const active = {id:"company-a"};
  const gate = {decision:"open_dashboard",role:"owner"};
  const box = {innerHTML:"",replaceChildren(){this.innerHTML="";}};
  const listeners = {};
  const queries = [];
  const snapshot = {enabled:true,company:{active},gate};
  const provider = {enabled:true,getSnapshot:() => snapshot};
  const window = {
    teamHubCompanyContextProviderReady: Promise.resolve(provider),
    addEventListener(type, cb){listeners[type] = cb;}
  };
  const scope = {
    window, Owner:{}, A:{activeNav:"home"}, $: id => id === "homeWidgets" ? box : null,
    db:{from: table => {queries.push(table); throw Error("Unexpected legacy query");}},
    document:{documentElement:{lang:"en"}}, cairoToday:() => "2026-12-11",
    getAppLocale:() => "en", esc: String, console:{warn(){}}
  };
  vm.runInNewContext(controller.replace('import("./platform/company-attendance-report-client.mjs")',
    'Promise.resolve({loadCompanyAttendanceReport: load})'), {...scope,load,loadCompanyAdminEmployeeChoices(){}});
  return {box, snapshot, queries, render:scope.Owner.renderHome,
    change: () => listeners["teamhub:company-context-change"]({detail:snapshot})};
}
const result = name => ({
  employees:[{id:"staff",employee_code:"1",full_name:name}],
  records:[{employee_id:"staff",check_in:"2026-12-11T08:00:00Z",attendance_type:"offsite"}],
  daysOff:[],isCurrent:() => true
});

test("company home displays actual company attendance and omits legacy cards and actions", async () => {
  const h = harness(async () => result("Company A staff"));
  await h.render();
  assert.match(h.box.innerHTML,/Company A staff/);
  assert.match(h.box.innerHTML,/Offsite Mission/);
  assert.match(h.box.innerHTML,/Sales, campaigns, and daily reports are not available/);
  assert.doesNotMatch(h.box.innerHTML,/homeOpenCamp|data-cs=/);
  assert.deepEqual(h.queries,[]);
});

test("company switch clears old results and only the latest response replaces the board", async () => {
  const requests = [];
  const h = harness(() => new Promise(resolve => requests.push(resolve)));
  const older = h.render();
  await new Promise(setImmediate);
  assert.equal(requests.length,1);
  h.snapshot.company.active = {id:"company-b"};
  h.change();
  await new Promise(setImmediate);
  assert.equal(requests.length,2);
  requests[1](result("Company B staff"));
  await new Promise(setImmediate);
  requests[0](result("Company A staff"));
  await older;
  assert.match(h.box.innerHTML,/Company B staff/);
  assert.doesNotMatch(h.box.innerHTML,/Company A staff/);
  h.snapshot.gate = {decision:"select_company"};
  h.change();
  assert.equal(h.box.innerHTML,"");
  assert.deepEqual(h.queries,[]);
});

test("scoped attendance failure does not fall back to legacy queries", async () => {
  const h = harness(async () => {throw Error("Network unavailable");});
  await h.render();
  assert.match(h.box.innerHTML,/Company attendance could not load/);
  assert.doesNotMatch(h.box.innerHTML,/Network unavailable/);
  assert.deepEqual(h.queries,[]);
});
