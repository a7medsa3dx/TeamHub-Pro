import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../supabase/functions/user-block/index.ts", import.meta.url), "utf8");

test("block endpoint authenticates the actor and rejects self-blocking", () => {
  assert.match(source, /auth\.getUser\(authorization\.slice\(7\)\)/);
  assert.match(source, /canBlock\(authData\.user\.id, targetId\)/);
  assert.match(source, /actorResult\.data\?\.active !== true[\s\S]*?actorResult\.data\?\.account_status !== "active"/);
});

test("block and unblock are restricted to the authenticated actor's directed block row", () => {
  assert.match(source, /blocker_id: authData\.user\.id/);
  assert.match(source, /blocked_id: targetId/);
  assert.match(source, /select\("id, active, account_status"\)[\s\S]*?\.eq\("id", targetId\)/);
  assert.match(source, /targetResult\.data\.active !== true/);
  assert.match(source, /\.delete\(\)[\s\S]*\.eq\("blocker_id", authData\.user\.id\)[\s\S]*\.eq\("blocked_id", targetId\)/);
});

test("blocking cancels pending and accepted relationships in both directions", () => {
  assert.match(source, /\.eq\("requester_id", authData\.user\.id\)[\s\S]*\.eq\("recipient_id", targetId\)[\s\S]*\.in\("status", \["pending", "accepted"\]\)/);
  assert.match(source, /\.eq\("requester_id", targetId\)[\s\S]*\.eq\("recipient_id", authData\.user\.id\)[\s\S]*\.in\("status", \["pending", "accepted"\]\)/);
  assert.match(source, /relationship_cleanup_pending: true/);
});

test("block endpoint does not expose private account fields", () => {
  assert.match(source, /"Cache-Control": "no-store"/);
  assert.doesNotMatch(source, /select\([^\n]*(email|phone|password|auth_email)/i);
});

test("social mutation endpoint is disabled by default until tenant cutover is approved", () => {
  assert.match(source, /Deno\\.env\\.get\\("TENANT_USER_BLOCKS_ENABLED"\\) !== "true"/);
  assert.match(source, /code: "USER_BLOCKS_NOT_ENABLED"/);
  assert.ok(source.indexOf("TENANT_USER_BLOCKS_ENABLED") < source.indexOf("createClient("));
});
