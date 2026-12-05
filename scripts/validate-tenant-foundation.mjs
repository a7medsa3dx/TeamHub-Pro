import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const sql = readFileSync(new URL('../supabase/tenant-foundation/001_tenant_core.proposed.sql', import.meta.url), 'utf8');
const tests = readFileSync(new URL('../supabase/tenant-foundation/tests/001_schema_contract.sql', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../supabase/tenant-foundation/README.md', import.meta.url), 'utf8');

const requiredTables = [
  'companies', 'company_roles', 'company_memberships', 'role_permissions',
  'departments', 'teams', 'projects'
];

for (const table of requiredTables) {
  assert.match(sql, new RegExp('create table public\\.' + table + '\\s*\\(', 'i'), `Missing table: ${table}`);
  assert.match(sql, new RegExp('alter table public\\.' + table + ' enable row level security', 'i'), `RLS not enabled: ${table}`);
  assert.match(sql, new RegExp('grant select on public\\.[\\s\\S]*?\\b' + table + '\\b', 'i'), `Authenticated read grant missing: ${table}`);
}

assert.match(sql, /unique\\s*\\(company_id, employee_code\\)/i, 'Employee code must be unique within a company');
assert.doesNotMatch(sql, /EMP00\\[1-5\\]|EMP001.*EMP005/i, 'Legacy EMP001-EMP005 hard limit must not return');
assert.match(sql, /foreign key \\(company_id, role_id\\)/i, 'Role FK must be company-scoped');
assert.match(sql, /foreign key \\(company_id, department_id, team_id\\)/i, 'Team FK must be company-scoped');
assert.match(sql, /auth\\.uid\\(\\)/i, 'Permission helper must use auth.uid()');
assert.match(sql, /security definer/i, 'Permission helper must be SECURITY DEFINER');
assert.match(sql, /set search_path = pg_catalog/i, 'Permission helper must pin search_path');
assert.match(sql, /revoke all on function private\\.has_company_permission\\(uuid, text\\) from public, anon/i, 'Permission helper must not be executable by PUBLIC/anon');
assert.match(sql, /grant execute on function private\\.has_company_permission\\(uuid, text\\) to authenticated/i, 'Authenticated must be able to evaluate permission policies');
assert.doesNotMatch(sql, /grant all|to anon/i, 'Tenant foundation must not grant broad or anonymous access');
assert.match(tests, /tenant_contract/i, 'Database schema contract test block is missing');
assert.match(readme, /Not a production migration/i, 'Proposal must be clearly marked non-production');
assert.match(readme, /Required staging tests/i, 'Staging test requirements must be documented');

console.log(`Validated ${requiredTables.length} tenant tables, RLS declarations, scoped keys, permission helper safeguards, and staging-only guardrails.`);
