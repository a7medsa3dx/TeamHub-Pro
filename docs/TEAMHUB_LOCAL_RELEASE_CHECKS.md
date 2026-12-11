# Local release checks

Use an empty disposable Supabase stack with Docker. The harness uses real
password sign-in, PostgREST, and Storage on loopback, with synthetic North and
South companies and four synthetic Auth identities. It starts the checked-in
image upload and download Edge entry point in Deno. The check does not link a project or deploy
an Edge Function. It intentionally only exercises the selected drafts over a
small fixture baseline and does not rebuild or apply the full legacy schema.

## Windows with an existing local stack

Run the acceptance launcher from this checkout in PowerShell. By default it
uses the downloaded CLI at `Downloads\supabase.exe`. The acceptance stack
uses its own project directory, containers, volumes, and ports, including
API port 56321. An existing acceptance directory or Docker resource is
preserved and the launcher exits. The launcher does not remove resources.

```powershell
pwsh -NoProfile -File .\tests\run-local-release-windows.ps1
```

Report the PASS or FAIL lines. The launcher captures stack keys internally
and passes them to the loopback-only test process.

## Manual run

From this repository, record its absolute checkout path. Run these commands
in a new shell that contains no hosted Supabase credentials. The project
directory must be named `teamhub-release-stack`, and API port 54321 must be free. The commands target Supabase CLI 2.72.7 and Deno 2.

```sh
repo="$(pwd)"
release_tmp="$(mktemp -d)"
mkdir "$release_tmp/teamhub-release-stack"
cd "$release_tmp/teamhub-release-stack"
supabase init
supabase start -x studio,mailpit,imgproxy,edge-runtime,logflare,vector,realtime,supavisor,postgres-meta

local_status="$(supabase status -o env)"
export TEAMHUB_LOCAL_ANON_KEY="$(printf '%s\n' "$local_status" | sed -n 's/^ANON_KEY="\(.*\)"$/\1/p')"
export TEAMHUB_LOCAL_SERVICE_ROLE_KEY="$(printf '%s\n' "$local_status" | sed -n 's/^SERVICE_ROLE_KEY="\(.*\)"$/\1/p')"
export TEAMHUB_LOCAL_RELEASE_CONFIRM=disposable-teamhub-release-stack
cd "$repo"
deno cache --no-config --no-lock supabase/functions/profile-post-images/index.ts
deno run --no-config --no-lock --cached-only --allow-env --allow-read \
  --allow-run=docker --allow-net=127.0.0.1 tests/local-release-checks.mjs
cd "$release_tmp/teamhub-release-stack"
supabase stop --no-backup
```

The fixture refuses an already-populated database and never accepts a
configurable HTTP origin or database URL. To run it again, stop and recreate
only the disposable stack created by these commands. Supabase CLI and Deno
may need to fetch public images or packages before the loopback tests start.

## SQL and fixture order

1. Verify the local project has no existing fixture schema or Auth users.
   Create and authenticate the four identities through local Auth.
2. Load `tests/fixtures/local-release-schema.sql`, which provides the minimum
   legacy tables and a permissive fixture SELECT policy. Load
   `20261205_workspace_membership_rls.sql.draft` against that baseline.
3. Apply the exact restrictive policies for `sales_transactions` and
   `employee_sale_requests` from
   `20261206_operational_tenant_rls_guards.sql.draft`. The fixture seeds
   explicit `company_id` values, so this check does not run the backfill.
4. Apply the `company_sales_history` view and grants from
   `20261206_tenant_aware_views.sql.draft`, then apply
   `20261211_company_sale_request_queue.sql.draft` and
   `20261211_company_employee_sale_request_history.sql.draft`.
5. Seed companies, memberships, sales and requests. Run the sales cases.
6. For the image case, check Storage is empty. Apply `20261207_global_discovery_privacy.sql.draft` and
   `20261211_profile_text_posts_foundation.sql.draft`. Create the private
   bucket via the local Storage API, then apply
   `20261211_profile_post_images_foundation.sql.draft` and then
   `20261211_profile_post_image_upload_reservations.sql.draft`.
7. Seed one private post. Upload
   a synthetic PNG through the checked-in Edge function. Repeat the
   same request, compare the authorized download with local Storage bytes,
   and check the other user cannot upload or download it.

## Coverage

| Case | Services in the full local run | Positive and negative controls |
| --- | --- | --- |
| Employee sales and requests | Auth, PostgREST and PostgreSQL RLS | North employee sees North sales and requests, both with and without an explicit company filter. South rows exist for South's account and are invisible to the North account. The employee history RPC returns only the employee's own requests and rejects the foreign workspace. |
| Manager company isolation | Auth, PostgREST and PostgreSQL RLS | North manager can read North membership but cannot read South membership, sales or requests. North admin can open both North reporting views and receives no South rows. Existing SQL reserves those views for owner/admin, so the test does not require manager access to them. Storage is outside this case. |
| Private post image | Auth, Storage, PostgREST and actual Edge read handler | The owner uploads and retries idempotently, then downloads bytes that match Storage. The other signed-in employee cannot upload to the post or download the attachment via Edge or fetch the object via direct authenticated or public Storage routes. |

If Docker or image startup is unavailable, run the repository's narrower
SQL fixtures from the checkout. These exercise in-memory SQL with synthetic
identity context; the Node handler tests use synthetic Auth and Storage.
They cannot verify the managed services or the combined local harness.

```sh
# With @electric-sql/pglite installed and resolvable from the checkout:
node tests/local-release-sales-fixture.mjs
node scripts/check-company-sales-months-local.mjs
node scripts/check-company-customer-catalog-local.mjs
node scripts/check-profile-post-images-local.mjs
node --test tests/company-sales-history-client.test.mjs \
  tests/company-sale-request-queue-client.test.mjs tests/profile-post-images-handler.test.mjs
```


## Verification record

| Source revision | What was verified | Scope |
| --- | --- | --- |
| `363e87b` | Employee sales and request isolation, manager workspace isolation, and authorized/denied private image downloads passed | Windows Docker run reported by the operator. Actual local Supabase Auth, PostgREST and Storage. The fixture seeded the image through Storage and the older attachment RPC. |
| `a32f65d` | GitHub quality workflow, 941 Node tests, staff rollout 7/7 (including 17/17 SQL fixture suites), and separate Chromium checks for images, employee sale history and assigned projects | Latest development commit reviewed for this update. The Chromium image smoke used the real editor and Edge entry point with synthetic Auth, RPC and Storage responses on loopback. |
| `a32f65d` plus this verification branch | Windows acceptance passed for employee sales and sale-request history, manager workspace isolation, and private Edge upload, exact retry and download | Actual local Supabase Auth, PostgREST, and Storage with two synthetic companies. Manager and image checks passed on the initial run. The employee check passed on the same preserved stack using test commit `17cb170`. |

The sale-history draft intentionally denies execution by default. The employee
recheck confirmed that default, temporarily granted execution in the disposable
database to verify own-company access and foreign-company denial, and revoked
the test grant on exit. No staging grant was applied. The Windows results cover
`a32f65d`; newer development commits require their own verification.

## Current revision

This kit targets development SHA `17afc17`. Windows acceptance with actual
local Supabase is pending for this revision. Earlier results above apply only
to their explicitly identified revisions.
