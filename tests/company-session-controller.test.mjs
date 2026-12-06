import test from "node:test";
import assert from "node:assert/strict";
import { createCompanySessionController } from "../platform/company-session-controller.mjs";

const companies = [
  { id: "co-a", name: "Alpha", role: "owner", slug: "alpha" },
  { id: "co-b", name: "Beta", role: "member", slug: "beta" }
];

function selected(company) {
  return {
    success: true,
    actor: { user_id: "user-1", company_id: company.id, role: company.role, employee_code: null },
    company,
    available_companies: companies,
    company_settings: { timezone: "Africa/Cairo" }
  };
}

test("loads a single server-resolved company into in-memory active session", async () => {
  const controller = createCompanySessionController({
    invoke: async (_name, options) => ({ data: selected(companies[0]), error: null })
  });
  const state = await controller.load();
  assert.equal(state.status, "ready");
  assert.equal(state.active.company.id, "co-a");
  assert.equal(state.active.actor.role, "owner");
  assert.equal(state.companies.length, 2);
});

test("requires explicit selection when the server reports multiple companies", async () => {
  const controller = createCompanySessionController({
    invoke: async () => ({
      data: {
        code: "COMPANY_SELECTION_REQUIRED",
        requires_company_selection: true,
        companies
      },
      error: null
    })
  });
  const state = await controller.load();
  assert.equal(state.status, "selection_required");
  assert.equal(state.active, null);
  assert.deepEqual(state.companies.map(item => item.id), ["co-a", "co-b"]);
});

test("rejects a company not offered by the server without invoking the endpoint", async () => {
  let calls = 0;
  const controller = createCompanySessionController({
    invoke: async () => {
      calls++;
      return { data: { code: "COMPANY_SELECTION_REQUIRED", requires_company_selection: true, companies }, error: null };
    }
  });
  await controller.load();
  const state = await controller.selectCompany("co-secret");
  assert.equal(state.status, "error");
  assert.equal(state.reason, "company_not_available");
  assert.equal(calls, 1);
});

test("resolves a selected company again through the authenticated server endpoint", async () => {
  const calls = [];
  const controller = createCompanySessionController({
    invoke: async (_name, options) => {
      calls.push(options.body);
      return { data: calls.length === 1
        ? { code: "COMPANY_SELECTION_REQUIRED", requires_company_selection: true, companies }
        : selected(companies[1]), error: null };
    }
  });
  await controller.load();
  const state = await controller.selectCompany("co-b");
  assert.deepEqual(calls, [{}, { company_id: "co-b" }]);
  assert.equal(state.status, "ready");
  assert.equal(state.active.company.id, "co-b");
});

test("reset invalidates in-flight responses and clears active company", async () => {
  let finish;
  const controller = createCompanySessionController({
    invoke: () => new Promise(resolve => { finish = resolve; })
  });
  const pending = controller.load();
  const reset = controller.reset();
  finish({ data: selected(companies[0]), error: null });
  await pending;
  assert.equal(reset.status, "idle");
  assert.equal(controller.getSnapshot().active, null);
});

test("session errors fail closed without retaining the previous company", async () => {
  let count = 0;
  const controller = createCompanySessionController({
    invoke: async () => {
      count++;
      return count === 1
        ? { data: selected(companies[0]), error: null }
        : { data: { code: "ACCOUNT_INACTIVE" }, error: { code: "403" } };
    }
  });
  await controller.load();
  const state = await controller.load();
  assert.equal(state.status, "error");
  assert.equal(state.active, null);
  assert.equal(state.reason, "account_inactive");
});

test("dispose prevents late requests from publishing a new active company", async () => {
  let finish;
  const changes = [];
  const controller = createCompanySessionController({
    onChange: state => changes.push(state.status),
    invoke: () => new Promise(resolve => { finish = resolve; })
  });
  const pending = controller.load();
  controller.dispose();
  finish({ data: selected(companies[0]), error: null });
  await pending;
  assert.equal(controller.getSnapshot().active, null);
  assert.equal(changes.at(-1), "loading");
});
