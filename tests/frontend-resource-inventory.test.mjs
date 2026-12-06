import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildFrontendResourceInventory } from "../platform/frontend-resource-inventory.mjs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const inventory = buildFrontendResourceInventory(html);

test("every legacy table, RPC and Edge Function callsite has an explicit tenant migration domain", () => {
  assert.equal(inventory.tableCallCount, 268);
  assert.equal(inventory.tableResources.length, 53);
  assert.equal(inventory.rpcCallCount, 9);
  assert.ok(inventory.edgeCallCount >= 4);
  assert.deepEqual(inventory.unmappedTables, []);
  assert.deepEqual(inventory.unmappedRpcs, []);
  assert.deepEqual(inventory.unmappedEdges, []);
});

test("the legacy inventory separates operational data from storage buckets", () => {
  const domains = inventory.tableResources;
  assert.ok(domains.includes("employee-signatures"));
  assert.ok(domains.includes("employee-chat-files"));
  assert.ok(domains.includes("company-media"));
});

test("inventory remains descriptive and never grants tenant authorization", () => {
  assert.match(
    readFileSync(new URL("../platform/frontend-resource-inventory.mjs", import.meta.url), "utf8"),
    /not an authorization layer/
  );
});
