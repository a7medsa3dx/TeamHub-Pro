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

test("team RLS predicates require an active same-company session", () => {
  assert.match(sql, /private\\.has_active_company_membership\\(p_company_id\\)/gi);
  assert.match(sql, /company_teams_select_visible_teams[\\s\\S]*?for select[\\s\\S]*?using/i);
  assert.match(sql, /company_team_memberships_select_visible_assignments[\\s\\S]*?for select[\\s\\S]*?using/i);
});

test("team RLS has no browser-side write policies", () => {
  assert.doesNotMatch(sql, /for (insert|update|delete|all)/i);
  assert.match(sql, /mutations remain server-only/i);
});

test("the shared membership predicate is safe for use inside RLS policies", () => {
  const workspaceRls = readFileSync(
    new URL("../supabase/drafts/20261205_workspace_membership_rls.sql.draft", import.meta.url),
    "utf8",
  );
  const start = workspaceRls.indexOf(
    "create or replace function private.has_active_company_membership(p_company_id uuid)",
  );
  const end = workspaceRls.indexOf("$function$;", start);
  assert.notEqual(start, -1, "shared active-membership helper must exist before team RLS uses it");
  assert.notEqual(end, -1, "shared membership helper must have a complete function body");
  const helper = workspaceRls.slice(start, end);
  for (const clause of [
    "language sql", "stable", "security definer", "set search_path = ''",
    "set row_security = off", "m.company_id = p_company_id",
    "m.user_id = (select auth.uid())", "m.status = 'active'",
    "p.account_status = 'active'", "c.status = 'active'",
  ]) {
    assert.ok(helper.toLowerCase().includes(clause.toLowerCase()), `membership helper missing: ${clause}`);
  }
  assert.ok(workspaceRls.includes("grant execute on function private.has_active_company_membership(uuid) to authenticated"));
  assert.ok(workspaceRls.includes("grant usage on schema private to authenticated"));
});

test("team reads are limited to company managers and members of that team", () => {
  for (const contract of [
    "create or replace function private.can_view_company_team(",
    "create or replace function private.can_view_company_team_membership(",
    "actor_membership.role in ('owner', 'admin', 'manager')",
    "actor_team.team_id = p_team_id",
    "actor_team.user_id = (select auth.uid())",
    "p_target_user_id = (select auth.uid())",
    "set row_security = off",
    "grant execute on function private.can_view_company_team(uuid, uuid) to authenticated",
    "grant execute on function private.can_view_company_team_membership(uuid, uuid, uuid) to authenticated",
  ]) {
    assert.ok(sql.includes(contract), `least-privilege team visibility missing: ${contract}`);
  }
});
