import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../supabase/functions/employee-account-update/index.ts", import.meta.url), "utf8");

test("tenant username updates are disabled until the identity cutover is explicitly enabled", () => {
  assert.match(source, /Deno\\.env\\.get\\("TENANT_USERNAME_UPDATE_ENABLED"\\) !== "true"/);
  assert.match(source, /code: "USERNAME_UPDATE_NOT_ENABLED"/);
  const gate = source.indexOf('Deno.env.get("TENANT_USERNAME_UPDATE_ENABLED")');
  const boundedReader = source.indexOf("readLimitedRequestBody(req, 8192)");
  assert.ok(gate > source.indexOf('req.method !== "POST"'));
  assert.ok(boundedReader > gate, "feature gate must run before request body parsing");
  assert.equal(source.includes("await req.json()"), false, "unbounded JSON parsing must not be reintroduced");
  assert.ok(gate < source.indexOf("createClient("));
});

test("username collision lookup remains global across companies", () => {
  assert.match(source, /\\.from\\("profiles"\\)[\\s\\S]*?\\.eq\\("username", username\\)/);
  assert.doesNotMatch(source, /\\.from\\("profiles"\\)[^;]*\\.eq\\("company_id"/);
  assert.match(source, /\\.update\\(\\{ username \\}\\)[\\s\\S]*?\\.eq\\("id", authData\\.user\\.id\\)/);
});
