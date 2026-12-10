import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../supabase/functions/company-employment-terms/index.ts", import.meta.url), "utf8");

test("employment terms endpoint is disabled by default before database clients are created", () => {
  assert.match(source, /TENANT_EMPLOYMENT_TERMS_ENABLED/);
  assert.ok(source.indexOf("TENANT_EMPLOYMENT_TERMS_ENABLED") < source.indexOf("createClient("));
});

test("employment terms endpoint authenticates and resolves trusted tenant identity", () => {
  assert.match(source, /authClient\.auth\.getUser/);
  assert.match(source, /resolveTenantActor\(/);
  assert.match(source, /resolution\.actor/);
  assert.doesNotMatch(source, /body\.role|body\.user_id/);
});

test("employee access is restricted to active same-company member records", () => {
  assert.match(source, /\.eq\("company_id", actor\.companyId\)/);
  assert.match(source, /\.eq\("user_id", employeeId\)/);
  assert.match(source, /\.eq\("status", "active"\)/);
  assert.match(source, /target\.role !== "member"/);
});

test("users may read their own record while cross-user access stays limited to ordinary employees", () => {
  assert.match(source, /const selfRead = actor\.userId === employeeId/);
  assert.match(source, /!selfRead && target\.role !== "member"/);
});

test("managers and team leaders use explicit least-privilege authorization", () => {
  assert.match(source, /requireTenantRole\(actor, \["owner", "admin", "manager"\]\)/);
  assert.match(source, /resolveActiveCompanyTeamIds\(admin, actor\.companyId, actor\.userId\)/);
  assert.match(source, /resolveActiveCompanyTeamIds\(admin, actor\.companyId, employeeId\)/);
  assert.match(source, /actorTeams\.some\(\(teamId\) => targetSet\.has\(teamId\)\)/);
});

test("all employment data reads are constrained by company and employee identifiers", () => {
  assert.match(source, /from\("employee_employment_terms"\)[\s\S]*?\.eq\("company_id", actor\.companyId\)[\s\S]*?\.eq\("employee_id", employeeId\)/);
  assert.match(source, /from\("employee_employment_acknowledgements"\)[\s\S]*?\.eq\("company_id", actor\.companyId\)[\s\S]*?\.eq\("employee_id", employeeId\)/);
  assert.match(source, /from\("employee_employment_responses"\)[\s\S]*?\.eq\("company_id", actor\.companyId\)[\s\S]*?\.eq\("employee_id", employeeId\)/);
});

test("signature links are generated server-side only after tenant authorization and are short-lived", () => {
  assert.match(source, /admin\.storage[\s\S]*?from\("employee-signatures"\)/);
  assert.match(source, /createSignedUrl\(signature_path, 300\)/);
  assert.match(source, /const \{ signature_path, \.\.\.safeAcknowledgement \} = ack/);
  assert.match(source, /signature_url: signedFile\.signedUrl/);
});

test("employment endpoint rejects oversized and malformed JSON", () => {
  assert.match(source, /readLimitedRequestBody\(req, 4096\)/);
  assert.match(source, /REQUEST_TOO_LARGE/);
  assert.match(source, /JSON\.parse\(rawBody\)/);
  assert.match(source, /Array\.isArray\(parsed\)/);
  assert.doesNotMatch(source, /req\.json\(\)/);
});
