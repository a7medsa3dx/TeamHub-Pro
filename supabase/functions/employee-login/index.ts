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

Deno.serve(async (req) => {
  const cors = corsHeaders(req);
  const respond = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...cors, "Content-Type": "application/json" },
    });

  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return respond({ error: "طريقة الطلب غير مسموحة" }, 405);

  try {
    const body = await req.json();
    const username = String(body.username ?? "").trim().toLowerCase();
    const password = body.password;
    const language = body.locale === "en" ? "en" : "ar";
    const invalid = language === "en" ? "Invalid username or password." : "اسم المستخدم أو كلمة المرور غير صحيحة";

    // employee_code is deliberately not accepted as a login identifier.
    if (!/^[a-z0-9._-]{3,30}$/.test(username) || typeof password !== "string" || password.length < 8) {
      return respond({ error: invalid }, 401);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return respond({ error: "Authentication service unavailable." }, 503);

    const admin = createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("id, username, employee_code, active")
      .eq("username", username)
      .maybeSingle();

    if (profileError || !profile) return respond({ error: invalid }, 401);

    // Resolve the existing Auth identity by immutable user UUID. Never expose its email.
    const { data: authRecord, error: authRecordError } = await admin.auth.admin.getUserById(profile.id);
    const email = authRecord.user?.email;
    if (authRecordError || !email) return respond({ error: invalid }, 401);

    const client = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data, error: loginError } = await client.auth.signInWithPassword({ email, password });

    if (loginError || !data.session || data.user.id !== profile.id) {
      return respond({ error: invalid }, 401);
    }

    if (profile.active !== true) {
      return respond({
        code: "ACCOUNT_SUSPENDED",
        error: language === "en"
          ? "Your access to TEAMHUB is currently suspended."
          : "تم إيقاف حسابك عن استخدام TEAMHUB حاليًا.",
      }, 403);
    }

    return respond({
      success: true,
      session: data.session,
      employee: {
        id: profile.id,
        employee_code: profile.employee_code,
        username: profile.username,
      },
    });
  } catch {
    return respond({ error: "حدث خطأ غير متوقع" }, 500);
  }
});
