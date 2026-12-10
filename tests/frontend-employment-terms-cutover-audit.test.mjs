import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

function sourceBetween(startMarker, endMarker) {
  const start = html.indexOf(startMarker);
  assert.notEqual(start, -1, `Missing source marker: ${startMarker}`);
  const end = html.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, `Missing end marker after: ${startMarker}`);
  return html.slice(start, end);
}

test("employment terms tenant reads are separated from legacy mutation blockers", () => {
  const save = sourceBetween("async function saveEmploymentTermsDraft(", "async function");
  const publish = sourceBetween("async function publishEmploymentTerms(", "async function");
  const remove = sourceBetween("async function deleteEmploymentTermsDraft(", "async function");

  assert.match(save, /\.from\(["']profiles["']\)/, "legacy draft save still reads profile job title");
  assert.match(save, /\.from\(["']employee_employment_terms["']\)/);
  assert.match(publish, /\.update\(/);
  assert.match(remove, /\.delete\(/);
  for (const source of [save, publish, remove]) {
    assert.match(source, /employee_id/);
  }
});

test("employment terms legacy workflow cannot be mistaken for an enabled tenant cutover", () => {
  assert.match(html, /const teamHubCompanyContextEnabled = false/);
  assert.match(html, /async function loadCompanyAdminEmployeeChoices/);
  assert.match(html, /loadCompanyMemberAdminRoster/);
});

test("tenant employment-terms read views use the company-scoped Edge Function client", () => {
  assert.match(html, /async function loadTenantEmploymentTermsData/);
  assert.match(html, /loadCompanyEmploymentTerms/);
  for (const name of ["loadEmployeeTerms", "loadManagerEmploymentResponse", "loadEmploymentTermsHistory"]) {
    const start = html.indexOf(`async function ${name}(`);
    const end = html.indexOf("\nasync function ", start + 10);
    const source = html.slice(start, end < 0 ? html.length : end);
    assert.match(source, /loadTenantEmploymentTermsData\(employeeId\)/, `${name} must use tenant-scoped reads`);
  }
});

test("tenant manager response renders only the server-issued signature URL", () => {
  const start = html.indexOf("async function loadManagerEmploymentResponse(");
  const end = html.indexOf("\\nasync function ", start + 10);
  const source = html.slice(start, end < 0 ? html.length : end);
  assert.match(source, /tenantData && acknowledgement\.signature_url/);
  assert.match(source, /image\.src = acknowledgement\.signature_url/);
  assert.match(source, /acknowledgement\.signature_path && !tenantData/);
});

test("employment-terms mutations remain fail-closed until server-side mutation endpoints exist", () => {
  for (const name of ["saveEmploymentTermsDraft", "publishEmploymentTerms", "deleteEmploymentTermsDraft"]) {
    const start = html.indexOf(`async function ${name}(`);
    const end = html.indexOf("\nasync function ", start + 10);
    const source = html.slice(start, end < 0 ? html.length : end);
    assert.match(source, /await assertEmploymentTermsTenantCutoverReady\(\)/, `${name} must not use legacy writes`);
  }
});
