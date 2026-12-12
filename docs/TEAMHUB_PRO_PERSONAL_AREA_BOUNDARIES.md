# Personal account and company features

Keep new entrypoints in platform modules. Do not extend the legacy employee
login branches or use `APP.profile` as a personal access decision.
`personal-area-route.mjs` is a default-off navigation contract. It needs a
server-verified active account of the same identity; it does not use membership
to authenticate a personal account and never grants workspace access.
The existing company dashboard gate is unchanged. In particular, an accepted
invitation adds a company membership to the same global identity.

Before connecting personal navigation, provide a verified personal identity
source that remains available without company membership. Do not use SDK
user metadata or a response that does not identify its subject. Keep public
registration and email verification behind a separate switch until isolated
checks pass. The first profile is text-based with one replaceable avatar;
PDF and other CV attachments are out of scope.

Keep published company summaries separate from company settings and from the
privileged platform registry. An authenticated non-member can eventually send
a recruiting interest request from a published company profile. This is not a
company invitation, a job listing, or a membership; the receiving company must
authorize its recruiter explicitly and no operational data is disclosed.
Job listing and search are deferred. The employee Today projects card remains
hidden until there is a real, actionable assignment from an authorized actor.

### Verified personal identity (development only)

The default-off `personal-identity` Edge handler separates personal verification
from company lookup. It uses the signed-in session's own confirmed email
identity and active profile status, without reading a company or membership
table. It requires the matching MFA assurance level if a verified factor exists.
It returns only the user's ID and confirmation state (never an email address,
company, role, profile fields or tokens); this cannot authorize workspace
access and does not create a profile. No browser route uses it by default.
The opt-in client accepts only a current, matching session and narrow reply.
Verify the actual Auth user fields, MFA state and profile contract in an
isolated staging environment before any deployment or activation decision.
