import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const sql = readFileSync(new URL('../supabase/tenant-foundation/001_tenant_core.proposed.sql', import.meta.url), 'utf8');
const tests = readFileSync(new URL('../supabase/tenant-foundation/tests/001_schema_contract.sql', import.meta.url), 'utf8');
const onboarding = readFileSync(new URL('../supabase/tenant-foundation/002_company_onboarding.proposed.sql', import.meta.url), 'utf8');
const platformAdmin = readFileSync(new URL('../supabase/tenant-foundation/003_platform_admin.proposed.sql', import.meta.url), 'utf8');
const membershipLifecycle = readFileSync(new URL('../supabase/tenant-foundation/005_membership_lifecycle.proposed.sql', import.meta.url), 'utf8');
const attendance = readFileSync(new URL('../supabase/tenant-foundation/006_attendance_policy.proposed.sql', import.meta.url), 'utf8');
const attendanceActions = readFileSync(new URL('../supabase/tenant-foundation/007_attendance_actions.proposed.sql', import.meta.url), 'utf8');
const managerControls = readFileSync(new URL('../supabase/tenant-foundation/008_manager_controls_and_ui.proposed.sql', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../supabase/tenant-foundation/README.md', import.meta.url), 'utf8');

const requiredTables = [
  'companies', 'company_roles', 'company_memberships', 'role_permissions',
  'departments', 'teams', 'projects'
];

for (const table of requiredTables) {
  assert.ok(sql.includes(`create table public.${table} (`), `Missing table: ${table}`);
  assert.ok(sql.includes(`alter table public.${table} enable row level security`), `RLS not enabled: ${table}`);
  assert.ok(sql.includes(table), `Missing tenant table declaration: ${table}`);
}

assert.match(sql, /unique\s*\(company_id, employee_code\)/i, 'Employee code must be unique within a company');
assert.doesNotMatch(sql, /EMP00\[1-5\]|EMP001.*EMP005/i, 'Legacy EMP001-EMP005 hard limit must not return');
assert.match(sql, /foreign key \(company_id, role_id\)/i, 'Role FK must be company-scoped');
assert.match(sql, /foreign key \(company_id, department_id, team_id\)/i, 'Team FK must be company-scoped');
assert.match(sql, /auth\.uid\(\)/i, 'Permission helper must use auth.uid()');
assert.match(sql, /security definer/i, 'Permission helper must be SECURITY DEFINER');
assert.match(sql, /set search_path = pg_catalog/i, 'Permission helper must pin search_path');
assert.match(sql, /revoke all on function private\.has_company_permission\(uuid, text\) from public, anon/i, 'Permission helper must not be executable by PUBLIC/anon');
assert.match(sql, /grant execute on function private\.has_company_permission\(uuid, text\) to authenticated/i, 'Authenticated must be able to evaluate permission policies');
assert.doesNotMatch(sql, /grant all|to anon/i, 'Tenant foundation must not grant broad or anonymous access');
assert.match(tests, /tenant_contract/i, 'Database schema contract test block is missing');
assert.match(onboarding, /security definer/i, 'Company onboarding RPC must use a controlled server-side execution context');
assert.match(onboarding, /auth\.uid\(\)/i, 'Company onboarding RPC must derive the caller from auth.uid()');
assert.match(onboarding, /revoke all on function public\.request_company_onboarding/i, 'Company onboarding RPC must revoke default PUBLIC execution');
assert.match(onboarding, /grant execute on function public\.request_company_onboarding[\s\S]*to authenticated/i, 'Company onboarding RPC must be limited to authenticated users');
assert.doesNotMatch(onboarding, /grant execute on function public\.request_company_onboarding[\s\S]*to anon/i, 'Anonymous users must not execute company onboarding');
assert.match(platformAdmin, /create table private\.platform_admins/i, 'Platform administrators must use a separate protected registry');
assert.match(platformAdmin, /security definer/i, 'Platform operations must use controlled server-side execution');
assert.match(platformAdmin, /private\.is_platform_admin\(\)/i, 'Platform operations must check the protected platform-admin registry');
assert.match(platformAdmin, /grant select, insert, update, delete[\s\S]*to service_role/i, 'Only the service role may administer platform-admin registry rows');
assert.match(platformAdmin, /revoke all on function public\.review_company_onboarding[\s\S]*from public, anon/i, 'Company review function must revoke PUBLIC/anon execution');
assert.match(platformAdmin, /grant execute on function public\.review_company_onboarding[\s\S]*to authenticated/i, 'Authenticated review calls must be guarded by platform-admin checks');
assert.match(membershipLifecycle, /private\.company_membership_audit/i, 'Membership lifecycle must write to a protected audit table');
assert.match(membershipLifecycle, /private\.has_company_permission\(p_company_id, 'members\.manage'\)/i, 'Membership changes must require members.manage');
assert.match(membershipLifecycle, /private\.has_company_permission\(p_company_id, 'roles\.manage'\)/i, 'Role changes must require roles.manage');
assert.match(membershipLifecycle, /You cannot assign permissions you do not hold yourself/i, 'Role delegation must prevent privilege escalation');
assert.match(membershipLifecycle, /The last active company owner cannot be suspended or removed/i, 'Membership status changes must protect the last active owner');
assert.match(membershipLifecycle, /The last active company owner cannot be demoted/i, 'Role changes must protect the last active owner');
assert.match(membershipLifecycle, /revoke all on function public\.invite_company_member[\s\S]*from public, anon/i, 'Membership invitation RPC must revoke PUBLIC/anon execution');
assert.match(membershipLifecycle, /grant execute on function public\.invite_company_member[\s\S]*to authenticated/i, 'Membership invitation RPC must be available only to authenticated callers with server-side permission checks');
assert.match(attendance, /create table public\.company_attendance_policies/i, 'Attendance policy must be company-scoped');
assert.match(attendance, /create table public\.membership_work_schedules/i, 'Work schedules must be membership-scoped');
assert.match(attendance, /unique \(company_id, membership_id, weekday, valid_from\)/i, 'Schedules must support independent effective-dated weekdays per membership');
assert.match(attendance, /office_radius_m integer not null/i, 'Office radius must be independently configurable per company');
assert.match(attendance, /private\.has_company_permission\(company_id, 'attendance\.read'\)/i, 'Attendance reads must be permission-gated');
assert.match(attendance, /No direct client writes/i, 'Attendance writes must remain server-controlled');
assert.match(attendanceActions, /create or replace function public\.perform_company_attendance_action/i, 'Atomic attendance action RPC is required');
assert.match(attendanceActions, /auth\.uid\(\)/i, 'Attendance RPC must derive the actor from the authenticated session');
assert.match(attendanceActions, /private\.has_company_permission\(p_company_id, 'attendance\.offsite'\)/i, 'Offsite check-in must require a server-side permission');
assert.match(attendanceActions, /pg_advisory_xact_lock/i, 'Attendance state transitions must serialize per membership and work date');
assert.match(attendanceActions, /max_gps_accuracy_m/i, 'Attendance RPC must enforce company GPS accuracy');
assert.match(attendanceActions, /office_radius_m/i, 'Attendance RPC must enforce company geofence radius');
assert.match(attendanceActions, /revoke all on function public\.perform_company_attendance_action[\s\S]*from public, anon/i, 'Attendance RPC must revoke PUBLIC/anon execution');
assert.match(attendanceActions, /grant execute on function public\.perform_company_attendance_action[\s\S]*to authenticated/i, 'Attendance RPC must be authenticated only');
assert.match(managerControls, /create table public\.membership_attendance_controls/i, 'Per-membership attendance requirement control is required');
assert.match(managerControls, /attendance\.policy\.manage/i, 'Company geofence updates must be permission-gated');
assert.match(managerControls, /create table private\.company_permission_audit/i, 'Permission delegation must be audited');
assert.match(managerControls, /create or replace function public\.set_company_role_permission/i, 'Manager permission delegation RPC is required');
assert.match(managerControls, /You cannot delegate a permission you do not hold/i, 'Permission delegation must prevent escalation');
assert.match(managerControls, /p_permission_key like 'platform\.%'/i, 'Company roles must not delegate platform permissions');
assert.match(managerControls, /Only an authorized company manager can change attendance requirements/i, 'Attendance exemptions must be manager-controlled');
assert.match(managerControls, /create table public\.company_ui_component_settings/i, 'Role-aware UI component settings are required');
assert.match(managerControls, /placement text not null/i, 'UI components must support configurable placement');
assert.match(managerControls, /display_order smallint/i, 'UI components must support configurable ordering');
assert.match(managerControls, /company\.ui\.configure_team/i, 'Team leaders must have a separately delegated team-only UI permission');
assert.match(managerControls, /p_target_team_id <> v_actor_team_id/i, 'Team leader UI changes must be restricted to their own team');
assert.match(managerControls, /jsonb_each_text/i, 'UI style values must be validated against safe tokens');
assert.match(managerControls, /revoke all on function public\.set_company_ui_component_setting[\s\S]*from public, anon/i, 'UI configuration RPC must revoke PUBLIC/anon execution');
assert.match(managerControls, /grant execute on function public\.set_company_ui_component_setting\(uuid,text,boolean,text,jsonb,uuid,uuid,uuid,integer,text\)[\s\S]*to authenticated/i, 'UI configuration RPC must be authenticated only');
assert.match(readme, /Not a production migration/i, 'Proposal must be clearly marked non-production');
assert.match(readme, /Required staging tests/i, 'Staging test requirements must be documented');

console.log(`Validated ${requiredTables.length} tenant tables, RLS declarations, scoped keys, permission helper safeguards, and staging-only guardrails.`);
