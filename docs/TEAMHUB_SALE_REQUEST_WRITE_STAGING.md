# Employee pending sale request: remaining rollout checks

Current development work covers sale-request history and the draft
company-specific application catalog. Neither can submit a sale request.
No request, sale, execution, approval, or commission changes occur.

The old form sends `employee_sale_requests.application` as a label with
`sale_date`, `sale_type`, amount and customer contact. It sets `pending`
and leaves review fields empty. The checkout does not establish the real
column types/defaults, insert triggers, or whether legacy approvals map
application labels and customer data inside the selected company.

Before adding a caller, in isolated staging only:

1. Run `supabase/checks/employee_sale_request_schema_preflight.sql` for
   metadata only. A missing column, unexpected table kind, disabled RLS,
   or a user-defined INSERT trigger/rule requires review; the count is
   not a statement that the schema or hooks are safe.
2. Compare date and money precision, ID generation, required columns,
   and the accepted `Plus` / `Triple Zero` shapes. Review both row- and
   statement-level hooks, notification and approval routines. Verify that
   a pending insert cannot create a ledger/execution record.
3. Verify approved labels map to the existing company-specific application
   IDs. Seed the empty catalog only from confirmed mappings; do not copy
   the report catalog, the global client list, or a different company's values.
4. Prove per-employee and per-company scope on synthetic rows, then prepare
   a pending-only endpoint with explicit Auth identity and duplicate-safe
   receipts. Do not enable or reuse the old manager approve call as part
   of submission.

## Reviewed decision prerequisites

The supplied schema-only snapshot confirms that the legacy approval locks the
request, inserts a sale and an execution keyed by `sale_request_id`, and marks
the request recorded. The function does not write a separate commission row.
The supplied catalog reports no non-internal triggers or rules on the three
sale tables. The existing company's commission rules are only for that company.
Any other company can opt into its own policy.

The sale unique index and the execution request constraint protect against
duplicate non-null request IDs. The execution has a request foreign key, but
the sale's request ID has no foreign key in the supplied snapshot. The execution's
sale foreign key uses ON DELETE SET NULL. A recorded request with a missing
sale must be handled explicitly by any new approval routine. Its retry must not
silently create another sale. The legacy routine's global customer lookup and
owner check cannot be reused as the company authorization boundary.

The new `20261211_reject_company_employee_sale_request.sql.draft` stages only
the scoped rejection transaction. It has no execute grant and no caller.
It records an exact same-reviewer retry without rewriting timestamps, rejects
a different decision, and touches no sale, execution or commission writer.
The owner/admin roles match the current company queue.

Before wiring approval and submission, obtain the definition of
`public.normalize_phone_input(text)` (including its actual signature), and
schema-only column types/defaults and uniqueness definitions for the request,
sale, execution, master customer, and application catalog tables. Confirm the
company-specific application mapping. Then verify tenant-keyed customer
matching, duplicate approval, missing-sale retries and foreign-company refusal
in an isolated database. Preserve the legacy company commission policy
separately. A test of the rejection draft does not activate it.
