import fs from "node:fs";
import path from "node:path";

const failures = [];
const migrationPath = path.resolve(
  "supabase/migrations/20261205090000_add_company_membership_foundation.sql",
);
const ownershipPath = path.resolve(
  "supabase/migrations/20261205100000_add_company_ownership_columns.sql",
);
const sql = fs.readFileSync(migrationPath, "utf8");
const ownershipSql = fs.readFileSync(ownershipPath, "utf8");
const usernamePath = path.resolve(
  "supabase/migrations/20261205040000_enforce_global_unique_usernames.sql",
);
const usernameSql = fs.readFileSync(usernamePath, "utf8");

function requireMatch(source, pattern, message) {
  if (!pattern.test(source)) failures.push(message);
}

function forbidMatch(source, pattern, message) {
  if (pattern.test(source)) failures.push(message);
}

requireMatch(sql, /\bbegin\s*;/i, "Foundation migration must start with BEGIN.");
requireMatch(sql, /\bcommit\s*;/i, "Foundation migration must end with COMMIT.");
requireMatch(sql, /create table if not exists public\.companies\b/i, "Missing companies table.");
requireMatch(sql, /create table if not exists public\.company_memberships\b/i, "Missing company_memberships table.");
requireMatch(sql, /create table if not exists public\.company_settings_v2\b/i, "Missing company_settings_v2 table.");
requireMatch(sql, /lower\(btrim\(employee_code\)\)/i, "Employee codes must be normalized within each company.");
requireMatch(sql, /profiles\.username remains globally unique/i, "Global username uniqueness must remain untouched.");
requireMatch(usernameSql, /create unique index if not exists profiles_username_global_unique_idx\s+on public\.profiles \(lower\(btrim\(username\)\)\)/i, "Global case-insensitive username uniqueness migration is missing.");
requireMatch(usernameSql, /new\.username := lower\(btrim\(new\.username\)\)/i, "Username writes must be normalized server-side.");
requireMatch(sql, /case when p\.active then 'active' else 'suspended' end/i, "Existing account active state must be preserved.");
requireMatch(sql, /when p\.role in \('owner', 'admin', 'manager', 'employee'\) then p\.role/i, "Existing recognized company roles must be preserved during membership seed.");
requireMatch(sql, /where cs\.id = true/i, "Initial company must be seeded from the existing singleton settings row.");
requireMatch(sql, /alter table public\.companies enable row level security/i, "Companies table must enable RLS.");
requireMatch(sql, /alter table public\.company_memberships enable row level security/i, "Memberships table must enable RLS.");
requireMatch(sql, /alter table public\.company_settings_v2 enable row level security/i, "Tenant settings table must enable RLS.");
requireMatch(sql, /create policy company_memberships_read_self_or_company_admin/i, "Membership read policy is missing.");
requireMatch(sql, /create policy company_settings_v2_read_member/i, "Tenant settings member policy is missing.");
requireMatch(sql, /create or replace function public\.is_company_member\(p_company_id uuid\)[\s\S]*?security definer[\s\S]*?set search_path = ''[\s\S]*?set row_security = off/i, "Membership lookup must be a pinned SECURITY DEFINER helper with RLS bypass explicitly controlled.");
requireMatch(sql, /from public\.company_memberships m[\s\S]*?join public\.profiles p on p\.id = m\.profile_id[\s\S]*?and p\.active is true/i, "Membership helper must reject globally inactive profiles.");
requireMatch(sql, /from public\.company_memberships m[\s\S]*?join public\.profiles p on p\.id = m\.profile_id[\s\S]*?and p\.active is true[\s\S]*?m\.role = any \(p_roles\)/i, "Role helper must reject globally inactive profiles.");
requireMatch(sql, /join public\.companies c on c\.id = m\.company_id[\s\S]*?where c\.status = 'active'/i, "Membership and role helpers must reject suspended or closed companies.");
requireMatch(sql, /create or replace function public\.has_company_role\(p_company_id uuid, p_roles text\[\]\)[\s\S]*?security definer[\s\S]*?set search_path = ''[\s\S]*?set row_security = off/i, "Role lookup must be a pinned SECURITY DEFINER helper with RLS bypass explicitly controlled.");
requireMatch(sql, /revoke all on function public\.is_company_member\(uuid\) from public/i, "Membership helper must revoke default PUBLIC execution.");
requireMatch(sql, /revoke all on function public\.has_company_role\(uuid, text\[\]\) from public/i, "Role helper must revoke default PUBLIC execution.");
requireMatch(sql, /grant execute on function public\.is_company_member\(uuid\) to anon, authenticated/i, "Membership helper execution grants must be explicit.");
requireMatch(sql, /grant execute on function public\.has_company_role\(uuid, text\[\]\) to authenticated/i, "Role helper must be limited to authenticated users.");
requireMatch(sql, /grant update \(display_name, description, logo_url, cover_url, visibility, updated_at\) on public\.companies/i, "Company identity fields must not be client-editable.");
requireMatch(sql, /grant update \(address, latitude, longitude, allowed_radius_m, grace_minutes, break_minutes, timezone, work_start, work_end, manager_logo_url, employee_logo_url, updated_at\) on public\.company_settings_v2/i, "Tenant settings grants must exclude company_id.");

for (const pattern of [
  /\bdrop\s+table\b/i,
  /\bdrop\s+column\b/i,
  /\bdelete\s+from\b/i,
  /\btruncate\b/i,
  /\balter\s+table\s+public\.(profiles|company_settings)\b/i,
  /\bupdate\s+public\.(profiles|company_settings)\b/i,
]) {
  forbidMatch(sql, pattern, "Unsafe legacy-table mutation found: " + pattern);
}

requireMatch(ownershipSql, /\bbegin\s*;/i, "Ownership migration must start with BEGIN.");
requireMatch(ownershipSql, /\bcommit\s*;/i, "Ownership migration must end with COMMIT.");
requireMatch(ownershipSql, /v_company_count <> 1/i, "Ownership backfill must require exactly one initial company.");
requireMatch(ownershipSql, /add column if not exists company_id uuid/i, "Ownership migration must add nullable company_id columns.");
requireMatch(ownershipSql, /set company_id = \$1 where company_id is null/i, "Ownership migration must only fill missing company IDs.");
requireMatch(ownershipSql, /foreign key \(company_id\) references public\.companies\(id\) not valid/i, "Ownership migration must add company foreign keys.");
requireMatch(ownershipSql, /validate constraint/i, "Ownership migration must validate company foreign keys.");
requireMatch(ownershipSql, /create index if not exists/i, "Ownership migration must index company_id.");
requireMatch(ownershipSql, /create or replace function public\.set_legacy_company_id/i, "Legacy write guard function is missing.");
requireMatch(ownershipSql, /company-scoped writes are paused until tenant-aware application authorization is enabled/i, "Legacy write guard must fail closed when more than one company exists.");
requireMatch(ownershipSql, /create trigger trg_set_company_id before insert or update/i, "Legacy write guard triggers must be attached to tenant-owned tables.");

const tableArray = ownershipSql.match(/v_tables text\[\] := array\[([\s\S]*?)\n  \];/);
if (!tableArray) {
  failures.push("Ownership migration table inventory array is missing.");
} else {
  const names = [...tableArray[1].matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
  if (names.length !== 53 || new Set(names).size !== 53) {
    failures.push("Expected 53 unique tenant-owned tables; found " + names.length + " entries / " + new Set(names).size + " unique.");
  }
  for (const globalTable of ["profiles", "app_settings", "company_settings", "employee_chat_preferences", "employee_push_subscriptions"]) {
    if (names.includes(globalTable)) failures.push("Global/legacy table " + globalTable + " must not be blindly tenant-scoped.");
  }
}

for (const pattern of [
  /\bdrop\s+table\b/i,
  /\bdrop\s+column\b/i,
  /\bdelete\s+from\b/i,
  /\btruncate\b/i,
  /\balter\s+table\s+public\.(profiles|company_settings)\b/i,
]) {
  forbidMatch(ownershipSql, pattern, "Unsafe legacy-table mutation found: " + pattern);
}


// Professional profile RPCs must expose only opt-in, bounded public fields.
const professionalPath = path.resolve("supabase/migrations/20261205120000_add_professional_profiles_and_search.sql");
const professionalSql = fs.readFileSync(professionalPath, "utf8");
requireMatch(professionalSql, /avatar_url text check \(avatar_url is null or avatar_url ~\* '\^https:\/\/'\)/i, "Professional avatar URLs must be HTTPS-only.");
requireMatch(professionalSql, /cover_url text check \(cover_url is null or cover_url ~\* '\^https:\/\/'\)/i, "Professional cover URLs must be HTTPS-only.");
requireMatch(professionalSql, /length\(q\.s\) between 3 and 60/i, "Professional search query length must be bounded.");
requireMatch(professionalSql, /co\.membership_count = 1/i, "Professional search must not choose an arbitrary employer for multi-company people.");
requireMatch(professionalSql, /c\.status = 'active'[\s\S]*?c\.visibility = 'public'/i, "Professional employer data must be restricted to active public companies.");
requireMatch(professionalSql, /b\.blocker_id = p\.id and b\.blocked_id = \(select auth\.uid\(\)\)[\s\S]*?b\.blocker_id = \(select auth\.uid\(\)\) and b\.blocked_id = p\.id/i, "Professional search must enforce blocks in both directions.");
requireMatch(professionalSql, /create or replace function public\.list_my_blocked_professionals\(\)[\s\S]*?as \$blocked\$[\s\S]*?where b\.blocker_id = \(select auth\.uid\(\)\)[\s\S]*?\$blocked\$;/i, "Blocked-user listing must be caller-scoped and correctly dollar-quoted.");
requireMatch(professionalSql, /revoke all on function public\.list_my_blocked_professionals\(\) from public, anon/i, "Blocked-user listing must not be executable by anon or PUBLIC.");
requireMatch(professionalSql, /grant execute on function public\.list_my_blocked_professionals\(\) to authenticated/i, "Blocked-user listing must be granted only to authenticated users.");

// Stage 3 restrictive RLS must explicitly close anonymous API access, not only
// constrain authenticated members.
const rlsPath = path.resolve("supabase/migrations/20261205110000_add_tenant_restrictive_policies.sql");
const rlsSql = fs.readFileSync(rlsPath, "utf8");
requireMatch(rlsSql, /create policy tenant_isolation on public\.%I as restrictive for all to authenticated/i, "Tenant restrictive policy for authenticated users is missing.");
requireMatch(rlsSql, /with active_memberships as \([\s\S]*?where \(select count\(\*\) from active_memberships\) = 1/i, "Multi-company users must fail closed until an explicit company context is selected.");
requireMatch(rlsSql, /create policy tenant_deny_anon on public\.%I as restrictive for all to anon[\s\S]*?using \(false\) with check \(false\)/i, "Anonymous access must be explicitly denied on every tenant table.");

// Preserve operator-managed trigger states around the company_id backfill.
requireMatch(ownershipSql, /create temporary table tenant_backfill_trigger_state/i, "Backfill must snapshot trigger states.");
requireMatch(ownershipSql, /t\.tgenabled <> 'D'/i, "Backfill must record only triggers that were enabled before it runs.");
requireMatch(ownershipSql, /enable always trigger %I/i, "Backfill must restore ALWAYS triggers.");
requireMatch(ownershipSql, /enable replica trigger %I/i, "Backfill must restore REPLICA triggers.");
requireMatch(ownershipSql, /where table_name = v_table/i, "Backfill must restore only the saved trigger set.");

// Both membership and role checks must reject globally inactive people and
// suspended/closed companies; the role helper is security-sensitive too.
requireMatch(sql, /create or replace function public\.has_company_role\(p_company_id uuid, p_roles text\[\]\)[\s\S]*?join public\.companies c on c\.id = m\.company_id[\s\S]*?c\.status = 'active'[\s\S]*?p\.active is true/i, "Company role helper must reject inactive profiles and suspended companies.");

if (failures.length) {
  console.error("Tenant migration safety validation failed:");
  for (const failure of failures) console.error("- " + failure);
  process.exit(1);
}

console.log("Tenant migration safety validation passed (static checks only; no database was contacted).");
