import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readLimitedRequestBody } from "../platform/read-limited-request-body.mjs";
import {
  getPlatformOversightNextOffset,
  parsePlatformOversightOffset,
  PLATFORM_OVERSIGHT_PAGE_SIZE,
} from "../platform/platform-oversight-pagination.mjs";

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

test("platform oversight pagination parser accepts only safe nonnegative offsets", () => {
  assert.deepEqual(parsePlatformOversightOffset({}), { ok: true, offset: 0 });
  assert.deepEqual(parsePlatformOversightOffset({ offset: 0 }), { ok: true, offset: 0 });
  assert.deepEqual(parsePlatformOversightOffset({ offset: 200 }), { ok: true, offset: 200 });
  const maxSafePageStart = Number.MAX_SAFE_INTEGER - PLATFORM_OVERSIGHT_PAGE_SIZE;
  assert.deepEqual(parsePlatformOversightOffset({ offset: maxSafePageStart }), {
    ok: true,
    offset: maxSafePageStart,
  });
  assert.equal(getPlatformOversightNextOffset(maxSafePageStart, PLATFORM_OVERSIGHT_PAGE_SIZE), Number.MAX_SAFE_INTEGER);
  for (const body of [null, [], "2", 2, { offset: -1 }, { offset: 1.5 }, { offset: "10" }, { offset: Number.NaN }, { offset: Infinity }, { offset: Number.MAX_SAFE_INTEGER }]) {
    assert.equal(parsePlatformOversightOffset(body).ok, false, JSON.stringify(body));
  }
  assert.equal(PLATFORM_OVERSIGHT_PAGE_SIZE, 100);
});

test("platform oversight next-page cursor is emitted only for a full page", () => {
  assert.equal(getPlatformOversightNextOffset(0, 100), 100);
  assert.equal(getPlatformOversightNextOffset(100, 100), 200);
  assert.equal(getPlatformOversightNextOffset(200, 99), null);
  assert.equal(getPlatformOversightNextOffset(200, 0), null);
});

test("oversight feature gate runs before request body parsing", () => {
  const gateIndex = endpoint.indexOf('if (Deno.env.get("PLATFORM_OVERSIGHT_ENABLED") !== "true")');
  const authIndex = endpoint.indexOf("auth.getUser");
  const profileIndex = endpoint.indexOf('.from("profiles")');
  const platformAdminIndex = endpoint.indexOf('.from("platform_admins")');
  const bodyIndex = endpoint.indexOf("readLimitedRequestBody(req, MAX_REQUEST_BODY_BYTES)");
  assert.notEqual(gateIndex, -1);
  assert.notEqual(authIndex, -1);
  assert.notEqual(profileIndex, -1);
  assert.notEqual(platformAdminIndex, -1);
  assert.notEqual(bodyIndex, -1);
  assert.ok(gateIndex < authIndex, "disabled endpoint should reject before authentication work");
  assert.ok(authIndex < profileIndex, "identity must be authenticated before profile lookup");
  assert.ok(profileIndex < platformAdminIndex, "global account status must be checked before platform role");
  assert.ok(platformAdminIndex < bodyIndex, "non-admin users must be rejected before reading input");
});

test("oversight endpoint rejects oversized request bodies before JSON parsing", () => {
  assert.match(endpoint, /MAX_REQUEST_BODY_BYTES = 4_096/);
  assert.match(endpoint, /readLimitedRequestBody\(req, MAX_REQUEST_BODY_BYTES\)/);
  assert.match(endpoint, /REQUEST_TOO_LARGE/);
  assert.match(endpoint, /}, 413\)/);
  assert.ok(endpoint.indexOf("REQUEST_TOO_LARGE") < endpoint.indexOf("JSON.parse(bodyText)"));
});

test("limited request reader stops consuming as soon as the byte limit is exceeded", async () => {
  const exact = new Request("https://example.test", { method: "POST", body: "1234" });
  assert.equal(await readLimitedRequestBody(exact, 4), "1234");

  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("1234"));
      controller.enqueue(new TextEncoder().encode("5"));
    },
    cancel() {
      cancelled = true;
    },
  });
  const oversized = new Request("https://example.test", { method: "POST", body: stream, duplex: "half" });
  assert.equal(await readLimitedRequestBody(oversized, 4), null);
  assert.equal(cancelled, true);
});

test("oversight response is limited to company metadata and coarse aggregates", () => {
  assert.match(endpoint, /from\("companies"\)[\s\S]*select\("id, name, slug, status, created_at"\)/);
  assert.match(endpoint, /active_member_count/);
  assert.match(endpoint, /active_team_count/);
  assert.match(endpoint, /\.range\(requestedOffset, requestedOffset \+ pageSize - 1\)/);
  assert.match(endpoint, /\.order\("id", \{ ascending: true \}\)/);
  assert.match(endpoint, /const pageSize = PAGE_SIZE/);
  assert.match(endpoint, /page\.slice\(start, start \+ 20\)/);
  assert.match(endpoint, /next_offset: getPlatformOversightNextOffset\(requestedOffset, page\.length\)/);
  assert.match(endpoint, /parsePlatformOversightOffset\(body\)/);
  assert.match(endpoint, /const PAGE_SIZE = PLATFORM_OVERSIGHT_PAGE_SIZE/);
  assert.match(endpoint, /PLATFORM_OVERSIGHT_PAGE_SIZE/);
  assert.doesNotMatch(endpoint, /Promise\.all\(registry\.map/);
  assert.doesNotMatch(endpoint, /\.limit\(500\)/);
  assert.doesNotMatch(endpoint, /select\("\*"/);
  assert.doesNotMatch(endpoint, /full_name|employee_code|sales_total|attendance|messages|storage\.from/);
  assert.match(endpoint, /Cache-Control": "no-store"/);
});
