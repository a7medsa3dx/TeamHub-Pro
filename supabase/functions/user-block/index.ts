import { createClient } from "npm:@supabase/supabase-js@2";
import { canBlock } from "../../../platform/safety-policy.mjs";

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
    if (Deno.env.get("TENANT_USER_BLOCKS_ENABLED") !== "true") {
      return respond({ code: "USER_BLOCKS_NOT_ENABLED", error: "User blocking is not enabled yet." }, 403);
    }
    const authorization = req.headers.get("Authorization") ?? "";
    if (!authorization.startsWith("Bearer ")) {
      return respond({ code: "AUTH_REQUIRED", error: "Sign in is required." }, 401);
    }

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return respond({ error: "Invalid JSON body." }, 400);
    }
    const action = body?.action;
    const targetId = body?.target_user_id;
    if (!["block", "unblock"].includes(String(action)) ||
        typeof targetId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId)) {
      return respond({ error: "Invalid block action or target." }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) {
      console.error("user-block missing required environment variables");
      return respond({ error: "Service configuration error." }, 500);
    }

    const authClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser(authorization.slice(7));
    if (authError || !authData.user) {
      return respond({ code: "AUTH_REQUIRED", error: "Session is invalid." }, 401);
    }
    if (!canBlock(authData.user.id, targetId)) {
      return respond({ error: "You cannot block your own account." }, 400);
    }

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const [actorResult, targetResult] = await Promise.all([
      admin.from("profiles").select("id, active, account_status")
        .eq("id", authData.user.id).maybeSingle(),
      admin.from("profiles").select("id, active, account_status")
        .eq("id", targetId).maybeSingle(),
    ]);
    if (actorResult.error || targetResult.error) {
      return respond({ error: "Unable to verify account details." }, 500);
    }
    if (actorResult.data?.active !== true || actorResult.data?.account_status !== "active") {
      return respond({ code: "ACCOUNT_INACTIVE", error: "Account access is suspended." }, 403);
    }
    if (!targetResult.data || targetResult.data.active !== true || targetResult.data.account_status !== "active") return respond({ code: "TARGET_NOT_FOUND", error: "Account was not found." }, 404);

    if (action === "block") {
      const { error: insertError } = await admin.from("user_blocks")
        .upsert({
          blocker_id: authData.user.id,
          blocked_id: targetId,
        }, { onConflict: "blocker_id,blocked_id", ignoreDuplicates: true });
      if (insertError) {
        console.error("user-block insert failed");
        return respond({ error: "Unable to block this account." }, 500);
      }

      const now = new Date().toISOString();
      const [forward, reverse] = await Promise.all([
        admin.from("user_connections").update({
          status: "cancelled",
          updated_at: now,
          responded_at: now,
        }).eq("requester_id", authData.user.id)
          .eq("recipient_id", targetId)
          .in("status", ["pending", "accepted"]),
        admin.from("user_connections").update({
          status: "cancelled",
          updated_at: now,
          responded_at: now,
        }).eq("requester_id", targetId)
          .eq("recipient_id", authData.user.id)
          .in("status", ["pending", "accepted"]),
      ]);
      if (forward.error || reverse.error) {
        // The block itself is already committed and remains authoritative for access checks.
        console.error("user-block relationship cleanup was incomplete");
        return respond({
          success: true,
          blocked: true,
          relationship_cleanup_pending: true,
        }, 202);
      }
      return respond({ success: true, blocked: true });
    }

    const { error: deleteError } = await admin.from("user_blocks")
      .delete()
      .eq("blocker_id", authData.user.id)
      .eq("blocked_id", targetId);
    if (deleteError) {
      console.error("user-block removal failed");
      return respond({ error: "Unable to remove this block." }, 500);
    }
    return respond({ success: true, blocked: false });
  } catch (error) {
    console.error("user-block error", error);
    return respond({ error: "Unexpected server error." }, 500);
  }
});
