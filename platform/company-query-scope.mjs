/**
 * Fail-closed query helper for tenant-owned Supabase resources.
 * This is a frontend query constraint, NOT an authorization boundary.
 * Database RLS and trusted server checks must independently enforce scope.
 */
export function applyCompanyScope(query, companyId, { column = "company_id", resource = "unknown" } = {}) {
  if (!query || typeof query.eq !== "function") throw new TypeError(`Cannot scope ${resource}: query builder must expose eq()`);
  if (typeof companyId !== "string" || companyId.trim() === "") throw new TypeError(`Cannot scope ${resource}: an active company id is required`);
  if (column !== "company_id") throw new TypeError("Company scope must use the company_id column");
  return query.eq("company_id", companyId.trim());
}

/** Explicit allowlist guard for intentionally global resources; not authorization. */
export function assertGlobalResourceAccess(resource, { allowlist = [] } = {}) {
  if (!Array.isArray(allowlist) || !allowlist.includes(resource)) throw new Error(`Resource is not approved for global access: ${resource}`);
  return true;
}
