import test from "node:test";
import assert from "node:assert/strict";
import { applyCompanyScope, assertGlobalResourceAccess } from "../platform/company-query-scope.mjs";

function fakeQuery() { const calls = []; return { calls, eq(column, value) { calls.push([column, value]); return this; } }; }

test("company scope adds exact company_id filter and preserves query builder", () => {
  const query = fakeQuery();
  assert.equal(applyCompanyScope(query, " company-a ", { resource: "attendance" }), query);
  assert.deepEqual(query.calls, [["company_id", "company-a"]]);
});
test("company scope fails closed when active company id is missing", () => {
  for (const id of [undefined, null, "", "   ", 42]) assert.throws(() => applyCompanyScope(fakeQuery(), id), /active company id is required/);
});
test("company scope rejects builders that cannot apply a filter", () => { assert.throws(() => applyCompanyScope({}, "company-a"), /must expose eq/); });
test("company scope does not permit changing the tenant key", () => {
  assert.throws(() => applyCompanyScope(fakeQuery(), "company-a", { column: "owner_id" }), /must use the company_id column/);
});
test("global resources require explicit allowlist entry", () => {
  assert.equal(assertGlobalResourceAccess("global-directory", { allowlist: ["global-directory"] }), true);
  assert.throws(() => assertGlobalResourceAccess("attendance", { allowlist: ["global-directory"] }), /not approved/);
});
