import {captureCompanyAdminScope} from "./company-attendance-report-client.mjs";
import {readCompanyReportPages} from "./company-home-reports-client.mjs";

const fieldList = "id,employee_id,campaign_id,campaign_title_snapshot,report_date,total_messages,interested,no_reply,not_interested,with_them,edit_count";
const validDay = date => typeof date === "string" && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date);

export async function loadCompanyManagerReports({supabase,contextProvider,date,policyDate,loadEmployeeChoices}) {
  if (!validDay(date) || !validDay(policyDate) || date > policyDate) throw new Error("Invalid report date.");
  const scope = captureCompanyAdminScope(contextProvider);
  const read = (table,columns) => supabase.from(table).select(columns).eq("company_id",scope.companyId);
  const [employees,settings] = await Promise.all([
    loadEmployeeChoices({activeOnly:false}),
    readCompanyReportPages(scope, () => read("employee_task_settings","employee_id,setting_value")
      .eq("setting_key","reports_visible_to_manager").lte("effective_from",policyDate)
      .order("employee_id").order("effective_from",{ascending:false}).order("updated_at",{ascending:false}))
  ]);
  if (!scope.isCurrent() || !settings) return null;
  if (!Array.isArray(employees)) throw new Error("Invalid company roster.");
  const visibility = new Map();
  for (const row of settings) {
    if (!visibility.has(row.employee_id)) visibility.set(row.employee_id,row.setting_value ?? true);
  }
  const staff = new Map(employees.filter(person => person?.id && (!visibility.has(person.id) || visibility.get(person.id) === true))
    .map(person => [person.id,person]));
  const ids = [...staff.keys()];
  const results = [];
  // Bound each URL and never request reports for employees hidden by company policy.
  for (let offset = 0; offset < ids.length && scope.isCurrent(); offset += 60) {
    const batch = ids.slice(offset,offset+60);
    const rows = await readCompanyReportPages(scope, () => read("daily_reports",fieldList)
      .eq("report_date",date).in("employee_id",batch)
      .order("employee_id").order("created_at",{ascending:false}).order("id"));
    if (!rows || !scope.isCurrent()) return null;
    for (const row of rows) {
      if (row.report_date !== date || !staff.has(row.employee_id)) throw new Error("Invalid company reports result.");
      results.push({...row,employeeName:staff.get(row.employee_id).full_name});
    }
  }
  if (!scope.isCurrent()) return null;
  results.sort((a,b) => String(a.employeeName ?? "").localeCompare(String(b.employeeName ?? "")) || String(a.id).localeCompare(String(b.id)));
  return {rows:results,isCurrent:scope.isCurrent};
}
