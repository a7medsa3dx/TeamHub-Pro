import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const fromMatches = [...html.matchAll(/\.from\(\s*["']([^"']+)["']\s*\)/g)];
const resources = new Set(fromMatches.map((match) => match[1]));
const rpc = new Set([...html.matchAll(/\.rpc\(\s*["']([^"']+)["']/g)].map((match) => match[1]));
const edge = new Set([...html.matchAll(/functions\.invoke\(\s*["']([^"']+)["']/g)].map((match) => match[1]));

test("frontend tenant cutover baseline matches the measured production file", () => {
  assert.equal(fromMatches.length, 270);
  assert.equal(resources.size, 53);
  assert.equal((html.match(/employee_code/g) || []).length, 60);
  assert.equal((html.match(/company_id/g) || []).length, 0);
  assert.equal(rpc.size, 10);
  assert.equal(edge.size, 6);
});

test("storage resources are explicit and not misclassified as public tables", () => {
  for (const bucket of ["company-media", "employee-chat-files", "employee-signatures"]) {
    assert.ok(resources.has(bucket));
  }
});
