import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("legacy signature upload is explicitly identified as pre-tenant and must not be enabled by tenant Storage policies", () => {
  assert.match(html, /const signaturePath\s*=\s*\x60\$\{profile\.id\}\/\$\{terms\.id\}\/\$\{Date\.now\(\)\}\.png\x60/);
  assert.match(html, /\.from\(["']employee-signatures["']\)\s*\.upload\(signaturePath/);
  assert.doesNotMatch(html, /TEAMHUB_COMPANY_CONTEXT_ENABLED|bootLegacyCompanySession|TEAMHUB_COMPANY_SESSION/);
});

test("legacy chat attachment upload remains visible in the cutover inventory", () => {
  assert.match(html, /const path\s*=\s*thread\s*\+\s*'\/'\s*\+\s*crypto\.randomUUID\(\)\s*\+\s*'\/'\s*\+\s*safe/);
  assert.match(html, /from\(['"]employee-chat-files['"]\)\.upload\(path,file/);
});

test("personal wallpaper uses a separate user namespace, not a company namespace", () => {
  assert.match(html, /currentUserId\(\)\s*\+\s*'\/wallpapers\/'\s*\+\s*crypto\.randomUUID\(\)/);
});

test("legacy company branding remains on the old brand prefix until company context is wired", () => {
  assert.match(html, /up\('mgrLogoFile',\s*'brand\/manager-logo'\)/);
  assert.match(html, /up\('empLogoFile',\s*'brand\/employee-logo'\)/);
});
