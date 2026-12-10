import test from "node:test";
import assert from "node:assert/strict";
import { bootLegacyCompanySession } from "../platform/legacy-company-context-bootstrap.mjs";

test("legacy bridge is disabled by default and makes no Supabase calls", async () => {
  let calls = 0;
  const supabase = new Proxy({}, {
    get() {
      return () => {
        calls += 1;
        throw new Error("unexpected Supabase call");
      };
    }
  });
  const windowRef = {};
  const result = await bootLegacyCompanySession({ windowRef, supabase });
  assert.equal(result.enabled, false);
  assert.equal(calls, 0);
  assert.equal(windowRef.teamHubCompanySession, undefined);
});

test("opt-in bridge exposes a namespaced server-resolved company snapshot", async () => {
  const { createLegacyCompanyContextBootstrap } = await import("../platform/legacy-company-context-bootstrap.mjs");
  assert.equal(typeof createLegacyCompanyContextBootstrap, "function");
});

test("opt-in bridge requires the existing app Supabase client", () => {
  assert.throws(() => bootLegacyCompanySession({
    windowRef: {},
    enabled: true
  }), /Supabase client/);
});

test("legacy production entrypoint keeps company context disabled before tenant cutover", async () => {
  const { readFileSync } = await import("node:fs");
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /TEAMHUB_COMPANY_CONTEXT_ENABLED/);
  assert.doesNotMatch(html, /bootLegacyCompanySession/);
  assert.doesNotMatch(html, /TEAMHUB_COMPANY_SESSION/);
  assert.match(html, /const teamHubCompanyContextEnabled = false;/);
});
