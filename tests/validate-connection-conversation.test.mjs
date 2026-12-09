  assert.match(source, /typeof limit !== "number" \\|\\| !Number\\.isInteger\\(limit\\) \\|\\| limit < 1 \\|\\| limit > 50/);
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../supabase/functions/connection-conversation/index.ts", import.meta.url), "utf8");

test("conversation read authenticates actor from the verified bearer token", () => {
  assert.match(source, /auth\.getUser\(authorization\.slice\(7\)\)/);
  assert.match(source, /p_actor_id: authData\.user\.id/);
  assert.doesNotMatch(source, /body\?\.(actor_id|sender_id|user_id)/);
});

test("conversation reads use the trusted RPC without direct table access", () => {
  assert.match(source, /admin\.rpc\("read_connection_messages"/);
  assert.match(source, /p_connection_id: body\.connection_id/);
  assert.match(source, /p_before_created_at: beforeCreatedAt/);
  assert.match(source, /p_before_message_id: beforeMessageId/);
  assert.match(source, /p_limit: limit/);
  assert.doesNotMatch(source, /\.from\("(connection_messages|connection_conversations|user_connections|user_blocks)"\)/);
});

test("conversation endpoint validates connection ID, paired cursor and bounded page size", () => {
  assert.match(source, /const UUID_RE =/);
  assert.match(source, /!UUID_RE\.test\(body\.connection_id\)/);
  assert.match(source, /beforeCreatedAt === null\) !== \(beforeMessageId === null/);
  assert.match(source, /Date\.parse\(beforeCreatedAt\)/);
  assert.match(source, /Number\.isInteger\(limit\)/);
});

test("conversation endpoint remains disabled until migration approval and application", () => {
  assert.match(source, /Deno\.env\.get\("TENANT_CONNECTION_MESSAGING_ENABLED"\) !== "true"/);
  assert.match(source, /CONNECTION_MESSAGING_NOT_ENABLED/);
  assert.ok(source.indexOf("TENANT_CONNECTION_MESSAGING_ENABLED") < source.indexOf("createClient("));
});

test("conversation responses are non-cacheable and validate the RPC result", () => {
  assert.match(source, /"Cache-Control": "no-store"/);
  assert.match(source, /Array\.isArray\(data\.messages\)/);
  assert.match(source, /typeof data\.has_more === "boolean"/);
  assert.match(source, /data\.next_cursor === null \|\| typeof data\.next_cursor === "object"/);
});
