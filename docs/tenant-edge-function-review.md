# Edge Function tenant-isolation review

Status: source review on `feat/platform-expansion-foundation`; no deployed function changed.
Date: 2026-12-05

## Executive finding

All seven tracked Edge Functions predate the tenant membership model. They currently use the global `profiles` fields (`role`, `active`, `employee_code`) and/or service-role queries that bypass RLS. They must not be treated as tenant-safe merely because the current deployment serves one company. This review deliberately does not patch them before the membership schema and trusted active-company context exist.

## Function-by-function review

| Function | Current authority/data path | Tenant work required |
|---|---|---|
| `employee-login` | Looks up global profile by globally unique username, then maps global employee_code to a synthetic Auth email; checks global `profiles.active` | Authenticate global person first, then resolve the requested/selected company membership on the server; reject suspended/non-member access without changing the global username login invariant. Avoid returning company employee_code as global identity. |
| `employee-account-update` | Authenticates bearer token, then uses service role and global profile data | Decide which profile fields are global person fields vs membership fields; enforce self-only updates for global profile and company-scoped membership updates separately. |
| `admin-create-employee` | Checks global `profiles.role='owner'` and `profiles.active=true`; checks global employee_code uniqueness; creates Auth user then profile | Require an active owner/admin membership in the selected company. Employee code uniqueness must be company-scoped. Auth identity and global username remain global. Use a transaction/RPC or compensating cleanup that also creates the membership atomically. |
| `admin-reset-employee-password` | Checks global owner profile, then accepts a target profile UUID and updates Auth password if global role is employee | Require owner/admin membership and verify target has an employee membership in the same company. Never authorize by a browser-supplied company UUID alone. Keep Auth password global to the person. |
| `employee-attendance` | Attendance workflow uses global employee/profile and singleton company settings with service-role access | Resolve employee membership and company-specific schedule/settings from trusted context. Validate attendance row and employee membership against the same company in every action, including offsite and day-off checks. |
| `push-dispatch` | Internal dispatch-secret endpoint uses service role; message/task lookups and recipients are global | Keep it internal, but every event must resolve company ownership and authorize the recipient's membership before reading/sending. A task reminder query must be company-aware; dispatch secret alone is not tenant authorization. |
| `send-chat-push` | Authenticates sender, then uses global profile role and message thread; employee send chooses first active global owner | Determine sender role and recipient by membership in the message's company. Never choose a global owner. Verify sender, thread, recipient and push preference all in one company context. |

## Cross-cutting requirements

1. Service-role clients bypass RLS. Each function must implement explicit server-side membership authorization before privileged reads/writes.
2. Do not trust `company_id`, `role`, `employee_code`, or membership status supplied in request JSON or editable user metadata. Resolve them from database membership rows tied to `auth.uid()`.
3. The global username remains the sole login name and globally unique. Company membership selection happens after person authentication.
4. Global Auth password reset remains a person-level action, but company administrators can reset only accounts that are members of their own company and only if the policy allows it.
5. All errors should avoid leaking whether a username, employee code, company or membership exists.
6. Push subscriptions remain user/device-level, but dispatch authorization is event/company-specific. Do not infer permission to receive one company's event from a global device subscription.
7. Any RPC called with service role must validate trusted context independently; a function that bypasses RLS must not rely on caller-side filtering.
8. Add integration tests for a user who belongs to two companies, a suspended membership, an inactive global person, a company admin targeting another company's employee, and cross-company chat/task IDs.

## Deployment sequencing

- Do not deploy tenant-aware Edge Functions before the membership and ownership schema is approved and applied.
- During the compatibility phase, maintain current single-company behavior and fail closed if a second company is introduced before all seven functions are migrated.
- Deploy database helpers and Edge Functions in a coordinated release before enabling company switching or company onboarding.
- Existing function names and request/response shapes should remain backward compatible where possible; introduce explicit versioning only where the current contract cannot safely express company selection.

## Verification status

This is a static source review only. CI previously type-checked all seven Deno functions, but type-checking does not prove tenant authorization. No Edge Function was deployed or changed in production.
