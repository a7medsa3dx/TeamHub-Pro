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
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return respond({ error: "سجّل الدخول أولاً" }, 401);

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return respond({ error: "خدمة الحسابات غير متاحة حاليًا." }, 503);

    const authClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser(authorization.slice(7));
    if (authError || !authData.user) return respond({ error: "جلسة الدخول غير صالحة" }, 401);

    const admin = createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("id, role, active")
      .eq("id", authData.user.id)
      .single();

    if (profileError || !profile || !["owner", "employee"].includes(profile.role) || profile.active !== true) {
      return respond({ error: "الحساب غير نشط أو غير مسموح له بتعديل بياناته." }, 403);
    }

    const body = await req.json();
    const username = String(body.username ?? "").trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(username)) {
      return respond({ error: "اسم المستخدم يجب أن يكون من 3 إلى 30 حرفًا أو رقمًا بالإنجليزية." }, 400);
    }

    const duplicate = await admin.from("profiles")
      .select("id")
      .ilike("username", username)
      .neq("id", profile.id)
      .maybeSingle();

    if (duplicate.error) return respond({ error: "تعذر التحقق من اسم المستخدم." }, 500);
    if (duplicate.data) return respond({ error: "اسم المستخدم مستخدم بالفعل، اختر اسمًا آخر." }, 409);

    const { error: saveError } = await admin.from("profiles")
      .update({ username })
      .eq("id", profile.id);

    if (saveError?.code === "23505") {
      return respond({ error: "اسم المستخدم مستخدم بالفعل، اختر اسمًا آخر." }, 409);
    }
    if (saveError) return respond({ error: "تعذر حفظ اسم المستخدم." }, 500);

    return respond({ success: true, username, message: "تم تحديث اسم المستخدم بنجاح" });
  } catch {
    return respond({ error: "حدث خطأ غير متوقع" }, 500);
  }
});
