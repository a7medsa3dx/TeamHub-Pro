import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const backfill = read("../supabase/drafts/20261206_operational_company_id_backfill.sql.draft");
const guards = read("../supabase/drafts/20261206_operational_tenant_rls_guards.sql.draft");
const links = read("../supabase/drafts/20261206_tenant_composite_foreign_keys.sql.draft");

function arrayTables(sql) {
  const block = sql.match(/v_tables text\[\] := array\[([\s\S]*?)\n\s*\];/i)?.[1];
  assert.ok(block, "expected an explicit operational table inventory");
  return [...block.matchAll(/'([^']+)'/g)].map((match) => match[1]);
}

test("operational company_id backfill covers all 53 declared tables exactly once", () => {
  const tables = arrayTables(backfill);
  assert.equal(tables.length, 53);
  assert.equal(new Set(tables).size, tables.length);
  assert.match(backfill, /DRAFT ONLY[\s\S]*NOT APPLIED/i);
  assert.match(backfill, /alter column company_id set not null/i);
});

test("master customer employee links are included in company backfill", () => {
  assert.ok(arrayTables(backfill).includes("master_customer_employee_apps"));
});

test("every newly included master customer employee link has a restrictive tenant guard", () => {
  assert.match(guards, /tenant_guard_master_customer_employee_apps[\s\S]*?on public\.master_customer_employee_apps[\s\S]*?as restrictive[\s\S]*?using \(private\.has_active_company_membership\(company_id\)\)[\s\S]*?with check \(private\.has_active_company_membership\(company_id\)\)/i);
});

test("composite foreign key inventory includes the same-company employee app links", () => {
  assert.ok(arrayTables(links).includes("master_customer_employee_apps"));
  assert.match(links, /v_expected integer := 90/i);
  assert.match(links, /v_processed <> v_expected/i);
});

test("tenant migration drafts remain explicitly un-applied", () => {
  for (const sql of [backfill, guards, links]) {
    assert.match(sql, /DRAFT ONLY[\s\S]*NOT APPLIED/i);
    assert.match(sql.trimEnd(), /commit;$/i);
  }
});
