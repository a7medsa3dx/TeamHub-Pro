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
