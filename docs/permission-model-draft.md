# Permission model — detailed draft

**Status:** design draft; permission keys are proposed, not yet wired to production.

## Authorization principals

1. **Platform Super Admin** — platform operations only. May approve/suspend companies, manage subscription state, platform configuration and support tickets/metadata. No implicit access to company operational or social content.
2. **Company General Manager** — full administration inside assigned company, subject to legal/privacy boundaries and explicit private-review rules.
3. **Team Leader** — scoped to assigned teams/departments/projects and only the capabilities granted by that company.
4. **Employee** — self-service and participation permissions within their memberships.
5. **External person / public visitor** — public profile/company discovery and onboarding request only; no authenticated company data access.

## Permission keys

### Platform scope
- `platform.companies.read_metadata`
- `platform.companies.approve`
- `platform.companies.suspend`
- `platform.subscriptions.read`
- `platform.subscriptions.manage`
- `platform.support.manage`
- `platform.audit.read_platform`
- `platform.configuration.manage`

Explicitly absent from Super Admin defaults:
- `company.people.read_private`
- `company.attendance.read`
- `company.sales.read`
- `company.customers.read`
- `company.messages.read`
- `company.performance.read_private`
- `company.documents.read_private`

A separately authorized, audited, time-limited support-access workflow may be considered later, with company approval and narrow resource scope. It must not be a standing bypass.

### Company administration and identity
- `company.settings.read`, `company.settings.update`
- `company.branding.manage`, `company.modules.configure`
- `company.departments.manage`, `company.teams.manage`, `company.projects.manage`
- `company.roles.read`, `company.roles.manage`, `company.permissions.assign`
- `members.read`, `members.invite`, `members.create`, `members.update`, `members.suspend`, `members.reactivate`, `members.remove`
- `members.credentials.reset`
- `members.employment_terms.manage`, `members.employment_terms.read_own`, `members.employment_terms.acknowledge`

### Attendance, schedule and leave
- `attendance.read_self`, `attendance.read_team`, `attendance.read_company`
- `attendance.check_in_self`, `attendance.check_out_self`, `attendance.break_manage_self`
- `attendance.offsite_check_in_self`, `attendance.correct_records`, `attendance.export`
- `schedules.read_self`, `schedules.read_team`, `schedules.manage`
- `leave.read_self`, `leave.read_team`, `leave.read_company`
- `leave.request_self`, `leave.review_team`, `leave.review_company`, `leave.rules.manage`
- `attendance.deductions.read_self`, `attendance.deductions.manage`

### Sales, campaigns, customers and reporting
- `sales.read_self`, `sales.read_team`, `sales.read_company`
- `sales.create_self`, `sales.update_own_pending`, `sales.review_team`, `sales.review_company`
- `sales.transactions.manage`, `sales.commissions.read_self`, `sales.commissions.read_company`
- `targets.read_self`, `targets.read_team`, `targets.read_company`, `targets.manage`
- `campaigns.read`, `campaigns.manage`
- `customers.read_assigned`, `customers.read_team`, `customers.read_company`
- `customers.assign_team`, `customers.assign_company`, `customers.manage_identity_conflicts`
- `reports.submit_self`, `reports.read_self`, `reports.read_team`, `reports.read_company`, `reports.manage_deadlines`, `reports.manage_exemptions`

### Work collaboration
- `notes.create_self`, `notes.read_visible`, `notes.update_own`, `notes.moderate_company`
- `tasks.create_self`, `tasks.assign_team`, `tasks.assign_company`, `tasks.update_assigned`, `tasks.manage_settings`
- `chat.read_company`, `chat.send_company`, `chat.manage_company`
- `files.upload_visible`, `files.read_visible`, `files.manage_company`
- `policies.read_published`, `policies.manage`, `policies.propose`, `policies.vote`, `policies.manage_rounds`

### Social and privacy
- `profile.read_public`, `profile.read_company`, `profile.update_self`
- `profile.search_people`, `profile.visibility.manage_self`
- `posts.create`, `posts.read_public`, `posts.read_company`, `posts.read_custom_audience`, `posts.update_own`, `posts.moderate_company`
- `posts.react`, `posts.comment`, `posts.delete_own_comment`, `posts.moderate_comments`
- `connections.request_external`, `connections.accept_received`, `connections.block`, `connections.report`
- `performance.read_self`, `performance.read_team`, `performance.read_company`
- `performance.review_team`, `performance.review_company`
- `performance.publish_own_review` (employee-controlled consent action only)

## Default role matrix

Legend: **All** = all records inside assigned company; **Scope** = assigned team(s)/department(s); **Self** = own records; **Config** = configuration action; **No** = denied by default.

| Permission family | Super Admin | General Manager | Team Leader | Employee |
|---|---|---|---|---|
| Company lifecycle/subscription metadata | All platform companies | No | No | No |
| Company operational data | No | All company | Scope | Self / visible |
| Members and roles | No company membership access | Config | Scope, limited | Self profile |
| Attendance | No | All company | Scope | Self |
| Schedule and leave | No | All company | Scope | Self |
| Sales/targets/reports | No | All company | Scope | Self |
| Customer records | No | All company | Assigned/team scope | Assigned only |
| Company chat | No | All company | Company or team channel per grant | Member-visible |
| Private notes / custom audience | No | Author/explicit audience and company policy | Author/explicit audience | Author/explicit audience |
| Work policy administration | No | Config | Propose / assigned scope | Read published / vote |
| Public social content | Public only | Public/company scope | Public/company scope | Public/company scope |
| Private performance reviews | No | Authorized manager scope | Only explicit delegated scope | Self only |
| Cross-company private conversation | No | Only accepted connection | Only accepted connection | Only accepted connection |

The table is a safe default. Company managers may delegate narrowly through explicit role grants, but cannot grant platform permissions or bypass privacy constraints.

## Enforcement rules

- Every permission check is evaluated against a trusted `company_memberships` row, its active status, company status, role grants and resource scope.
- For multi-company users, every request must resolve one explicit active company context; never infer tenant from a client-supplied row ID alone.
- Every query/mutation/RPC/Edge Function/Storage access must enforce the same tenant boundary.
- Team scope is derived from authoritative team membership, not client payload.
- Resource-level checks must validate that both the resource and actor belong to the same company.
- Updates must constrain both old-row access and new-row ownership; reject company reassignment by ordinary roles.
- Deny by default. Unknown permission keys, missing membership, suspended company, suspended membership and expired role grants all deny.
- Permission changes and sensitive actions are audited with actor, company, target, action, timestamp and request context.
- Do not use editable `user_metadata` as an authorization source.
- Super Admin support access, if ever built, must be explicit, approved, time-limited, scoped and audited, with no standing access to private content.

## Privacy invariants

1. A platform operator cannot browse company employees, attendance, sales, customers, chats, notes or performance by default.
2. A company manager cannot read a private note unless the note is shared with them or the company policy explicitly allows an audited moderation exception.
3. A manager review remains visible only to authorized reviewers and the reviewed employee; public display requires affirmative employee consent.
4. External company contact requests reveal only public profile/company data until accepted.
5. Accepting an external connection grants conversation access only, never operational company data.
6. Blocking/reporting must not expose the reporter's private data to the blocked person.


## Delegated attendance and interface administration

- `attendance.policy.manage`: update the company's shared office coordinates, allowed radius, GPS accuracy threshold and timezone. A team leader may receive this only through an explicit company role grant; the action remains scoped to that company.
- `attendance.manage`: manager/owner authority to turn attendance enforcement on/off for an individual active membership, including a team leader. The default is required. Managers cannot exempt themselves or the company owner through this control.
- `company.ui.configure`: manager/owner control of registered interface components company-wide, by role or by individual membership.
- `company.ui.configure_team`: delegated team-leader control limited to the leader's own assigned team; cannot target another team, role or individual outside that scope.
- `company.permissions.assign`: allows an owner/manager to delegate only permissions they themselves currently hold; platform-scoped permissions and owner-role grants are never delegable by this RPC. Each grant/revocation is written to a private audit log.

UI settings support visibility, placement (sidebar/topbar/dashboard/manager home/employee home/section), display order, and safe, enumerated layout/style tokens. They do not permit arbitrary CSS, HTML, JavaScript, or client-side permission changes. A hidden interface component is not an authorization boundary: every underlying API, query and RPC must still enforce its server-side permission independently.
