import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../supabase/drafts/20261206_tenant_aware_views.sql.draft", import.meta.url), "utf8");

test("tenant-aware reporting view draft is un-applied and transactional", () => {
  assert.match(sql, /DRAFT ONLY[\s\S]*NOT APPLIED/i);
  assert.match(sql, /^begin;/im);
  assert.match(sql.trimEnd(), /commit;$/i);
});

test("all six existing views remain security invoker and append company_id", () => {
  const views = ["monthly_employee_sales_performance","monthly_company_sales_performance","campaign_summary","master_app_summary","master_customer_employee_apps","owner_customer_overview"];
  for (const view of views) {
    assert.match(sql, new RegExp("create or replace view public\\." + view + "[\\s\\S]*?with \\(security_invoker = true\\)", "i"));
  }
  assert.match(sql, /cm\.company_id\s*$/m);
  assert.match(sql, /c\.company_id\s*$/m);
  assert.match(sql, /ec\.company_id\s*$/m);
});

test("sales views group and join by company as well as month and employee", () => {
  assert.match(sql, /group by st\.company_id, st\.employee_id/i);
  assert.match(sql, /s\.company_id = cm\.company_id/i);
  assert.match(sql, /t\.company_id = cm\.company_id/i);
  assert.match(sql, /s\.company_id = c\.company_id/i);
  assert.match(sql, /t\.company_id = c\.company_id/i);
});

test("customer analytics never compare customer identities across companies", () => {
  assert.match(sql, /o\.company_id = ec\.company_id/i);
  assert.match(sql, /m\.company_id = ec\.company_id/i);
  assert.match(sql, /c2\.company_id = c\.company_id/i);
});

test("task settings lookup is company and employee scoped, and invoker RLS applies", () => {
  assert.match(sql, /s\.company_id = p_company_id/i);
  assert.match(sql, /s\.employee_id = p_employee_id/i);
  assert.match(sql, /language sql[\s\S]*?stable[\s\S]*?set search_path to 'public'/i);
  assert.match(sql, /revoke all on function public\.get_company_employee_task_setting[\s\S]*?from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.get_company_employee_task_setting[\s\S]*?to authenticated/i);
});

test("view grants deny anonymous access and retain authenticated read access", () => {
  assert.match(sql, /revoke all on public\.monthly_employee_sales_performance,[\s\S]*?from public, anon, authenticated/i);
  assert.match(sql, /grant select on public\.monthly_employee_sales_performance,[\s\S]*?to authenticated/i);
});
