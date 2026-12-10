import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildFrontendResourceInventory, classifyFrontendResource } from "../platform/frontend-resource-inventory.mjs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const inventory = buildFrontendResourceInventory(html);

test("legacy app loads the company context facade but keeps it hard-disabled before schema and query cutover", () => {
  assert.equal((html.match(/company_id/g) || []).length, 0);
  assert.match(html, /import\(["']\.\/platform\/company-context-provider\.mjs["']\)/);
  assert.match(html, /createCompanyContextProvider\(\{[\s\S]*?enabled:\s*false/);
  assert.match(html, /companyContextProvider\.start\(\)/);
  assert.match(html, /teamhub:company-context-change/);
  assert.doesNotMatch(html, /TEAMHUB_COMPANY_CONTEXT_ENABLED|bootLegacyCompanySession|TEAMHUB_COMPANY_SESSION/);
});

test("operational data families are explicitly tenant-owned before their query migration", () => {
  for (const resource of [
    "attendance", "daily_reports", "sales_transactions", "employee_customers",
    "employee_chat_messages", "employee_daily_notes", "manager_alerts",
    "employee_push_subscriptions", "employee_days_off", "employee_deductions"
  ]) {
    assert.equal(classifyFrontendResource(resource), "tenant_owned", resource);
  }
});

test("global identity and singleton configuration remain separate migration domains", () => {
  assert.equal(classifyFrontendResource("profiles"), "global_identity");
  assert.equal(classifyFrontendResource("company_settings"), "legacy_singleton");
  assert.equal(classifyFrontendResource("app_settings"), "platform_configuration");
});

test("all current legacy frontend calls remain accounted for", () => {
  assert.equal(inventory.tableCallCount, 268);
  assert.equal(inventory.rpcCallCount, 9);
  assert.equal(inventory.edgeCallCount, 14);
  assert.deepEqual(inventory.unmappedTables, []);
  assert.deepEqual(inventory.unmappedRpcs, []);
  assert.deepEqual(inventory.unmappedEdges, []);
});
