# Manager controls frontend

The reusable module at `src/manager-controls.mjs` now registers real TEAMHUB interface surfaces and applies saved company settings to the existing DOM. It does not generate arbitrary markup or move legacy application roots.

## Registered surfaces

- Manager: sidebar, top bar, dashboard, summary widgets, employee management, sales management, reports, customers, settings, and individual sidebar navigation entries.
- Employee: dashboard, today, daily report, sales, customers, messages, account, employee navigation, and individual employee navigation tabs.
- Components are registered only when their real DOM element exists. Dynamic navigation buttons are re-registered when the app updates the DOM.

## What central settings currently do

- Hide/show registered panels and individual navigation items.
- Apply safe compact/comfortable/wide/card/list/table/minimal layout presets.
- Apply validated display order (effective on flex/grid navigation and containers).
- Apply safe style tokens for density, surface, border, radius, columns, accent, and text size.
- Manager/owner settings may be scoped to company, role, member, or team.
- Team leaders only receive employee-facing components and can save team-scoped settings for their own team when `company.ui.configure_team` is granted.
- Core access/navigation surfaces cannot be hidden: manager sidebar, manager Home/Settings entries, employee dashboard, and employee navigation shell.
- Existing app roots are never moved to another parent, because that could detach legacy event handlers. The selected placement is retained as metadata until a safe placement-aware container system is added.

## Automatic application

After a user signs in, the app calls `get_my_company_controls_context`. That SECURITY DEFINER RPC derives the active company, membership, role, team and permissions from `auth.uid()`. The app then reads RLS-filtered `company_ui_component_settings` and applies the registered settings. The same renderer is used by the manager controls screen so a manager sees changes immediately after saving.

If the tenant foundation is not installed, the RPC fails safely and the legacy C GROUP sign-in/dashboard continue unchanged.

## Remaining staged work

- A workspace selector is still needed for users who belong to multiple companies.
- Placement-aware movement between dedicated safe containers is not implemented; roots are intentionally kept in place.
- The visual map picker is not implemented yet; the location editor currently supports GPS capture and editable coordinates.
- This integration remains inactive on production until the proposed tenant migrations and matching server RPCs are approved and applied in a test environment first.

Run `node --test tests/manager-controls.test.mjs` and `node scripts/validate-manager-controls-integration.mjs`.
