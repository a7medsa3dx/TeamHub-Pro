import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const cors = () => ({
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
});
const VAPID_PUBLIC_KEY = "BPnDJivmT3RNUqM0s3n1v7hRc4Qi0qymeQA3eFCfBuPcnvH53aQ3bHPveviXJEmSMY1UU6B8rPNQFoRPZa0Cjro";

Deno.serve(async (req: Request) => {
  const h = { ...cors(), "Content-Type": "application/json" };
  const out = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: h });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors() });
  if (req.method !== "POST") return out({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
    if (!serviceKey) throw new Error("Missing Supabase server secret");
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return out({ error: "Unauthorized" }, 401);
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user) return out({ error: "Unauthorized" }, 401);

    const body = await req.json().catch(() => ({}));
    const isTest = body.test === true;
    const messageId = String(body.message_id || "");
    if (!isTest && !/^[0-9a-f-]{36}$/i.test(messageId)) return out({ error: "Invalid message id" }, 400);

    const { data: sender } = await admin.from("profiles").select("id,role,active,full_name").eq("id", user.id).maybeSingle();
    if (!sender || !sender.active) return out({ error: "Inactive account" }, 403);

    let recipientId = "";
    let title = "";
    let preview = "";
    let tag = "";
    if (isTest) {
      recipientId = user.id; title = "TEAMHUB"; preview = "✅ اختبار الإشعارات يعمل / Notifications work"; tag = "el-test-" + Date.now();
    } else {
      const { data: message, error: messageError } = await admin.from("employee_chat_messages").select("id,employee_id,sender_id,body,attachment_name").eq("id", messageId).maybeSingle();
      if (messageError || !message || message.sender_id !== user.id) return out({ error: "Message not found or sender mismatch" }, 403);
      if (sender.role === "owner") {
        recipientId = message.employee_id;
      } else {
        if (message.employee_id !== user.id) return out({ error: "Thread mismatch" }, 403);
        const { data: owners } = await admin.from("profiles").select("id").eq("role", "owner").eq("active", true).limit(1);
        recipientId = owners?.[0]?.id || "";
      }
      title = sender.role === "owner" ? "رسالة من الإدارة" : (sender.full_name || "موظف");
      preview = (message.body || (message.attachment_name ? "📎 " + message.attachment_name : "لديك رسالة جديدة")).slice(0, 120);
      tag = "el-chat-" + message.id;
    }
    if (!recipientId || (!isTest && recipientId === user.id)) return out({ sent: 0 });

    const { data: preference } = await admin.from("employee_chat_preferences").select("push_enabled").eq("user_id", recipientId).maybeSingle();
    if (!preference?.push_enabled) return out({ sent: 0, reason: "push_disabled" });

    const { data: privateKey, error: secretError } = await admin.rpc("get_el_lithy_vapid_private_key");
    if (secretError || !privateKey) throw new Error("Push signing key is not available");
    webpush.setVapidDetails("mailto:admin@teamhub.app", VAPID_PUBLIC_KEY, privateKey);

    const { data: subscriptions, error: subscriptionsError } = await admin.from("employee_push_subscriptions").select("id,endpoint,p256dh,auth_secret").eq("user_id", recipientId);
    if (subscriptionsError) throw subscriptionsError;
    if (!subscriptions?.length) return out({ sent: 0, reason: "no_subscriptions" });

    let sent = 0;
    const stale: string[] = [];
    for (const sub of subscriptions) {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth_secret } },
          JSON.stringify({ title: title.slice(0, 42), body: preview, url: "/?open=chat", tag, kind: isTest ? "test" : "chat", timestamp: Date.now(), vibrate: [180, 90, 180], silent: false }),
          { TTL: 86400, urgency: "high" }
        );
        sent++;
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) stale.push(sub.id);
        else console.error("Web push delivery failed", status, String(error));
      }
    }
    if (stale.length) await admin.from("employee_push_subscriptions").delete().in("id", stale);
    return out({ sent, stale: stale.length });
  } catch (error) {
    console.error("send-chat-push", error);
    return out({ error: error instanceof Error ? error.message : "Push failed" }, 500);
  }
});
