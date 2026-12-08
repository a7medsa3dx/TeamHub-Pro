import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(
  new URL("../supabase/drafts/20261207_company_invitations_foundation.sql.draft", import.meta.url),
  "utf8",
);
const auth = readFileSync(
  new URL("../supabase/functions/_shared/tenant-auth.ts", import.meta.url),
  "utf8",
);

test("company invitation schema is draft-only and has no browser access", () => {
  assert.match(sql, /DRAFT ONLY/i);
  assert.match(sql, /begin;[\s\S]*commit;/i);
  assert.match(sql, /alter table public\.company_invitations enable row level security/i);
  assert.match(sql, /revoke all on public\.company_invitations from public, anon, authenticated/i);
  assert.doesNotMatch(sql, /create policy/i);
});

test("invitation records are company-scoped and have one pending invite per email", () => {
  assert.match(sql, /company_id uuid not null references public\.companies/i);
  assert.match(sql, /unique index if not exists company_invitations_one_pending_email_uidx[\s\S]*company_id, email[\s\S]*where status = 'pending'/i);
  assert.match(sql, /foreign key \(company_id, team_id\)[\s\S]*references public\.company_teams\(company_id, id\)/i);
  assert.match(sql, /expires_at timestamptz not null/i);
  assert.ok(sql.includes("token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}"));
});

test("invitation schema excludes owner and platform super admin roles", () => {
  assert.match(sql, /invited_role in \('admin','manager','team_leader','member'\)/i);
  assert.match(sql, /invited_role <> 'team_leader' or team_id is not null/i);
  assert.match(sql, /status in \('pending','accepted','revoked','expired'\)/i);
});

test("server-side invitation authorization is least privilege", () => {
  assert.match(auth, /export function canInviteCompanyMember/);
  assert.match(auth, /actor\.role === "owner"[\s\S]*\["admin", "manager", "team_leader", "member"\]/);
  assert.match(auth, /actor\.role === "admin"[\s\S]*\["manager", "team_leader", "member"\]/);
  assert.match(auth, /actor\.role === "manager"[\s\S]*\["team_leader", "member"\]/);
  assert.match(auth, /return invitedRole === "member"[\s\S]*actorTeamIds\.includes\(invitedTeamId\)/);
});
)"));
});

test("invitation schema excludes owner and platform super admin roles", () => {
  assert.match(sql, /invited_role in \('admin','manager','team_leader','member'\)/i);
  assert.match(sql, /invited_role <> 'team_leader' or team_id is not null/i);
  assert.match(sql, /status in \('pending','accepted','revoked','expired'\)/i);
});

test("server-side invitation authorization is least privilege", () => {
  assert.match(auth, /export function canInviteCompanyMember/);
  assert.match(auth, /actor\.role === "owner"[\s\S]*\["admin", "manager", "team_leader", "member"\]/);
  assert.match(auth, /actor\.role === "admin"[\s\S]*\["manager", "team_leader", "member"\]/);
  assert.match(auth, /actor\.role === "manager"[\s\S]*\["team_leader", "member"\]/);
  assert.match(auth, /return invitedRole === "member"[\s\S]*actorTeamIds\.includes\(invitedTeamId\)/);
});
