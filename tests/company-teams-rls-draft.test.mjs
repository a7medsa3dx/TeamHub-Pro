import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../supabase/drafts/20261207_company_teams_rls.sql.draft", import.meta.url), "utf8");

test("team RLS draft is unapplied and transactional", () => {
  assert.match(sql, /DRAFT ONLY[\\s\\S]*NOT APPLIED/i);
  assert.match(sql, /\\bbegin;/i);
  assert.match(sql.trimEnd(), /commit;$/i);
});

test("authenticated users receive read-only grants on team resources", () => {
  assert.match(sql, /revoke all on public\\.company_teams, public\\.company_team_memberships\\s+from public, anon, authenticated/i);
  assert.match(sql, /grant select on public\\.company_teams, public\\.company_team_memberships\\s+to authenticated/i);
  assert.doesNotMatch(sql, /grant (insert|update|delete|all) on public\\.company_(teams|team_memberships)/i);
});

test("both team resources require active same-company membership for reads", () => {
  assert.equal((sql.match(/private\\.has_active_company_membership\\(company_id\\)/gi) || []).length, 2);
  assert.equal((sql.match(/status = 'active'/gi) || []).length, 2);
  assert.match(sql, /company_teams_select_active_company_members[\\s\\S]*?for select[\\s\\S]*?using/i);
  assert.match(sql, /company_team_memberships_select_active_company_members[\\s\\S]*?for select[\\s\\S]*?using/i);
});

test("team RLS has no browser-side write policies", () => {
  assert.doesNotMatch(sql, /for (insert|update|delete|all)/i);
  assert.match(sql, /mutations remain server-only/i);
});
