import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL("../supabase/drafts/20261208_platform_admins.sql.draft", import.meta.url),
  "utf8",
);
const endpoint = readFileSync(
  new URL("../supabase/functions/platform-oversight/index.ts", import.meta.url),
  "utf8",
);

test("platform admin identity is a separate draft-only registry, not a tenant role", () => {
  assert.match(migration, /DRAFT ONLY/i);
  assert.match(migration, /create table if not exists public\.platform_admins/i);
  assert.match(migration, /references public\.profiles\(id\)/i);
  assert.doesNotMatch(migration, /company_memberships/i);
  assert.match(migration, /status in \('active', 'suspended'\)/i);
});

test("platform admin registry is inaccessible to browser roles", () => {
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on public\.platform_admins from public, anon, authenticated/i);
  assert.match(migration, /grant select on public\.platform_admins to service_role/i);
});

test("oversight endpoint verifies the authenticated identity against the protected registry", () => {
  assert.match(endpoint, /PLATFORM_OVERSIGHT_ENABLED/);
  assert.match(endpoint, /auth\.getUser/);
  assert.match(endpoint, /from\("platform_admins"\)/);
  assert.match(endpoint, /\.eq\("user_id", authData\.user\.id\)/);
  assert.match(endpoint, /\.eq\("status", "active"\)/);
  assert.doesNotMatch(endpoint, /authData\.user\.(app_metadata|user_metadata)/);
  assert.doesNotMatch(endpoint, /body\??\.platform_role|body\??\.role/);
});

test("oversight feature gate runs before request body parsing", () => {
  const gateIndex = endpoint.indexOf('if (Deno.env.get("PLATFORM_OVERSIGHT_ENABLED") !== "true")');
  const bodyIndex = endpoint.indexOf("await req.json()");
  assert.notEqual(gateIndex, -1);
  assert.notEqual(bodyIndex, -1);
  assert.ok(gateIndex < bodyIndex, "disabled endpoint should reject before parsing caller input");
});

test("oversight response is limited to company metadata and coarse aggregates", () => {
  assert.match(endpoint, /from\("companies"\)[\s\S]*select\("id, name, slug, status, created_at"\)/);
  assert.match(endpoint, /active_member_count/);
  assert.match(endpoint, /active_team_count/);
  assert.match(endpoint, /\.range\(requestedOffset, requestedOffset \+ pageSize - 1\)/);
  assert.match(endpoint, /\.order\("id", \{ ascending: true \}\)/);
  assert.match(endpoint, /const pageSize = PAGE_SIZE/);
  assert.match(endpoint, /page\.slice\(start, start \+ 20\)/);
  assert.match(endpoint, /next_offset: page\.length === pageSize \? requestedOffset \+ pageSize : null/);
  assert.match(endpoint, /Number\.isSafeInteger\(body\.offset\)/);
  assert.match(endpoint, /body\.offset > Number\.MAX_SAFE_INTEGER - PAGE_SIZE/);
  assert.match(endpoint, /const PAGE_SIZE = 100/);
  assert.doesNotMatch(endpoint, /Promise\.all\(registry\.map/);
  assert.doesNotMatch(endpoint, /\.limit\(500\)/);
  assert.doesNotMatch(endpoint, /select\("\*"/);
  assert.doesNotMatch(endpoint, /full_name|employee_code|sales_total|attendance|messages|storage\.from/);
  assert.match(endpoint, /Cache-Control": "no-store"/);
});
