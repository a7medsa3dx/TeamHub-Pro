# TEAMHUB PRO — Employee account and leave cutover audit

Date: 2026-12-10  
Branch: `feat/teamhub-pro-social-expansion`  
Status: read-only audit; no live Supabase changes or deployments.

## Findings

### Employee account list

- `loadEmployeeList()` still reads `profiles` directly and filters only `role = employee`.
- The selected employee is used by password reset, dashboard preview and leave-settings UI.
- It is a separate screen from the tenant-aware employee roster path already added to `loadEmployees()`; it has not been migrated to the company roster client.
- Once a user can belong to multiple companies, this global profile query is not a safe source for a company-specific employee list.

### Administrator password reset

- The browser request now includes `company_id` only when the company-context provider is enabled and the snapshot grants `open_dashboard` to an `owner` or `admin`.
- `admin-reset-employee-password` is server-gated by `TENANT_MEMBER_ADMIN_ENABLED`, resolves the actor using the supplied company, verifies the target membership belongs to that company, and limits the target role to `member`.
- The Edge Function has not been deployed and the feature gate remains disabled. The change is not live.

### Employee creation

- The existing `addEmployeeForm` still invokes `admin-create-employee` with `employee_code`, `full_name`, `username` and `password`, but does not send the selected `company_id`.
- The Edge Function is gated and supports server-side company resolution, but an administrator with multiple active company memberships needs an explicit selected company. The current form does not provide it.
- The Edge Function currently creates a global profile and then a company membership. This flow must be integration-tested for rollback, global username uniqueness and per-company employee-code uniqueness before activation.

### Leave settings

- `loadEmployeeLeaveSettings()` reads `employee_leave_settings` by `employee_id` only.
- Save uses `upsert(..., { onConflict: "employee_id" })` and does not carry a trusted company context.
- The tenant migration makes leave settings company-owned. The browser path therefore needs a company-authorized server endpoint or a reviewed RLS-safe composite-key implementation before activation.
- This path must preserve the existing monthly, annual and consecutive-day limits and refresh the relevant leave balance/history after a successful save.

### Username and self-service account update

- The current browser call to `employee-account-update` sends only `username`.
- The endpoint is gated by `TENANT_USERNAME_UPDATE_ENABLED` and resolves company context server-side; users with multiple active memberships need the selected company to be passed explicitly.
- Self-service password changes use Supabase Auth directly and are separate from the administrator password-reset endpoint.

## Required work before enabling member administration

1. Convert `loadEmployeeList()` to the selected-company roster and fail closed when tenant context is missing or invalid.
2. Add explicit company context to employee creation and username-update requests; validate the role and selected membership on the server.
3. Implement tenant-authorized leave-settings read/write behavior with the correct company-aware conflict key and regression tests.
4. Cover multiple-company admins, cross-company target rejection, suspended memberships, duplicate employee codes across companies, and rollback after partial account creation.
5. Only after the above is complete, review schema/RLS prerequisites and run integration tests with two synthetic companies in staging.

## Safety state

- Company-context bootstrap remains hard-disabled in the frontend.
- Member-administration and username-update Edge Function gates remain disabled.
- No SQL draft was applied, no live table or record was changed, no Edge Function was deployed, and PR #9 was not merged.


## Follow-up implementation — tenant-aware leave settings

- Added `company-member-leave-settings`, a server endpoint guarded by `TENANT_LEAVE_SETTINGS_ENABLED` (disabled unless explicitly configured).
- The endpoint authenticates the bearer token, resolves the selected company from the authenticated actor's active membership, restricts access to owner/admin, and verifies the target is a member of that same company.
- Reads filter by both `company_id` and `employee_id`; writes use the planned composite conflict key `company_id,employee_id`.
- Added a fail-closed browser client and connected the existing employee leave-settings read/save UI to it only when the company-context provider is enabled. The legacy path remains only while the provider is disabled.
- The separate employee account list now uses the selected-company admin roster when the provider is enabled; an enabled-path error does not fall back to a global profile query.
- Employee creation and username-update browser requests now include the selected `company_id` when tenant context is enabled; employee creation additionally requires an allowed owner/admin gate in the browser, with server-side authorization still authoritative.
- Added client, endpoint-contract and frontend cutover tests, and wired them into GitHub Actions.

### Remaining prerequisites

- `TENANT_LEAVE_SETTINGS_ENABLED` is not enabled and the Edge Function is not deployed.
- The company context provider remains hard-disabled in `index.html`.
- The endpoint assumes the reviewed tenant schema has `company_id` and the composite primary key on `employee_leave_settings`; the SQL draft has not been applied. Do not enable this endpoint until staging schema/RLS and two-company isolation tests pass.
- The account-list password reset and username update paths still require a complete explicit selected-company review; no production behavior has been activated.
