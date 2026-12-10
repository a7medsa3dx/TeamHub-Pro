import test from "node:test";
import assert from "node:assert/strict";
import {
  loadCompanyMemberLeaveSettings,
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
