import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const html = read("../index.html");
const backfill = read("../supabase/drafts/20261206_operational_company_id_backfill.sql.draft");
const guards = read("../supabase/drafts/20261206_operational_tenant_rls_guards.sql.draft");

const expectedCallsites = {
  attendance: 7,
  employee_days_off: 8,
  employee_leave_settings: 4,
  employee_deductions: 1,
  employee_work_schedules: 1,
  attendance_deduction_settings: 1,
  daily_report_deduction_settings: 1
};

function querySnippets(table) {
  const pattern = new RegExp(String.raw`\\.from\\(\\s*["']${table}["']\\s*\\)`, "g");
  return [...html.matchAll(pattern)].map((match) => {
    const start = match.index;
    const nextFrom = html.slice(start + match[0].length).search(/\\.from\\(\\s*["']/);
    const nextSemicolon = html.slice(start + match[0].length).indexOf(";");
    const ends = [nextFrom < 0 ? Infinity : nextFrom, nextSemicolon < 0 ? Infinity : nextSemicolon];
    const end = Math.min(...ends);
    return html.slice(start, start + match[0].length + end);
  });
}

function declaredBackfillTables() {
  const block = backfill.match(/v_tables text\\[\\] := array\\[([\\s\\S]*?)\\n\\s*\\];/i)?.[1];
  assert.ok(block, "expected explicit company_id backfill inventory");
  return [...block.matchAll(/'([^']+)'/g)].map((match) => match[1]);
}

test("attendance, leave and deduction frontend callsites remain explicitly inventoried before tenant cutover", () => {
  for (const [table, expected] of Object.entries(expectedCallsites)) {
    assert.equal(querySnippets(table).length, expected, `Unexpected ${table} callsite count`);
  }
});

test("legacy attendance and leave frontend queries cannot be treated as tenant-cutover complete", () => {
  for (const table of Object.keys(expectedCallsites)) {
    for (const snippet of querySnippets(table)) {
      assert.doesNotMatch(snippet, /\\.eq\\(\\s*["']company_id["']/,
        `${table} still needs an explicit active-company query context or server-side replacement`);
    }
  }
  assert.doesNotMatch(html, /TEAMHUB_COMPANY_CONTEXT_ENABLED|bootLegacyCompanySession|TEAMHUB_COMPANY_SESSION/);
});

test("operational attendance and leave tables are covered by draft backfill and restrictive tenant guards", () => {
  const tables = declaredBackfillTables();
  for (const table of ["attendance", "employee_days_off", "employee_leave_settings", "employee_deductions", "employee_work_schedules"]) {
    assert.ok(tables.includes(table), `Missing ${table} from company_id backfill`);
    assert.match(guards, new RegExp(`tenant_guard_${table}\\\\s+on public\\\\.${table}\\\\s+as restrictive\\\\s+for all\\\\s+to authenticated\\\\s+using \\\\(private\\\\.has_active_company_membership\\\\(company_id\\\\)\\\\)\\\\s+with check \\\\(private\\\\.has_active_company_membership\\\\(company_id\\\\)\\\\)`, "i"));
  }
});

test("legacy singleton deduction settings are copied into company workspace settings, not bulk-backfilled as tenant rows", () => {
  const tables = declaredBackfillTables();
  assert.ok(!tables.includes("attendance_deduction_settings"));
  assert.ok(!tables.includes("daily_report_deduction_settings"));
  assert.match(backfill, /left join public\\.attendance_deduction_settings ads on ads\\.id is true/);
  assert.match(backfill, /left join public\\.daily_report_deduction_settings drds on drds\\.id is true/);
  assert.match(backfill, /create table if not exists public\\.company_workspace_settings/);
  assert.match(backfill, /DRAFT ONLY — NOT APPLIED/);
});
