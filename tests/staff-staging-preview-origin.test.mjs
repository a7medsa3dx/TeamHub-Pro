import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stagingPreviewOrigin, allowStagingPreviewOrigin } from "../supabase/functions/_shared/staging-preview-origin.mjs";

const app = "https://teamhub-staging-fixture.pages.dev";
const stage = "https://abcdefghijklmnopqrst.supabase.co";
const prod = "https://xksqddhhnrpmutkxjjaj.supabase.co";

test("preview CORS requires the exact expected nonproduction backend", () => {
  assert.equal(stagingPreviewOrigin(app, stage, stage), app);
  for (const runtime of [undefined, prod, stage + "/", "http://127.0.0.1:54321", "https://bbbbbbbbbbbbbbbbbbbb.supabase.co"]) {
    assert.equal(stagingPreviewOrigin(app, stage, runtime), null);
  }
  assert.equal(stagingPreviewOrigin(app, prod, prod), null);
  assert.equal(stagingPreviewOrigin(app, undefined, stage), null);
});

test("configured preview must be an exact canonical staging Pages origin", () => {
  for (const origin of [null, "*", "https://teamhub-pro.pages.dev", "http://teamhub-staging.pages.dev",
    app+"/", app+".unrelated.invalid", "https://staging.pages.dev@unrelated.invalid", app+":443",
    "https://staging-pages.invalid", "https://staging.pages.dev?wrong"]) {
    assert.equal(stagingPreviewOrigin(origin, stage, stage), null);
  }
  const settings = { TEAMHUB_STAGING_PREVIEW_ORIGIN: app, TEAMHUB_STAGING_SUPABASE_ORIGIN: stage, SUPABASE_URL: stage };
  assert.equal(allowStagingPreviewOrigin(name => settings[name]), app);
});

test("staff and leave entrypoints share the same staging selector", () => {
  for (const name of ["employee-login","company-context","company-member-admin-directory","admin-update-company-member",
    "company-member-leave-settings","company-employee-leave-requests","company-leave-request-review"]) {
    const code=readFileSync(new URL(`../supabase/functions/${name}/index.ts`, import.meta.url), "utf8");
    assert.match(code, /allowStagingPreviewOrigin\(name => Deno\.env\.get\(name\)\)/, name);
  }
});
