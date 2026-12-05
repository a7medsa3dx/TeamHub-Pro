# Manager controls frontend module

This branch contains a reusable frontend module at `src/manager-controls.mjs`. It provides:
- company office coordinates, GPS radius and accuracy controls;
- browser geolocation capture with an explicit review/save action;
- manager-only attendance requirement toggles for active employees and team leaders;
- role-aware component visibility, placement, order and safe layout configuration;
- server RPC calls only; client permission checks are supplementary UX, never authorization.

## Integration gate

The module is deliberately not mounted by the production monolithic `index.html`. The required tenant tables and RPCs exist only in proposed migrations. Mount it from the manager settings route only after the staged schema is approved, applied in a non-production environment, and the application supplies verified company membership, role, permission, member and team context.

The map picker is currently represented by precise coordinate capture (browser geolocation) and editable coordinates. A visual map picker can be added after a map provider and privacy policy are selected; no paid map service is required for this module.

Run `node --test tests/manager-controls.test.mjs` for validation tests.
