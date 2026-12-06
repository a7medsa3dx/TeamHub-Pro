import { createClient } from "npm:@supabase/supabase-js@2";
import { resolveTenantActor } from "../_shared/tenant-auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://teamhub-pro.pages.dev",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const respond = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  try {
    if (req.method !== "POST") return respond({ error: "طريقة الطلب غير مسموحة" }, 405);
    const { username, password, locale } = await req.json();
    const language = locale === "en" ? "en" : "ar";
    const loginName = String(username ?? "").trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(loginName) || typeof password !== "string" || password.length < 8) {
      return respond({ error: language === "en" ? "Invalid username or password." : "اسم المستخدم أو كلمة المرور غير صحيحة." }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(url, serviceKey);

    // Username is the only login identifier. Employee codes are never accepted as login aliases.
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("id, employee_code, username, auth_email, active, account_status")
      .eq("username", loginName)
      .maybeSingle();

    if (profileError || !profile) {
      return respond({ error: language === "en" ? "Invalid username or password." : "اسم المستخدم أو كلمة المرور غير صحيحة." }, 401);
    }

    const email = String(profile.auth_email ?? "").trim().toLowerCase();
    if (!email) {
      console.error("employee-login missing stable Auth email mapping", profile.id);
      return respond({ error: language === "en" ? "Account identity is not configured." : "تعذر التحقق من هوية الحساب." }, 403);
    }

    if (profile.active !== true || profile.account_status !== "active") {
      return respond({
        code: "ACCOUNT_SUSPENDED",
        error: language === "en"
          ? "Your access to TEAMHUB is currently suspended."
          : "تم إيقاف حسابك عن استخدام TEAMHUB حاليًا."
      }, 403);
    }

    // Enable tenant membership enforcement only after the approved additive
    // schema migration and frontend company-selection cutover are deployed.
    // Default-off preserves the existing single-company production login path.
    const tenantMembershipsEnforced =
      Deno.env.get("TENANT_COMPANY_MEMBERSHIPS_ENFORCED") === "true";
    const membershipResolution = tenantMembershipsEnforced
      ? await resolveTenantActor(admin, profile.id)
      : null;

    if (membershipResolution && !membershipResolution.ok &&
        membershipResolution.code !== "COMPANY_SELECTION_REQUIRED") {
      const code = membershipResolution.code;
      const message = language === "en"
        ? "Your account has no active company access. Contact a company administrator."
        : "لا توجد عضوية شركة نشطة لحسابك. تواصل مع مسؤول الشركة.";
      return respond({ code, error: message }, 403);
    }

    const client = createClient(url, anonKey);
    const { data, error: loginError } = await client.auth.signInWithPassword({ email, password });
    if (loginError || !data.session || data.user.id !== profile.id) {
      return respond({ error: language === "en" ? "Invalid username or password." : "اسم المستخدم أو كلمة المرور غير صحيحة." }, 401);
    }

    return respond({
      success: true,
      session: data.session,
      requires_company_selection: membershipResolution !== null &&
        !membershipResolution.ok &&
        membershipResolution.code === "COMPANY_SELECTION_REQUIRED",
      session_company_id: membershipResolution?.ok ? membershipResolution.actor.companyId : null,
      employee: { id: profile.id, employee_code: profile.employee_code, username: profile.username }
    });
  } catch (error) {
    console.error("employee-login error", error);
    return respond({ error: "حدث خطأ غير متوقع" }, 500);
  }
});
