import { createClient } from "npm:@supabase/supabase-js@2";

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

function slugify(value: string) {
  const normalized = value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const slug = normalized.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 54);
  return slug || "workspace";
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const respond = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

  try {
    if (req.method !== "POST") return respond({ error: "Method not allowed." }, 405);
    // Company creation stays disabled until operational company_id/RLS/RPC cutover is complete.
    if (Deno.env.get("TENANT_COMPANY_CREATION_ENABLED") !== "true") {
      return respond({ code: "COMPANY_CREATION_NOT_ENABLED", error: "Workspace creation is not enabled yet." }, 403);
    }

    const authorization = req.headers.get("Authorization") ?? "";
    if (!authorization.startsWith("Bearer ")) return respond({ code: "AUTH_REQUIRED", error: "Sign in is required." }, 401);

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) {
      console.error("company-create missing required environment variables");
      return respond({ error: "Service configuration error." }, 500);
    }

    const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await authClient.auth.getUser(authorization.slice(7));
    if (authError || !authData.user) return respond({ code: "AUTH_REQUIRED", error: "Session is invalid." }, 401);
    if (!authData.user.email_confirmed_at) return respond({ code: "EMAIL_NOT_VERIFIED", error: "Verify your account before creating a workspace." }, 403);

    const body = await req.json();
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const requestedSlug = typeof body?.slug === "string" ? body.slug.trim().toLowerCase() : "";
    if (name.length < 2 || name.length > 100) return respond({ error: "Company name must be between 2 and 100 characters." }, 400);
    if (requestedSlug && !/^[a-z0-9][a-z0-9-]{1,62}$/.test(requestedSlug)) {
      return respond({ error: "Workspace slug must use 2–63 lowercase letters, numbers, or hyphens." }, 400);
    }
    const baseSlug = slugify(name);
    const slug = requestedSlug || (baseSlug === "workspace"
      ? `workspace-${crypto.randomUUID().slice(0, 6)}`
      : baseSlug);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("id, full_name, active, account_status")
      .eq("id", authData.user.id)
      .maybeSingle();
    if (profileError) {
      console.error("company-create profile lookup failed", profileError);
      return respond({ error: "Unable to verify account status." }, 500);
    }
    if (!profile || profile.active !== true || profile.account_status !== "active") {
      return respond({ code: "ACCOUNT_INACTIVE", error: "Only active accounts can create a workspace." }, 403);
    }

    const { data: company, error: companyError } = await admin.from("companies")
      .insert({ name, slug, created_by: authData.user.id, status: "active" })
      .select("id, name, slug, status")
      .single();
    if (companyError || !company) {
      if (companyError?.code === "23505") return respond({ code: "SLUG_TAKEN", error: "This workspace address is already in use." }, 409);
      console.error("company-create company insert failed", companyError);
      return respond({ error: "Unable to create workspace." }, 500);
    }

    const { error: membershipError } = await admin.from("company_memberships").insert({
      company_id: company.id,
      user_id: authData.user.id,
      employee_code: null,
      display_name: profile.full_name,
      job_title: null,
      role: "owner",
      status: "active",
      joined_at: new Date().toISOString(),
    });
    if (membershipError) {
      console.error("company-create owner membership insert failed", membershipError);
      const { error: companyCleanupError } = await admin.from("companies").delete().eq("id", company.id);
      if (companyCleanupError) console.error("company-create company rollback incomplete", companyCleanupError);
      return respond({ error: "Workspace was not completed because the owner membership could not be created." }, 500);
    }

    const { error: settingsError } = await admin.from("company_workspace_settings").insert({
      company_id: company.id,
      address: "Not set",
      latitude: null,
      longitude: null,
      allowed_radius_m: 100,
      grace_minutes: 15,
      break_minutes: 60,
      timezone: "Africa/Cairo",
      work_start: "10:00",
      work_end: "18:00",
      manager_logo_url: null,
      employee_logo_url: null,
      late_check_in_enabled: true,
      late_check_in_amount: 50,
      early_check_out_enabled: true,
      early_check_out_amount: 50,
      daily_report_deduction_enabled: false,
      daily_report_activation_date: null,
      daily_report_deduction_amount: 50,
    });
    if (settingsError) {
      console.error("company-create settings insert failed", settingsError);
      const { error: settingsCleanupError } = await admin.from("company_workspace_settings").delete().eq("company_id", company.id);
      const { error: membershipCleanupError } = await admin.from("company_memberships").delete().eq("company_id", company.id);
      const { error: companyCleanupError } = await admin.from("companies").delete().eq("id", company.id);
      if (settingsCleanupError || membershipCleanupError || companyCleanupError) {
        console.error("company-create settings rollback incomplete", {
          settingsCleanupError,
          membershipCleanupError,
          companyCleanupError,
          companyId: company.id,
        });
      }
      return respond({ error: "Workspace was not completed because its settings could not be initialized." }, 500);
    }

    return respond({
      success: true,
      company,
      membership: { user_id: authData.user.id, company_id: company.id, role: "owner", status: "active" },
    }, 201);
  } catch (error) {
    console.error("company-create error", error);
    return respond({ error: "Unexpected server error." }, 500);
  }
});
