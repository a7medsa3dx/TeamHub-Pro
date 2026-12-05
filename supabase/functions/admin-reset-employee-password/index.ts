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
    if (!authorization?.startsWith("Bearer ")) return respond({ error: "يجب تسجيل دخول المدير أولاً" }, 401);

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return respond({ error: "خدمة الحسابات غير متاحة حاليًا." }, 503);

    const authClient = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: authData, error: authError } = await authClient.auth.getUser(authorization.slice(7));
    if (authError || !authData.user) return respond({ error: "جلسة الدخول غير صالحة" }, 401);

    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: owner, error: ownerError } = await admin.from("profiles")
      .select("role, active").eq("id", authData.user.id).single();
    if (ownerError || owner?.role !== "owner" || owner?.active !== true) {
      return respond({ error: "غير مسموح إلا لمدير النظام" }, 403);
    }

    const body = await req.json();
    const employee_id = body.employee_id;
    const new_password = body.new_password;
    if (
      typeof employee_id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(employee_id) ||
      typeof new_password !== "string" ||
      new_password.length < 8 ||
      !/[A-Z]/.test(new_password) ||
      !/[0-9]/.test(new_password)
    ) {
      return respond({ error: "كلمة المرور يجب أن تكون 8 أحرف على الأقل وتحتوي على حرف إنجليزي كبير ورقم." }, 400);
    }

    const { data: employee, error: employeeError } = await admin.from("profiles")
      .select("id, role, active").eq("id", employee_id).single();
    if (employeeError || !employee || employee.role !== "employee") {
      return respond({ error: "الموظف غير موجود" }, 404);
    }

    const { error: updateError } = await admin.auth.admin.updateUserById(employee.id, { password: new_password });
    if (updateError) return respond({ error: "تعذر تغيير كلمة المرور" }, 400);

    return respond({ success: true, message: "تم تغيير كلمة مرور الموظف بنجاح" });
  } catch {
    return respond({ error: "حدث خطأ غير متوقع" }, 500);
  }
});
