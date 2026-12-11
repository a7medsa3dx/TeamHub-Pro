import {captureCompanyAdminScope} from "./company-attendance-report-client.mjs";

const PAGE_SIZE = 40;
const MAX_PAGE = 999;
const categories = ["open","closed","archived"];
const date = /^\d{4}-\d{2}-\d{2}$/;

export async function loadCompanyCampaigns({supabase,contextProvider,category="open",page=0}) {
  if (!categories.includes(category) || !Number.isInteger(page) || page < 0 || page > MAX_PAGE) {
    throw new Error("Invalid campaign filters.");
  }
  const scope = captureCompanyAdminScope(contextProvider);
  let query = supabase.from("campaign_summary")
    .select("company_id,campaign_id,title,status,starts_on,ends_on,archived_at")
    .eq("company_id",scope.companyId);
  query = category === "archived"
    ? query.not("archived_at","is",null)
    : query.is("archived_at",null).eq("status",category);
  const offset = page * PAGE_SIZE;
  const {data,error} = await query.order("starts_on",{ascending:false}).order("campaign_id",{ascending:false})
    .range(offset,offset+PAGE_SIZE);
  if (!scope.isCurrent()) return null;
  if (error) throw error;
  const ids = new Set();
  if (!Array.isArray(data) || data.length > PAGE_SIZE+1 || data.some(row=>{
    if (row?.company_id !== scope.companyId || !row.campaign_id || ids.has(row.campaign_id) ||
        typeof row.title !== "string" || !["open","closed"].includes(row.status) ||
        !date.test(row.starts_on) || (row.ends_on != null && !date.test(row.ends_on)) ||
        (category === "archived" ? !row.archived_at : row.archived_at !== null || row.status !== category)) return true;
    ids.add(row.campaign_id);
    return false;
  })) throw new Error("Invalid company campaign response.");
  return {campaigns:data.slice(0,PAGE_SIZE),page,hasNext:data.length>PAGE_SIZE && page<MAX_PAGE,isCurrent:scope.isCurrent};
}
