import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../supabase/functions/company-team-manage/index.ts", import.meta.url), "utf8");

test("team management endpoint authenticates the caller and resolves company membership server-side", () => {
  assert.match(source, /auth\.getUser\(authorization\.slice\(7\)\)/);
  assert.match(source, /resolveTenantActor\(admin, authData\.user\.id, companyId\)/);
  assert.match(source, /resolveActiveCompanyTeamIds\(admin, actor\.companyId, actor\.userId\)/);
  assert.doesNotMatch(source, /body\?\.(actor_id|requester_id|role|actor_team_ids)/);
});

test("team creation is limited to company management and company-scoped", () => {
  assert.match(source, /\["owner", "admin", "manager"\]\.includes\(actor\.role\)/);
  assert.match(source, /insert\(\{ company_id: actor\.companyId, name, description/);
});

test("team membership writes verify active same-company team and target membership", () => {
  assert.match(source, /\.eq\("id", teamId\)\s*\.eq\("company_id", actor\.companyId\)/);
  assert.match(source, /\.eq\("company_id", actor\.companyId\)\s*\.eq\("user_id", targetUserId\)/);
  assert.match(source, /target\.status !== "active"/);
  assert.match(source, /company_id: actor\.companyId,[\s\S]*team_id: teamId,[\s\S]*user_id: targetUserId/);
});

test("team leaders may assign ordinary members only to their own active team", () => {
  assert.match(source, /actor\.role === "team_leader"/);
  assert.match(source, /target\.role === "member"/);
  assert.match(source, /actorTeamIds\.includes\(teamId\)/);
  assert.match(source, /action === "assign_member" \|\| \(action === "remove_member" && targetTeamIds\.includes\(teamId\)\)/);
  assert.match(source, /actor\.role === "team_leader" && target\.role !== "member"/);
});

test("team leader role assignment and cross-company mutations are denied", () => {
  assert.match(source, /allowedRole === "team_leader" && !\["owner", "admin", "manager"\]\.includes\(actor\.role\)/);
  assert.match(source, /target\.role !== "team_leader" && target\.role !== "member"/);
  assert.match(source, /\.eq\("company_id", actor\.companyId\)/);
});

test("team writes fail closed on database errors and return no-store responses", () => {
  assert.match(source, /"Cache-Control": "no-store"/);
  assert.match(source, /Unable to verify team/);
  assert.match(source, /Unable to verify company membership/);
  assert.match(source, /TEAM_ASSIGNMENT_CONFLICT/);
});

test("team management writes stay disabled until the tenant schema is approved", () => {
  assert.match(source, /TENANT_TEAM_MANAGEMENT_ENABLED/);
  assert.match(source, /TEAM_MANAGEMENT_NOT_ENABLED/);
});

test("team membership mutations reject globally inactive target accounts", () => {
  assert.match(source, /from\("profiles"\)[\s\S]*select\("account_status"\)[\s\S]*eq\("id", targetUserId\)/);
  assert.match(source, /targetProfile\.account_status !== "active"/);
  assert.match(source, /TARGET_ACCOUNT_INACTIVE/);
  assert.match(source, /Unable to verify member account status/);
});

test("assignment reactivation uses a compare-and-set status guard and reports concurrent changes", () => {
  assert.match(source, /update\(payload\)[\s\S]*\.eq\("id", existing\.id\)\.eq\("status", existing\.status\)/);
  assert.match(source, /\.maybeSingle\(\)/);
  assert.match(source, /if \(!assignment\)[\s\S]*ASSIGNMENT_CHANGED[\s\S]*409/);
});


test("team assignment cannot elevate or rewrite the company membership role", () => {
  assert.match(source, /const allowedRole = requestedRole === "team_leader" \? "team_leader" : requestedRole === "member" \? "member" : null/);
  assert.match(source, /allowedRole === "team_leader" && !\["owner", "admin", "manager"\]\.includes\(actor\.role\)/);
  assert.match(source, /\(target\.role === "team_leader"\) !== \(allowedRole === "team_leader"\)/);
  assert.match(source, /company_role: target\.role/);
  assert.doesNotMatch(source, /from\("company_memberships"\)[\s\S]*?\.update\(\{[^}]*role:/);
});

test("team action validation narrows unknown JSON values before dispatch", () => {
  assert.match(source, /action !== "create_team" && action !== "assign_member" && action !== "remove_member"/);
});

test("team management bounds untrusted JSON bodies before parsing", () => {
  assert.match(source, /readLimitedRequestBody\(req, 8192\)/);
  assert.match(source, /REQUEST_TOO_LARGE/);
  assert.match(source, /}, 413\)/);
  assert.match(source, /Invalid JSON body/);
  assert.match(source, /Array\.isArray\(parsed\)/);
  assert.match(source, /\.\.\/_shared\/read-limited-request-body\.mjs/);
});

const boundedReader = readFileSync(new URL("../supabase/functions/_shared/read-limited-request-body.mjs", import.meta.url), "utf8");

test("Edge Function request reader is self-contained in the deployable shared directory", () => {
  assert.match(boundedReader, /Number\.isSafeInteger\(maxBytes\)/);
  assert.match(boundedReader, /totalBytes > maxBytes/);
  assert.match(boundedReader, /await reader\.cancel\(\)/);
  assert.match(boundedReader, /reader\.releaseLock\(\)/);
  assert.match(boundedReader, /new TextDecoder\(\)\.decode\(body\)/);
});
