const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadCompanyEmploymentTerms({
  supabase,
  contextProvider,
  employeeId,
} = {}) {
  if (contextProvider?.enabled !== true || typeof contextProvider.getSnapshot !== "function") {
    throw new Error("Company employment terms are not enabled.");
  }
  const snapshot = contextProvider.getSnapshot();
  const gate = snapshot?.gate;
  if (
    gate?.allowed !== true ||
    !UUID.test(String(gate.companyId ?? "")) ||
    !UUID.test(String(employeeId ?? ""))
  ) {
    throw new Error("An active company context and valid employee are required.");
  }
  if (typeof supabase?.functions?.invoke !== "function") {
    throw new TypeError("A Supabase Functions client is required.");
  }

  const { data, error } = await supabase.functions.invoke("company-employment-terms", {
    body: { company_id: gate.companyId, employee_id: employeeId },
  });
  if (error || data?.success !== true || data.company_id !== gate.companyId) {
    const failure = new Error(data?.error || error?.message || "Unable to load company employment terms.");
    failure.code = data?.code || "COMPANY_EMPLOYMENT_TERMS_REJECTED";
    throw failure;
  }
  if (
    !Array.isArray(data.terms) ||
    !Array.isArray(data.acknowledgements) ||
    !Array.isArray(data.responses)
  ) {
    throw new Error("Invalid company employment terms response.");
  }
  return Object.freeze({
    companyId: gate.companyId,
    terms: data.terms,
    acknowledgements: data.acknowledgements,
    responses: data.responses,
  });
}
