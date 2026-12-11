import test from "node:test";
import assert from "node:assert/strict";
import {
  loadCompanyMemberLeaveSettings,
  loadCompanyMemberLeaveHistory,
  loadCompanyMemberLeaveBalance,
  loadCompanyLeaveList,
  saveCompanyMemberLeaveSettings
} from "../platform/company-member-leave-settings-client.mjs";

const companyId = "11111111-1111-4111-8111-111111111111";
const employeeId = "22222222-2222-4222-8222-222222222222";
const settings = {
  monthly_leave_limit: 4,
  annual_leave_allowance: 9,
  max_consecutive_annual_days: 3
};
function provider(overrides = {}) {
  return {
    enabled: true,
    getSnapshot: () => ({
      gate: {
        allowed: true,
        decision: "open_dashboard",
        companyId,
        role: "owner",
        ...overrides
      }
    })
  };
}
function mockSupabase(response = {}) {
  const calls = [];
  return {
    calls,
    functions: {
      invoke: async (name, options) => {
        calls.push({ name, options });
        return {
          data: {
            success: true,
            company_id: companyId,
            employee_id: employeeId,
            settings,
            ...response
          },
          error: null
        };
      }
    }
  };
}

test("leave settings read is company-scoped and validates the server response", async () => {
  const supabase = mockSupabase();
  const result = await loadCompanyMemberLeaveSettings({ supabase, contextProvider: provider(), employeeId });
  assert.deepEqual(result, settings);
  assert.deepEqual(supabase.calls[0], {
    name: "company-member-leave-settings",
    options: { body: { action: "read", company_id: companyId, employee_id: employeeId } }
  });
});

test("leave settings save sends bounded values and uses the server-returned record", async () => {
  const supabase = mockSupabase();
  const result = await saveCompanyMemberLeaveSettings({
    supabase, contextProvider: provider(), employeeId, settings
  });
  assert.deepEqual(result, settings);
  assert.equal(supabase.calls[0].options.body.action, "save");
  assert.equal(supabase.calls[0].options.body.company_id, companyId);
});

test("disabled, non-admin, invalid employee and invalid settings fail closed", async () => {
  const supabase = mockSupabase();
  await assert.rejects(loadCompanyMemberLeaveSettings({
    supabase, contextProvider: { enabled: false }, employeeId
  }), /not enabled/);
  await assert.rejects(loadCompanyMemberLeaveSettings({
    supabase, contextProvider: provider({ role: "member" }), employeeId
  }), /active company owner\/admin/);
  await assert.rejects(loadCompanyMemberLeaveSettings({
    supabase, contextProvider: provider(), employeeId: "not-a-uuid"
  }), /active company owner\/admin/);
  await assert.rejects(saveCompanyMemberLeaveSettings({
    supabase, contextProvider: provider(), employeeId,
    settings: { ...settings, annual_leave_allowance: 500 }
  }), /Invalid leave settings/);
  assert.equal(supabase.calls.length, 0);
});

test("mismatched company or employee response is rejected", async () => {
  const supabase = mockSupabase({ company_id: "33333333-3333-4333-8333-333333333333" });
  await assert.rejects(loadCompanyMemberLeaveSettings({
    supabase, contextProvider: provider(), employeeId
  }), /Unable to load/);
});

test("tenant leave history reads only selected company and employee, with scoped settings", async () => {
  const supabase = mockSupabase();
  const calls = [];
  const rows = [{ leave_date: "2026-12-10", reason: "annual_leave", leave_type: "annual_leave" }];
  const query = {
    select: (...args) => (calls.push(["select", ...args]), query),
    eq: (...args) => (calls.push(["eq", ...args]), query),
    order: (...args) => (calls.push(["order", ...args]), Promise.resolve({ data: rows }))
  };
  supabase.from = resource => (calls.push(["from", resource]), query);
  const result = await loadCompanyMemberLeaveHistory({ supabase, contextProvider: provider(), employeeId });
  assert.deepEqual(result.rows, rows);
  assert.deepEqual(result.settings, settings);
  assert.deepEqual(calls, [
    ["from", "employee_days_off"], ["select", "leave_date,reason,leave_type"],
    ["eq", "company_id", companyId], ["eq", "employee_id", employeeId],
    ["order", "leave_date", { ascending: false }]
  ]);
});

test("tenant leave history drops a result if active company changes in flight", async () => {
  const supabase = mockSupabase();
  let resolveOrder, queryStarted;
  const started = new Promise(resolve => { queryStarted = resolve; });
  const query = {
    select: () => query,
    eq: () => query,
    order: () => new Promise(resolve => { resolveOrder = resolve; queryStarted(); })
  };
  supabase.from = () => query;
  let selected = companyId;
  const contextProvider = { enabled: true, getSnapshot: () => provider({ companyId: selected }).getSnapshot() };
  const result = loadCompanyMemberLeaveHistory({ supabase, contextProvider, employeeId });
  await started;
  selected = "33333333-3333-4333-8333-333333333333";
  resolveOrder({ data: [] });
  assert.equal(await result, null);
});

test("tenant leave balance reads only balance fields and limits rows to the requested year", async () => {
  const supabase = mockSupabase();
  const calls = [];
  const query = {
    select: (...args) => (calls.push(["select", ...args]), query),
    eq: (...args) => (calls.push(["eq", ...args]), query),
    gte: (...args) => (calls.push(["gte", ...args]), query),
    lte: (...args) => (calls.push(["lte", ...args]), query),
    order: () => Promise.resolve({ data: [] })
  };
  supabase.from = () => query;
  await assert.rejects(loadCompanyMemberLeaveBalance({ supabase, contextProvider: provider(), employeeId, year: "bad" }), /Invalid leave balance year/);
  assert.equal(supabase.calls.length, 0);
  const result = await loadCompanyMemberLeaveBalance({ supabase, contextProvider: provider(), employeeId, year: "2026" });
  assert.deepEqual(result.rows, []);
  assert.deepEqual(calls, [
    ["select", "leave_date,leave_type"],
    ["eq", "company_id", companyId], ["eq", "employee_id", employeeId],
    ["gte", "leave_date", "2026-01-01"], ["lte", "leave_date", "2026-12-31"]
  ]);
});

test("company leave list scopes every row and rejects non-admin contexts before querying", async () => {
  const supabase = mockSupabase(), calls = [];
  const query = {
    select: (...args) => (calls.push(["select", ...args]), query),
    eq: (...args) => (calls.push(["eq", ...args]), query),
    order: (...args) => (calls.push(["order", ...args]), Promise.resolve({ data: [] }))
  };
  supabase.from = resource => (calls.push(["from", resource]), query);
  await assert.rejects(loadCompanyLeaveList({ supabase, contextProvider: provider({ role: "member" }) }), /active company owner\/admin/);
  assert.deepEqual(calls, []);
  const result = await loadCompanyLeaveList({ supabase, contextProvider: provider() });
  assert.deepEqual(result.rows, []);
  assert.deepEqual(calls, [
    ["from", "employee_days_off"], ["select", "id,employee_id,leave_date,leave_type,reason"],
    ["eq", "company_id", companyId], ["order", "leave_date", { ascending: false }]
  ]);
});
