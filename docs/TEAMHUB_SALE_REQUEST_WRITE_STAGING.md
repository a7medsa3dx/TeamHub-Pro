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

## Manager decision and commission boundary

Reviewed against expansion commit `e98a125`.

| Step | Checked-in evidence |
| --- | --- |
| Submit | The legacy employee form inserts or edits `employee_sale_requests` with `pending` and blank review fields. The company catalog is draft-only and the company request history only reads. |
| Approve | The legacy manager UI calls `public.approve_employee_sale_request(uuid)` and accepts `recorded` or `already_recorded`. The earlier database audit says the routine uses global owner authorization and global phone/WhatsApp matching, and writes sale and execution rows. The routine body is unavailable in the repository. |
| Reject | The browser conditionally updates the request by ID and `pending` status, filling `manager_comment`, `reviewed_by` and review timestamps. The approval and rejection paths separately insert a chat notice and schedule push; these operations do not establish a database transaction boundary. |
| Commission | The tenant draft `monthly_employee_sales_performance` computes `commission_amount` from sales totals and scoped settings/targets. The legacy `public.get_monthly_commissions(date)` routine body and the applicable write hooks are unavailable here. There is no checked-in evidence that approval itself writes a separate commission row. |

Obtain the reviewed definitions of `public.approve_employee_sale_request(uuid)`
and `public.get_monthly_commissions(date)`, the deployed schema and applicable
INSERT/UPDATE trigger or rule bodies for `public.employee_sale_requests`,
`public.sales_transactions` and `public.customer_sale_executions`, and the
uniqueness/foreign-key definitions linking a request to its execution and sale.
Confirm which customer and application routines approval invokes and how they
resolve company identity. Use schema-only artifacts and synthetic staging
evidence. No employee rows or credentials are needed.

The read-only `supabase/checks/employee_sale_review_schema_preflight.sql`
reports catalog presence, columns, active write hooks/rules and unique index
names without invoking approval or returning business data. Use it only on
a synthetic local database or approved isolated staging. Index names alone
do not prove effective uniqueness. To verify the query locally against
both empty and populated synthetic catalogs:

```sh
node tests/employee-sale-review-preflight.mjs
```

Approval/rejection integration remains gated on those definitions. After
review, the mutation test must race two approvals of one request, assert
one sale and one execution with the expected commission effect, reject a
manager from the other company, and show a rejection creates neither a
sale nor an execution. Assertions for a separate commission write depend
on the reviewed commission path.
