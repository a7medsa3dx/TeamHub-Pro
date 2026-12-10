import { createClient } from "npm:@supabase/supabase-js@2";
import {
  resolveActiveCompanyTeamIds,
  resolveTenantActor,
  requireTenantRole,
} from "../_shared/tenant-auth.ts";
import { readLimitedRequestBody } from "../_shared/read-limited-request-body.mjs";

const ALLOWED_ORIGINS = new Set([
  "https://teamhub-pro.pages.dev",
  "https://el-lithy-group.pages.dev",
]);

function corsHeaders(req: Request) {
  const origin = req.headers.get("Origin") ?? "";
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const respond = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

  try {
    if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);
    if (Deno.env.get("TENANT_EMPLOYMENT_TERMS_ENABLED") !== "true") {
      return respond({ code: "EMPLOYMENT_TERMS_NOT_ENABLED", error: "Tenant employment terms are not enabled yet." }, 403);
    }

    const authorization = req.headers.get("Authorization") ?? "";
    if (!authorization.startsWith("Bearer ")) {
      return respond({ code: "AUTH_REQUIRED", error: "Sign in is required." }, 401);
    }

    const rawBody = await readLimitedRequestBody(req, 4096);
    if (rawBody === null) return respond({ code: "REQUEST_TOO_LARGE", error: "Request body exceeds the allowed size." }, 413);

    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return respond({ error: "Invalid JSON body." }, 400);
      body = parsed as Record<string, unknown>;
    } catch {
      return respond({ error: "Invalid JSON body." }, 400);
    }

    const employeeId = body.employee_id;
    if (typeof employeeId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(employeeId)) {
      return respond({ code: "INVALID_EMPLOYEE", error: "A valid employee is required." }, 400);
    }
    const requestedCompanyId = body.company_id;
    if (requestedCompanyId !== undefined && (typeof requestedCompanyId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestedCompanyId))) {
      return respond({ code: "COMPANY_ACCESS_DENIED", error: "Invalid company selection." }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) {
      console.error("company-employment-terms missing environment variables");
      return respond({ error: "Service configuration error." }, 500);
    }

    const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await authClient.auth.getUser(authorization.slice(7));
    if (authError || !authData.user) return respond({ code: "AUTH_REQUIRED", error: "Session is invalid." }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const resolution = await resolveTenantActor(
      admin,
      authData.user.id,
      typeof requestedCompanyId === "string" ? requestedCompanyId : null,
    );
    if (!resolution.ok) {
      const status = resolution.code === "COMPANY_SELECTION_REQUIRED" ? 409 : resolution.code === "AUTH_REQUIRED" ? 401 : 403;
      return respond({ code: resolution.code, error: "An active company membership is required." }, status);
    }

    const actor = resolution.actor;
    const selfRead = actor.userId === employeeId && actor.role === "member";
    const targetResult = await admin.from("company_memberships")
      .select("user_id, company_id, role, status")
      .eq("company_id", actor.companyId)
      .eq("user_id", employeeId)
      .eq("status", "active")
      .maybeSingle();
    if (targetResult.error) {
      console.error("company-employment-terms target membership lookup failed");
      return respond({ error: "Unable to verify employee access." }, 500);
    }
    const target = targetResult.data;
    if (!target || target.role !== "member") return respond({ code: "EMPLOYEE_ACCESS_DENIED", error: "Employee is not an active member of this company." }, 403);

    let authorized = selfRead;
    if (!authorized && requireTenantRole(actor, ["owner", "admin", "manager"])) authorized = true;
    if (!authorized && actor.role === "team_leader") {
      const [actorTeams, targetTeams] = await Promise.all([
        resolveActiveCompanyTeamIds(admin, actor.companyId, actor.userId),
        resolveActiveCompanyTeamIds(admin, actor.companyId, employeeId),
      ]);
      const targetSet = new Set(targetTeams);
      authorized = actorTeams.some((teamId) => targetSet.has(teamId));
    }
    if (!authorized) return respond({ code: "EMPLOYEE_ACCESS_DENIED", error: "You cannot view this employee's employment terms." }, 403);

    const termsResult = await admin.from("employee_employment_terms")
      .select("*")
      .eq("company_id", actor.companyId)
      .eq("employee_id", employeeId)
      .order("version_number", { ascending: false });
    if (termsResult.error) {
      console.error("company-employment-terms terms lookup failed");
      return respond({ error: "Unable to load employment terms." }, 500);
    }
    const terms = Array.isArray(termsResult.data) ? termsResult.data : [];
    const termIds = terms.map((item: { id?: unknown }) => item.id).filter((id: unknown): id is string => typeof id === "string");

    if (termIds.length === 0) return respond({ success: true, company_id: actor.companyId, terms: [], acknowledgements: [], responses: [] });

    const [ackResult, responseResult] = await Promise.all([
      admin.from("employee_employment_acknowledgements").select("*")
        .eq("company_id", actor.companyId).eq("employee_id", employeeId).in("terms_id", termIds),
      admin.from("employee_employment_responses").select("*")
        .eq("company_id", actor.companyId).eq("employee_id", employeeId).in("terms_id", termIds),
    ]);
    if (ackResult.error || responseResult.error) {
      console.error("company-employment-terms acknowledgement/response lookup failed");
      return respond({ error: "Unable to load employment responses." }, 500);
    }

    const acknowledgements = await Promise.all((Array.isArray(ackResult.data) ? ackResult.data : []).map(async (ack: Record<string, unknown>) => {
      const { signature_path, ...safeAcknowledgement } = ack;
      if (typeof signature_path !== "string" || !signature_path) {
        return { ...safeAcknowledgement, signature_url: null };
      }
      const { data: signedFile, error: signedError } = await admin.storage
        .from("employee-signatures")
        .createSignedUrl(signature_path, 300);
      if (signedError || !signedFile?.signedUrl) {
        console.error("company-employment-terms signature URL creation failed");
        throw new Error("Unable to create authorized signature link");
      }
      return { ...safeAcknowledgement, signature_url: signedFile.signedUrl };
    }));

    return respond({
      success: true,
      company_id: actor.companyId,
      terms,
      acknowledgements,
      responses: Array.isArray(responseResult.data) ? responseResult.data : [],
    });
  } catch (error) {
    console.error("company-employment-terms error", error);
    return respond({ error: "Unexpected server error." }, 500);
  }
});
