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

function requireMatch(source, pattern, message) {
  if (!pattern.test(source)) failures.push(message);
}

function forbidMatch(source, pattern, message) {
  if (pattern.test(source)) failures.push(message);
}

requireMatch(sql, /^\s*begin\s*;/i, "Foundation migration must start with BEGIN.");
requireMatch(sql, /commit\s*;\s*$/i, "Foundation migration must end with COMMIT.");
requireMatch(sql, /create table if not exists public\.companies\b/i, "Missing companies table.");
requireMatch(sql, /create table if not exists public\.company_memberships\b/i, "Missing company_memberships table.");
requireMatch(sql, /create table if not exists public\.company_settings_v2\b/i, "Missing company_settings_v2 table.");
requireMatch(sql, /lower\(btrim\(employee_code\)\)/i, "Employee codes must be normalized within each company.");
requireMatch(sql, /lower\(btrim\(username\)\)/i, "Do not weaken the global username normalization contract.");
requireMatch(sql, /case when p\.active then 'active' else 'suspended' end/i, "Existing account active state must be preserved.");
requireMatch(sql, /where cs\.id = true/i, "Initial company must be seeded from the existing singleton settings row.");
requireMatch(sql, /alter table public\.companies enable row level security/i, "Companies table must enable RLS.");
requireMatch(sql, /alter table public\.company_memberships enable row level security/i, "Memberships table must enable RLS.");
requireMatch(sql, /alter table public\.company_settings_v2 enable row level security/i, "Tenant settings table must enable RLS.");
requireMatch(sql, /create policy company_memberships_read_self_or_company_admin/i, "Membership read policy is missing.");
requireMatch(sql, /create policy company_settings_v2_read_member/i, "Tenant settings member policy is missing.");

for (const pattern of [
  /\bdrop\s+table\b/i,
  /\bdrop\s+column\b/i,
  /\bdelete\s+from\b/i,
  /\btruncate\b/i,
  /\balter\s+table\s+public\.(profiles|company_settings)\b/i,
  /\bupdate\s+public\.(profiles|company_settings)\b/i,
]) {
  forbidMatch(sql, pattern, \`Unsafe legacy-table mutation found: \${pattern}\`);
}

requireMatch(ownershipSql, /^\s*begin\s*;/i, "Ownership migration must start with BEGIN.");
requireMatch(ownershipSql, /commit\s*;\s*$/i, "Ownership migration must end with COMMIT.");
requireMatch(ownershipSql, /v_company_count <> 1/i, "Ownership backfill must require exactly one initial company.");
requireMatch(ownershipSql, /add column if not exists company_id uuid/i, "Ownership migration must add nullable company_id columns.");
requireMatch(ownershipSql, /set company_id = \$1 where company_id is null/i, "Ownership migration must only fill missing company IDs.");
requireMatch(ownershipSql, /foreign key \(company_id\) references public\.companies\(id\) not valid/i, "Ownership migration must add company foreign keys.");
requireMatch(ownershipSql, /validate constraint/i, "Ownership migration must validate company foreign keys.");
requireMatch(ownershipSql, /create index if not exists/i, "Ownership migration must index company_id.");
requireMatch(ownershipSql, /create or replace function public\\.set_legacy_company_id/i, "Legacy write guard function is missing.");
requireMatch(ownershipSql, /company-scoped writes are paused until tenant-aware application authorization is enabled/i, "Legacy write guard must fail closed when more than one company exists.");
requireMatch(ownershipSql, /create trigger trg_set_company_id before insert or update/i, "Legacy write guard triggers must be attached to tenant-owned tables.");

const tableArray = ownershipSql.match(/v_tables text\[\] := array\[([\s\S]*?)\n  \];/);
if (!tableArray) {
  failures.push("Ownership migration table inventory array is missing.");
} else {
  const names = [...tableArray[1].matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
  if (names.length !== 53 || new Set(names).size !== 53) {
    failures.push(\`Expected 53 unique tenant-owned tables; found \${names.length} entries / \${new Set(names).size} unique.\`);
  }
  for (const globalTable of ["profiles", "app_settings", "company_settings", "employee_chat_preferences", "employee_push_subscriptions"]) {
    if (names.includes(globalTable)) failures.push(\`Global/legacy table \${globalTable} must not be blindly tenant-scoped.\`);
  }
}

for (const pattern of [
  /\bdrop\s+table\b/i,
  /\bdrop\s+column\b/i,
  /\bdelete\s+from\b/i,
  /\btruncate\b/i,
  /\balter\s+table\s+public\.(profiles|company_settings)\b/i,
]) {
  forbidMatch(ownershipSql, pattern, \`Unsafe legacy-table mutation found: \${pattern}\`);
}

if (failures.length) {
  console.error("Tenant migration safety validation failed:");
  for (const failure of failures) console.error(\`- \${failure}\`);
  process.exit(1);
}

console.log("Tenant migration safety validation passed (static checks only; no database was contacted).");
