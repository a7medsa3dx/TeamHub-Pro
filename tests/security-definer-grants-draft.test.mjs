import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../supabase/drafts/20261206_restrict_security_definer_anon_execution.sql.draft", import.meta.url), "utf8");
const signatures = [
  "can_employee_submit_daily_report(uuid, date)",
  "check_in(double precision, double precision, text)",
  "check_out(double precision, double precision, text)",
  "employee_owns_customer(uuid)",
  "employee_sales_contribution(date)",
  "employee_sales_contribution()",
  "is_active_employee()",
  "notify_missing_checkout()",
  "set_my_avatar_url(text)",
  "start_work_policy_vote(uuid)",
];

test("anonymous SECURITY DEFINER grant draft is clearly un-applied and transactional", () => {
  assert.match(sql, /REVIEW DRAFT ONLY[\s\S]*NOT APPLIED/i);
  assert.match(sql, /^begin;/im);
  assert.match(sql.trimEnd(), /commit;$/i);
});

test("every reviewed RPC revokes PUBLIC and anon and retains authenticated access", () => {
  for (const signature of signatures) {
    const escaped = signature.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(sql, new RegExp("revoke execute on function public\\." + escaped + " from public, anon;", "i"));
    assert.match(sql, new RegExp("grant execute on function public\\." + escaped + " to authenticated;", "i"));
  }
  assert.equal((sql.match(/revoke execute on function/gi) || []).length, signatures.length);
});

test("draft does not alter function bodies or unrelated role privileges", () => {
  assert.doesNotMatch(sql, /create or replace function|drop function|alter function/i);
  assert.doesNotMatch(sql, /from authenticated|from service_role/i);
});
