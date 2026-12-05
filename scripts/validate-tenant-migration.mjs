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
