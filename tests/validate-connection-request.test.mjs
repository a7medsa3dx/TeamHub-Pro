import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../supabase/functions/connection-request/index.ts", import.meta.url), "utf8");

test("connection endpoint authenticates the global actor and checks target account state", () => {
  assert.match(source, /auth\.getUser\(authorization\.slice\(7\)\)/);
  assert.match(source, /actorProfile\?\.active !== true \|\| actorProfile\?\.account_status !== "active"/);
  assert.match(source, /recipient\.active !== true[\s\S]*?recipient\.account_status !== "active"/);
});

test("new requests enforce recipient policy, active same-company membership and bilateral blocks", () => {
  assert.match(source, /canRequestConnection\(/);
  assert.match(source, /recipientPolicy: recipient\.connection_policy/);
  assert.match(source, /select\("id, active, account_status, connection_policy"\)/);
  assert.match(source, /from\("company_memberships"\)[\s\S]*\.eq\("status", "active"\)/);
  assert.match(source, /from\("user_blocks"\)[\s\S]*\.eq\("blocker_id", authData\.user\.id\)[\s\S]*\.eq\("blocked_id", recipientId\)/);
  assert.match(source, /\.eq\("blocker_id", recipientId\)\.eq\("blocked_id", authData\.user\.id\)/);
});

test("connection transitions are delegated to the state machine and guarded against races", () => {
  assert.match(source, /requesterProfile\.data\?\.active !== true/);
  assert.match(source, /recipientProfile\.data\?\.active !== true/);
  assert.match(source, /transitionConnection\(/);
  assert.match(source, /\.eq\("status", current\.status\)/);
  assert.match(source, /CONNECTION_CHANGED/);
});

test("connection endpoint never accepts client-supplied actor IDs", () => {
  assert.doesNotMatch(source, /body\?\.(actor_id|requester_id|user_id)/);
  assert.match(source, /"Cache-Control": "no-store"/);
});

test("social mutation endpoint is disabled by default until tenant cutover is approved", () => {
  assert.match(source, /Deno\.env\.get\("TENANT_CONNECTION_REQUESTS_ENABLED"\) !== "true"/);
  assert.match(source, /code: "CONNECTION_REQUESTS_NOT_ENABLED"/);
  assert.ok(source.indexOf("TENANT_CONNECTION_REQUESTS_ENABLED") < source.indexOf("createClient("));
});

test("acceptance revalidates the recipient privacy policy and active company membership", () => {
  assert.match(source, /requesterMemberships, recipientMemberships, blockForward/);
  assert.match(source, /requesterMemberships\.error \|\| recipientMemberships\.error/);
  assert.match(source, /recipientPolicy: recipientProfile\.data\.connection_policy/);
  assert.match(source, /code: "CONNECTION_POLICY_CHANGED"/);
  assert.match(source, /const stillAllowed = canRequestConnection\(/);
});
