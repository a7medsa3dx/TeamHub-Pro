import fs from "node:fs";
import path from "node:path";

const migrationPath = path.resolve(
  "supabase/migrations/20261205090000_add_company_membership_foundation.sql",
);
const sql = fs.readFileSync(migrationPath, "utf8");
const failures = [];

function requireMatch(pattern, message) {
  if (!pattern.test(sql)) failures.push(message);
}

function forbidMatch(pattern, message) {
  if (pattern.test(sql)) failures.push(message);
}

requireMatch(/^\s*begin\s*;/i, "Migration must start with BEGIN.");
requireMatch(/commit\s*;\s*$/i, "Migration must end with COMMIT.");
requireMatch(/create table if not exists public\.companies\b/i, "Missing companies table.");
requireMatch(/create table if not exists public\.company_memberships\b/i, "Missing company_memberships table.");
requireMatch(/create table if not exists public\.company_settings_v2\b/i, "Missing company_settings_v2 table.");
requireMatch(/lower\(btrim\(employee_code\)\)/i, "Employee codes must be normalized within each company.");
requireMatch(/lower\(btrim\(username\)\)/i, "Do not weaken the global username normalization contract.");
requireMatch(/case when p\.active then 'active' else 'suspended' end/i, "Existing account active state must be preserved.");
requireMatch(/where cs\.id = true/i, "Initial company must be seeded from the existing singleton settings row.");
requireMatch(/alter table public\.companies enable row level security/i, "Companies table must enable RLS.");
requireMatch(/alter table public\.company_memberships enable row level security/i, "Memberships table must enable RLS.");
requireMatch(/alter table public\.company_settings_v2 enable row level security/i, "Tenant settings table must enable RLS.");
requireMatch(/create policy company_memberships_read_self_or_company_admin/i, "Membership read policy is missing.");
requireMatch(/create policy company_settings_v2_read_member/i, "Tenant settings member policy is missing.");

forbidMatch(/\bdrop\s+table\b/i, "Foundation migration must not drop tables.");
forbidMatch(/\bdrop\s+column\b/i, "Foundation migration must not drop columns.");
forbidMatch(/\bdelete\s+from\b/i, "Foundation migration must not delete existing data.");
forbidMatch(/\btruncate\b/i, "Foundation migration must not truncate data.");
forbidMatch(/\balter\s+table\s+public\.(profiles|company_settings)\b/i, "Foundation migration must not alter legacy identity/settings tables.");
forbidMatch(/\bupdate\s+public\.(profiles|company_settings)\b/i, "Foundation migration must not rewrite legacy identity/settings rows.");

if (failures.length) {
  console.error("Tenant migration safety validation failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("Tenant migration safety validation passed (static checks only; no database was contacted).");

const ownershipPath = path.resolve(
  "supabase/migrations/20261205100000_add_company_ownership_columns.sql",
);
const ownershipSql = fs.readFileSync(ownershipPath, "utf8");

function requireOwnershipMatch(pattern, message) {
  if (!pattern.test(ownershipSql)) failures.push(message);
}

function forbidOwnershipMatch(pattern, message) {
  if (pattern.test(ownershipSql)) failures.push(message);
}

requireOwnershipMatch(/^\\s*begin\\s*;/i, "Ownership migration must start with BEGIN.");
requireOwnershipMatch(/commit\\s*;\\s*$/i, "Ownership migration must end with COMMIT.");
requireOwnershipMatch(/v_company_count <> 1/i, "Ownership backfill must require exactly one initial company.");
requireOwnershipMatch(/add column if not exists company_id uuid/i, "Ownership migration must add nullable company_id columns.");
requireOwnershipMatch(/set company_id = \\$1 where company_id is null/i, "Ownership migration must only fill missing company IDs.");
requireOwnershipMatch(/foreign key \\(company_id\\) references public\\.companies\\(id\\) not valid/i, "Ownership migration must add company foreign keys.");
requireOwnershipMatch(/validate constraint/i, "Ownership migration must validate company foreign keys.");
requireOwnershipMatch(/create index if not exists/i, "Ownership migration must index company_id.");

const tableArray = ownershipSql.match(/v_tables text\\[\\] := array\\[([\\s\\S]*?)\\n  \\];/);
if (!tableArray) {
  failures.push("Ownership migration table inventory array is missing.");
} else {
  const names = [...tableArray[1].matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
  if (names.length !== 53 || new Set(names).size !== 53) {
    failures.push(`Expected 53 unique tenant-owned tables; found ${names.length} entries / ${new Set(names).size} unique.`);
  }
  for (const globalTable of ["profiles", "app_settings", "company_settings", "employee_chat_preferences", "employee_push_subscriptions"]) {
    if (names.includes(globalTable)) failures.push(`Global/legacy table ${globalTable} must not be blindly tenant-scoped.`);
  }
}

forbidOwnershipMatch(/\\bdrop\\s+table\\b/i, "Ownership migration must not drop tables.");
forbidOwnershipMatch(/\\bdrop\\s+column\\b/i, "Ownership migration must not drop columns.");
forbidOwnershipMatch(/\\bdelete\\s+from\\b/i, "Ownership migration must not delete existing data.");
forbidOwnershipMatch(/\\btruncate\\b/i, "Ownership migration must not truncate data.");
forbidOwnershipMatch(/\\balter\\s+table\\s+public\\.(profiles|company_settings)\\b/i, "Ownership migration must not alter legacy identity/settings tables.");
