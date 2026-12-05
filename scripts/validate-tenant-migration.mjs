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
const rlsPath = path.resolve("supabase/migrations/20261205110000_add_tenant_restrictive_policies.sql");
const rlsSql = fs.readFileSync(rlsPath, "utf8");
const professionalPath = path.resolve("supabase/migrations/20261205120000_add_professional_profiles_and_search.sql");
const professionalSql = fs.readFileSync(professionalPath, "utf8");
const roleCutoverPath = path.resolve("supabase/migrations/20261205130000_cutover_core_configuration_policies.sql");
const roleCutoverSql = fs.readFileSync(roleCutoverPath, "utf8");
const workforceCutoverPath = path.resolve("supabase/migrations/20261205140000_cutover_workforce_self_service_policies.sql");
const workforceCutoverSql = fs.readFileSync(workforceCutoverPath, "utf8");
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


requireMatch(rlsSql, /create table if not exists teamhub_private\.company_session_contexts/i, "Tenant context must be stored in a private, non-client-writable table.");
requireMatch(rlsSql, /session_id uuid primary key references auth\.sessions\(id\) on delete cascade/i, "Private tenant context must be tied to the actual Auth session.");
requireMatch(rlsSql, /revoke all on teamhub_private\.company_session_contexts from public, anon, authenticated/i, "Clients must not access or mutate private tenant context rows.");
requireMatch(rlsSql, /grant usage on schema teamhub_private to anon, authenticated/i, "RLS roles must be able to invoke the private helper without exposing the schema through PostgREST.");
requireMatch(rlsSql, /auth\.jwt\(\) \->> 'session_id'/i, "Tenant selection must be bound to the signed Auth session.");
requireMatch(rlsSql, /from auth\.sessions s[\s\S]*?s\.id = v_session_id and s\.user_id = v_profile_id/i, "Tenant context must reject revoked or mismatched Auth sessions.");
requireMatch(rlsSql, /create or replace function public\.set_current_company\(p_company_id uuid\)[\s\S]*?m\.company_id = p_company_id[\s\S]*?m\.status = 'active'[\s\S]*?c\.status = 'active'[\s\S]*?p\.active is true/i, "Company switching must validate active membership, company and global profile.");
requireMatch(rlsSql, /create or replace function teamhub_private\.has_current_company_role\(p_roles text\[\]\)[\s\S]*?m\.company_id = \(select teamhub_private\.current_company_id\(\)\)[\s\S]*?m\.role = any/i, "Role authorization helper must use the selected company's membership role.");
requireMatch(rlsSql, /v_membership_count = 1/i, "Automatic company selection is allowed only for a single active membership.");
requireMatch(rlsSql, /as restrictive for all to anon, authenticated/i, "Restrictive tenant policies must also cover anon to neutralize legacy anon policies.");
requireMatch(rlsSql, /company_id = \(select teamhub_private\.current_company_id\(\)\)/i, "Tenant RLS must bind rows to one selected company, not all memberships.");
requireMatch(rlsSql, /create policy company_memberships_selected_context[\s\S]*?profile_id = \(select auth\.uid\(\)\)[\s\S]*?company_id = \(select teamhub_private\.current_company_id\(\)\)/i, "Membership directory access must be self-global or selected-company-only.");
requireMatch(rlsSql, /create policy company_settings_v2_selected_context[\s\S]*?company_id = \(select teamhub_private\.current_company_id\(\)\)/i, "Tenant settings must be restricted to the selected session company.");
requireMatch(rlsSql, /create policy companies_selected_context_update[\s\S]*?id = \(select teamhub_private\.current_company_id\(\)\)/i, "Company metadata updates must be limited to the selected company.");
forbidMatch(rlsSql, /my_company_ids/i, "RLS must not expose every company membership in one session.");

requireMatch(professionalSql, /public_company_id uuid references public\.companies\(id\)/i, "Professional profile must store an explicit company disclosure choice.");
requireMatch(professionalSql, /m\.company_id = pp\.public_company_id/i, "Professional company/job disclosure must match the selected company membership.");
requireMatch(professionalSql, /c\.visibility = 'public'/i, "Professional search must hide private companies.");
requireMatch(professionalSql, /p\.active is true/i, "Professional search must exclude globally inactive profiles.");
requireMatch(professionalSql, /create or replace function public\.list_my_professional_blocks/i, "Users need a server-side list of their own blocked accounts.");
requireMatch(professionalSql, /b\.blocker_id = \(select auth\.uid\(\)\)/i, "Blocked-account listing must be scoped to the authenticated blocker.");


requireMatch(roleCutoverSql, /v_tables text\[\] := array\[[\s\S]*'ad_campaigns'[\s\S]*'application_types'[\s\S]*'attendance_deduction_settings'[\s\S]*'daily_report_deduction_settings'[\s\S]*'monthly_company_targets'[\s\S]*'work_schedules'/i, "All six reviewed configuration tables must be included in the membership-role cutover.");
requireMatch(roleCutoverSql, /create policy active_account_required on public\.%I as restrictive[\s\S]*?teamhub_private\.has_current_company_role/i, "The dynamic active-account policy must use selected membership roles.");
requireMatch(roleCutoverSql, /create policy "owner manages campaigns"[\s\S]*?teamhub_private\.has_current_company_role/i, "Campaign management must use selected company owner membership.");
requireMatch(roleCutoverSql, /create policy "Read own schedule or owner reads all"[\s\S]*?employee_id = \(select auth\.uid\(\)\)/i, "Work schedule self-visibility must remain intact.");
forbidMatch(roleCutoverSql, /is_owner\(\)|is_active_employee\(\)|is_primary_owner\(\)/i, "Core configuration role cutover must not depend on global legacy role helpers.");


requireMatch(workforceCutoverSql, /v_tables text\[\] := array\[[\s\S]*'attendance'[\s\S]*'monthly_employee_targets'[\s\S]*'employee_leave_settings'[\s\S]*'employee_days_off'[\s\S]*'employee_deductions'[\s\S]*'employee_deduction_notifications'[\s\S]*'employee_work_schedules'/i, "All seven workforce tables must be included in the membership-role cutover.");
requireMatch(workforceCutoverSql, /create policy "Read own attendance or owner reads all"[\s\S]*?employee_id = \(select auth\.uid\(\)\)/i, "Attendance employee self-read must be preserved.");
requireMatch(workforceCutoverSql, /create policy employee_read_own_deduction_notifications[\s\S]*?employee_id = \(select auth\.uid\(\)\)/i, "Deduction notification self-read must be preserved.");
forbidMatch(workforceCutoverSql, /is_owner\(\)|is_active_employee\(\)|is_primary_owner\(\)/i, "Workforce policy cutover must not depend on global legacy role helpers.");

if (failures.length) {
  console.error("Tenant migration safety validation failed:");
  for (const failure of failures) console.error("- " + failure);
  process.exit(1);
}

console.log("Tenant migration safety validation passed (static checks only; no database was contacted).");
