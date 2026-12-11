# Company projects: database draft

Section 4 of the expansion defines projects as scoped workspaces, not as the
existing employee notes/tasks. The draft adds projects, explicit project roles
and optional same-company team links. An employee can lead one project and be
a member of another. A team link alone is not an assignment. Project roles do
not change a person's company role, and company-wide ownership is not an
implicit assignment for the personal project list.

The unexposed reader returns only the current user's active assignments in
the selected active company. It checks project, profile, workspace membership
and assignment state and returns an ID, name and project role. No roster,
employee records, team list or counts are returned. All tables have RLS
enabled without API policies or privileges; the reader has no execute grant.
The fixture checks database constraints and a simulated Auth identity in
memory, not a connected Auth service.

The existing custom-departments view projects legacy custom sections. It is
not a canonical department table with a verified composite key, so the draft
does not use it as a project parent. Keep department linking, capability
inheritance, authorized project editing and assignment history as separate
work. Before exposing any project route, verify the chosen server-side policy
and account/session behavior on isolated Supabase and confirm that clearing or
switching companies drops earlier project results.

Local fixtures: `node scripts/check-company-projects-local.mjs`.
