import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const createEmployee = readFileSync(new URL('../supabase/functions/admin-create-employee/index.ts', import.meta.url), 'utf8');
const tenantSql = readFileSync(new URL('../supabase/tenant-foundation/001_tenant_core.proposed.sql', import.meta.url), 'utf8');
const membershipSql = readFileSync(new URL('../supabase/tenant-foundation/005_membership_lifecycle.proposed.sql', import.meta.url), 'utf8');
const tenantTests = readFileSync(new URL('../supabase/tenant-foundation/tests/006_authorization_negative.sql', import.meta.url), 'utf8');
const register = readFileSync(new URL('../docs/legacy-constraints-register.md', import.meta.url), 'utf8');

// The UI may show EMP001 as an example, but it must not enumerate or cap real users.
assert.doesNotMatch(html, /const\s+STAFF_ORDER\s*=/, 'Employee ordering must not be hard-coded to a fixed staff roster');
assert.doesNotMatch(html, /\^EMP00\[1-5\]\$/, 'Frontend must not enforce the old five-employee code ceiling');
assert.match(html, /employee_code.{0,120}3,20|3,20.{0,120}employee_code/s, 'Frontend must retain generic employee-code validation');

// Legacy compatibility function is still present but its new branch implementation must be unbounded by a fixed roster.
assert.match(createEmployee, /\^\[A-Z0-9_-\]\{3,20\}\$/, 'Employee creation must accept general 3-20 character company codes');
assert.doesNotMatch(createEmployee, /EMP00\[1-5\]|EMP001.*EMP005/i, 'Employee creation must not reintroduce the five-account ceiling');

// Company-scoped identity is enforced by the database key, not just a frontend check.
assert.match(tenantSql, /unique\s*\(company_id, employee_code\)/i, 'Employee code uniqueness must be company-scoped');
assert.match(membershipSql, /\^\[A-Z0-9_-\]\{3,20\}\$/, 'Membership invitation must allow generic employee codes');
assert.match(tenantTests, /Same employee code was not accepted in two different companies/i, 'Cross-company duplicate employee-code test is required');
assert.match(tenantTests, /Duplicate employee code within one company was accepted/i, 'Within-company duplicate employee-code rejection test is required');
assert.match(register, /Attendance schedules[\s\S]*EMP001–EMP005/i, 'Legacy attendance schedule ceiling must remain documented until coordinated replacement');
assert.match(register, /Cutover safety/i, 'Production cutover safety requirements must remain documented');

console.log('Validated removal of fixed five-person UI ordering and company-scoped employee-code expansion contracts.');
