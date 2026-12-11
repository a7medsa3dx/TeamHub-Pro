/**
 * Browser client for the tenant-authorized company member update endpoint.
 *
 * The company ID is accepted only from the server-resolved context provider's
 * fail-closed dashboard gate. This client never falls back to direct profiles
 * writes and rejects confirmations that no longer match the initiating workspace.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function updateCompanyMemberProfile({
  supabase,
  contextProvider,
  employeeId,
  displayName,
  jobTitle = null,
  active
} = {}) {
  if (typeof supabase?.functions?.invoke !== "function") {
    throw new TypeError("A Supabase functions client is required");
  }
  if (contextProvider?.enabled !== true || typeof contextProvider.getSnapshot !== "function") {
    throw new Error("Company context is not enabled");
  }

  const snapshot = contextProvider.getSnapshot();
  const gate = snapshot?.gate;
  if (gate?.allowed !== true || gate.decision !== "open_dashboard" ||
      snapshot?.authStatus !== "authenticated" || typeof snapshot.userId !== "string" || !UUID.test(snapshot.userId) ||
      typeof gate.companyId !== "string" || !UUID.test(gate.companyId) ||
      !["owner", "admin"].includes(gate.role)) {
    throw new Error("An authorized active company owner/admin context is required");
  }
  if (typeof employeeId !== "string" || !UUID.test(employeeId) ||
      typeof displayName !== "string" || !displayName.trim() ||
      displayName.trim().length > 100 ||
      (jobTitle !== null && jobTitle !== undefined &&
        (typeof jobTitle !== "string" || jobTitle.trim().length > 100)) ||
      typeof active !== "boolean") {
    throw new TypeError("Invalid company member profile details");
  }

  const expectedName = displayName.trim();
  const expectedTitle = typeof jobTitle === "string" && jobTitle.trim() ? jobTitle.trim() : null;
  const { data, error } = await supabase.functions.invoke("admin-update-company-member", {
    body: {
      company_id: gate.companyId,
      employee_id: employeeId,
      display_name: expectedName,
      job_title: expectedTitle,
      active
    }
  });
  if (error) throw error;
  if (data?.success !== true) {
    const failure = new Error(data?.error || "Company member update was rejected");
    failure.code = data?.code || "COMPANY_MEMBER_UPDATE_REJECTED";
    throw failure;
  }
  const receipt = data.employee;
  if (receipt?.company_id !== gate.companyId || receipt.user_id !== employeeId ||
      receipt.display_name !== expectedName || receipt.job_title !== expectedTitle ||
      receipt.status !== (active ? "active" : "suspended")) {
    throw Object.assign(new Error("Company member confirmation did not match this operation"), {
      code: "COMPANY_MEMBER_CONFIRMATION_MISMATCH"
    });
  }
  const current = contextProvider.getSnapshot();
  if (current?.authStatus !== "authenticated" || current.userId !== snapshot.userId ||
      current.gate?.allowed !== true || current.gate.decision !== "open_dashboard" ||
      current.gate.companyId !== gate.companyId || current.gate.role !== gate.role) {
    throw Object.assign(new Error("Company changed while saving employee details"), {
      code: "COMPANY_MEMBER_CONTEXT_CHANGED"
    });
  }
  return receipt;
}
