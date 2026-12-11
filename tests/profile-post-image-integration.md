# Local post-image integration smoke

The development branch includes the private post editor and its Edge entry
point. Chromium loads the real browser SDK. The
Edge process uses its real SDK calls, PNG normalizer and upload handler
against synthetic, in-memory Auth, RPC and Storage endpoints on loopback.
The test checks the Edge CORS preflight, then routes uploads through the
loopback fixture using an allowed Origin header. All HTTP traffic stays
on loopback. The fixture drops the
first successful receipt after storage to reproduce an ambiguous failure.

Use Node 24+, Deno, Chromium, Playwright Core and the browser SDK bundle.
Run from the integrated checkout. Cache the Edge dependencies before the
restricted Edge process starts.

```bash
deno cache --no-config --no-lock supabase/functions/profile-post-images/index.ts
export TEAMHUB_PLAYWRIGHT_MODULE=/path/to/node_modules/playwright-core/index.mjs
export TEAMHUB_BROWSER_SUPABASE_SDK=/path/to/node_modules/@supabase/supabase-js/dist/umd/supabase.js
node tests/profile-post-image-integration-browser.mjs .
```

The run used Playwright Core 1.66.0 and Supabase JS 2.120.0.
Set `TEAMHUB_DENO` or `TEAMHUB_CHROMIUM` to override the executables
(defaults are `deno` and `/usr/bin/chromium`). To point both the cache command
and the test to a specific Deno cache, export `DENO_DIR` first.

## Expected results

- After reloading, the owner sees the occupied slot and a preview from the
  authenticated Edge download. The UI uses a temporary browser blob URL.
  If Edge denies the download, the slot remains occupied without a preview.
- HTTP 400 for a corrupt PNG clears the file and asks for a replacement,
  without a same-file retry or Storage write. The simulated lost receipt
  still uses the original request ID and file on retry.
