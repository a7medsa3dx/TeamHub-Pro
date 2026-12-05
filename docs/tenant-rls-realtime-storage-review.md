# RLS, views, triggers and Realtime tenant review

Status: read-only production catalog inspection; documentation only.
Project: `xksqddhhnrpmutkxjjaj`
Branch: `feat/platform-expansion-foundation`
Date: 2026-12-05

## Catalog snapshot

| Area | Live result | Tenant-expansion implication |
|---|---:|---|
| Public RLS policies | 192 | Existing policies are based on global owner/active employee or auth.uid() checks; they are not company-bound yet |
| Policies referencing `is_owner()` | 124 | Must become membership-role checks scoped to the row's company |
| Policies referencing `is_active_employee()` | 61 | Must check active person AND active membership in the same company |
| Policies referencing `auth.uid()` | 69 | Identity check alone does not establish company membership |
| Policies with unconditional `true` in USING/WITH CHECK | 3 | Review individually; do not carry into tenant-scoped tables without proving data is global |
| Public views | 6 | All six currently report `security_invoker=true`; retain and verify after schema changes |
| Public tables with user triggers | 22 | 34 non-internal triggers need a company-aware trigger/function audit |
| Realtime tables | 6 | Every subscribed row and event must remain tenant-scoped |

Realtime tables:
- `customer_sale_executions`
- `employee_chat_messages`
- `employee_daily_notes`
- `employee_note_reactions`
- `employee_note_replies`
- `employee_sale_requests`

## RLS policy migration strategy

Do not simply append a permissive company policy to the current policies. PostgreSQL permissive policies combine with OR, so an old global `is_owner()` policy could continue to expose another company's rows even if a new restrictive-looking company policy is added.

Required sequence for each table:

1. Inventory all SELECT/INSERT/UPDATE/DELETE/ALL policies and their command-specific semantics.
2. Define trusted helpers such as `is_company_member(company_id)` and `has_company_role(company_id, roles)` that resolve membership from `auth.uid()`; never accept role/status from client JSON or editable user metadata.
3. Build tenant-aware replacements preserving every current business rule: own attendance, own reports, assignment ownership, note/chat thread access, owner management, active-account gating, and campaign/application visibility.
4. Validate policies under separate authenticated test identities, including a user who is in two companies.
5. In one coordinated migration, remove or neutralize old global policies only after replacement policies are installed and verified. Do not leave a permissive legacy policy behind.
6. Confirm UPDATE has both a SELECT path and correct USING/WITH CHECK predicates; test that a row cannot be moved to another company by changing `company_id`.

The three unconditional policies need table-specific decisions. Some settings may be intentionally global; others are legacy company settings and must be moved behind company membership. No policy should be classified solely by its current name.

## Views

All six public views currently have `security_invoker=true`, which is the correct defensive setting for RLS-aware views on supported PostgreSQL versions. Stage 4 must:
- preserve this option on every recreated/replaced view;
- inspect each view's joins for company_id propagation;
- verify grants and underlying table RLS;
- test as anon, authenticated employee, company owner and cross-company member.

Do not assume security_invoker alone enforces tenant separation if the view's underlying predicates or table policies are wrong.

## Trigger/function implications

The catalog has 34 non-internal triggers across 22 tables. The next implementation pass must map each trigger to its function and classify:
- row mutation / audit fields;
- derived data or rollups;
- employee/member validation;
- notification or push side effects;
- ownership / company_id propagation;
- cascade and delete cleanup.

Every trigger that inserts into another company-owned table must propagate the source row's trusted company_id and validate referenced membership. Trigger functions running as SECURITY DEFINER require especially careful review because they can bypass RLS. Preserve pinned search_path and restrict EXECUTE grants to the minimum required roles.

The existing Stage 2 company_id trigger is a temporary compatibility guard only; it is not a substitute for tenant-aware authorization or cross-company foreign keys.

## Storage and Realtime follow-up

Storage objects need an explicit tenant path/metadata strategy before company media becomes shared across tenants. Existing buckets include public `company-media` and private chat/signature buckets. Public bucket visibility is not a tenant authorization boundary; do not put private per-company documents there.

Realtime subscriptions must filter by authenticated company membership, but client filters are not security controls. The underlying table RLS must reject unauthorized rows. Test inserts, updates and deletes from another company, including broadcast-triggered or RPC-mediated side effects.

## Verification checklist

- [ ] Every company-owned table has a policy set that checks membership against that row's company_id.
- [ ] No legacy permissive global policy can OR-open a tenant table.
- [ ] All six views preserve security_invoker and join tenant keys correctly.
- [ ] All 34 triggers have a function owner/search_path/grant review.
- [ ] SECURITY DEFINER trigger functions validate company membership or trusted source row ownership.
- [ ] Realtime tests cover all six publication tables.
- [ ] Storage object access is tested across companies and anonymous users.
- [ ] Existing single-company behavior and all employee-specific business rules remain intact.

## Scope / safety

This review used catalog SELECT queries only. No policy, view, trigger, function, storage policy, Realtime publication, table, or row was changed. No live migration was applied.
