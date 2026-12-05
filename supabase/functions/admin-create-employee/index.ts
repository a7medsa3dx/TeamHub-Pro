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
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const respond = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

  try {
    if (req.method !== "POST") return respond({ error: "طريقة الطلب غير مسموحة" }, 405);
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return respond({ error: "يجب تسجيل دخول المدير أولاً" }, 401);

    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authClient = createClient(url, anonKey);
    const { data: authData, error: authError } = await authClient.auth.getUser(authorization.slice(7));
    if (authError || !authData.user) return respond({ error: "جلسة الدخول غير صالحة" }, 401);

    const admin = createClient(url, serviceKey);
    const { data: owner, error: ownerError } = await admin.from("profiles")
      .select("role, active").eq("id", authData.user.id).single();
    if (ownerError || owner?.role !== "owner" || owner?.active !== true) {
      return respond({ error: "غير مسموح إلا لمدير النظام" }, 403);
    }

    const { employee_code, full_name, username: rawUsername, password } = await req.json();
    const username = String(rawUsername ?? "").trim().toLowerCase();
    if (
      typeof employee_code !== "string" ||
      !/^[A-Z0-9_-]{3,20}$/.test(employee_code) ||
      typeof full_name !== "string" ||
      !full_name.trim() ||
      full_name.trim().length > 100 ||
      !/^[a-z0-9._-]{3,30}$/.test(username) ||
      typeof password !== "string" ||
      password.length < 8
    ) {
      return respond({ error: "تأكد من كود الموظف والاسم واسم المستخدم وكلمة المرور (8 أحرف على الأقل)" }, 400);
    }

    const [existingCode, existingUsername] = await Promise.all([
      admin.from("profiles").select("id").eq("employee_code", employee_code).maybeSingle(),
      admin.from("profiles").select("id").eq("username", username).maybeSingle(),
    ]);
    if (existingCode.error || existingUsername.error) return respond({ error: "تعذر التحقق من بيانات الحساب" }, 500);
    if (existingCode.data) return respond({ error: "كود الموظف مسجل بالفعل" }, 409);
    if (existingUsername.data) return respond({ error: "اسم المستخدم مستخدم بالفعل، اختر اسمًا آخر" }, 409);

    // Auth identity email is stable and independent of a company employee code.
    const authEmail = `${crypto.randomUUID()}@login.teamhub-pro.example.com`;
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: authEmail, password, email_confirm: true, user_metadata: { employee_code },
    });
    if (createError || !created.user) {
      console.error("admin-create-employee create user error", createError);
      return respond({ error: "تعذر إنشاء الحساب. تأكد أن الحساب غير موجود بالفعل." }, 400);
    }

    const { error: profileError } = await admin.from("profiles").insert({
      id: created.user.id,
      employee_code,
      username,
      auth_email: authEmail,
      full_name: full_name.trim(),
      role: "employee",
      active: true,
    });
    if (profileError) {
      await admin.auth.admin.deleteUser(created.user.id);
      if (profileError.code === "23505") return respond({ error: "اسم المستخدم أو كود الموظف مستخدم بالفعل" }, 409);
      console.error("admin-create-employee profile insert error", profileError);
      return respond({ error: "تعذر حفظ بيانات الموظف. لم يكتمل إنشاء الحساب." }, 400);
    }

    return respond({ success: true, message: "تم إنشاء حساب الموظف بنجاح", employee_code, username });
  } catch (error) {
    console.error("admin-create-employee error", error);
    return respond({ error: "حدث خطأ غير متوقع" }, 500);
  }
});
