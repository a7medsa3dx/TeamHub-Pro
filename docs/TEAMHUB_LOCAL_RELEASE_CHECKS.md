# Local release checks

Use an empty disposable Supabase stack with Docker. The harness uses real
password sign-in, PostgREST, and Storage on loopback, with synthetic North and
South companies and four synthetic Auth identities. It starts the checked-in
image Edge entry point in Deno. The check does not link a project or deploy
an Edge Function. It intentionally only exercises the selected drafts over a
small fixture baseline and does not rebuild or apply the full legacy schema.

## Run

From this repository, record its absolute checkout path. Run these commands
in a new shell that contains no hosted Supabase credentials. The project
directory must be named `teamhub-release-stack`, and ports 54321 and 54331
must be free. The commands target Supabase CLI 2.72.7 and Deno 2.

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
   `20261211_company_sale_request_queue.sql.draft`.
5. Seed companies, memberships, sales and requests. Run the sales cases.
6. For the image case, check Storage is empty. Apply `20261207_global_discovery_privacy.sql.draft` and
   `20261211_profile_text_posts_foundation.sql.draft`. Create the private
   bucket via the local Storage API, then apply
   `20261211_profile_post_images_foundation.sql.draft`.
7. Seed one private post. Upload
   a synthetic PNG through local Storage and attach it with the service-role
   RPC. Test image reads through the checked-in Edge function, using the same
   actual Auth and Storage services as the fixtures.

## Coverage

| Case | Services in the full local run | Positive and negative controls |
| --- | --- | --- |
| Employee sales and requests | Auth, PostgREST and PostgreSQL RLS | North employee sees North sales and requests, both with and without an explicit company filter. South rows exist for South's account and are invisible to the North account. Storage is outside this case. |
| Manager company isolation | Auth, PostgREST and PostgreSQL RLS | North manager can read North membership but cannot read South membership, sales or requests. North admin can open both North reporting views and receives no South rows. Existing SQL reserves those views for owner/admin, so the test does not require manager access to them. Storage is outside this case. |
| Private post image | Auth, Storage, PostgREST and actual Edge read handler | The owner downloads matching PNG bytes. The other signed-in employee cannot download them via Edge or fetch the object via direct authenticated or public Storage routes. |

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


## Recorded run on expansion commit `4924adb`

Docker 29.9.2 ran a container successfully. Supabase CLI initialized the
disposable project and downloaded service images, but Docker's VFS storage
ran out of space while registering both the PostgreSQL 17.6.1.071 and
15.8.1.085 images. No database container started, so the local stack could
not issue Auth sessions or serve Storage objects.

| Case | What ran | Result and blocker |
| --- | --- | --- |
| Employee sees no sales or requests from the other company | Real draft RLS in PGlite with synthetic Auth claims | Passed. Real Auth and PostgREST were blocked at stack startup. Storage is outside this case. |
| Manager sees no unmanaged-company data | Real draft membership/RLS and reporting views in PGlite with synthetic Auth claims | Passed. Real Auth and PostgREST were blocked at stack startup. Storage is outside this case. |
| Unauthorized account cannot download a private post image | Real draft policies in PGlite against fixture Storage metadata and Edge handler tests with mocked Auth, RPCs and Storage | Passed. Real Auth, Storage and the Edge download against them were blocked at stack startup. |

The three existing PGlite suites and 14 Node tests listed above also passed.
