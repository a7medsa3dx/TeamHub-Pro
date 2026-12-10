import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../supabase/drafts/20261210_employment_terms_atomic_draft_rpc.sql.draft", import.meta.url), "utf8");

test("employment terms atomic save remains an unapplied draft", () => {
  assert.match(sql, /DRAFT ONLY — NOT APPLIED/);
  assert.match(sql, /begin;[\s\S]*commit;/i);
});

test("employment terms version allocation is serialized per company and employee", () => {
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /p_company_id::text \|\| ':' \|\| p_employee_id::text/);
  assert.match(sql, /order by version_number desc[\s\S]*?for update/i);
  assert.match(sql, /max\(version_number\), 0\) \+ 1/i);
  assert.match(sql, /employee_employment_terms_company_employee_version_uidx/);
});

test("employment terms save RPC can only be executed by service role", () => {
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = pg_catalog, public/i);
  assert.match(sql, /revoke all on function[\s\S]*from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function[\s\S]*to service_role/i);
});
