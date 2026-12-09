import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../supabase/drafts/20261209_atomic_connection_mutations.sql.draft", import.meta.url), "utf8");

test("atomic connection mutation draft is explicitly unapplied and transactional", () => {
  assert.match(sql, /DRAFT ONLY[\s\S]*NOT APPLIED/i);
  assert.match(sql, /\bbegin;/i);
  assert.match(sql.trimEnd(), /commit;$/i);
});

test("all connection actions run through one row-locking database function", () => {
  assert.match(sql, /function public\.mutate_user_connection/i);
  assert.match(sql, /for update/i);
  assert.match(sql, /returning \* into v_connection/i);
});

test("request and acceptance revalidate active accounts, policy, membership and bilateral blocks", () => {
  assert.match(sql, /account_status = 'active'/i);
  assert.match(sql, /connection_policy = 'any_teamhub_user'/i);
  assert.match(sql, /company_memberships a[\s\S]*company_memberships b/i);
  assert.match(sql, /from public\.user_blocks[\s\S]*blocker_id = p_actor_id[\s\S]*blocker_id = p_recipient_id/i);
  assert.match(sql, /CONNECTION_POLICY_CHANGED/);
});

test("only service_role can execute the trusted mutation function", () => {
  assert.match(sql, /revoke all on function public\.mutate_user_connection\(uuid,text,uuid,uuid\) from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.mutate_user_connection\(uuid,text,uuid,uuid\) to service_role/i);
});
