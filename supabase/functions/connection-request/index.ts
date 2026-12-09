import { createClient } from "npm:@supabase/supabase-js@2";
import { canRequestConnection, transitionConnection } from "../../../platform/relationship-policy.mjs";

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
    if (Deno.env.get("TENANT_CONNECTION_REQUESTS_ENABLED") !== "true") {
      return respond({ code: "CONNECTION_REQUESTS_NOT_ENABLED", error: "Connection requests are not enabled yet." }, 403);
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
    if (!["request", "accept", "decline", "cancel"].includes(String(action))) {
      return respond({ error: "Unsupported connection action." }, 400);
    }
    if (action === "request" &&
        (typeof body.recipient_id !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.recipient_id))) {
      return respond({ error: "A valid recipient is required." }, 400);
    }
    if (action !== "request" &&
        (typeof body.connection_id !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.connection_id))) {
      return respond({ error: "A valid connection is required." }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) {
      console.error("connection-request missing required environment variables");
      return respond({ error: "Service configuration error." }, 500);
    }

    const authClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser(authorization.slice(7));
    if (authError || !authData.user) {
      return respond({ code: "AUTH_REQUIRED", error: "Session is invalid." }, 401);
    }

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: actorProfile, error: actorError } = await admin.from("profiles")
      .select("id, active, account_status")
      .eq("id", authData.user.id)
      .maybeSingle();
    if (actorError) return respond({ error: "Unable to verify account status." }, 500);
    if (actorProfile?.active !== true || actorProfile?.account_status !== "active") {
      return respond({ code: "ACCOUNT_INACTIVE", error: "Account access is suspended." }, 403);
    }

    if (action === "request") {
      const recipientId = body.recipient_id as string;
      if (recipientId === authData.user.id) {
        return respond({ error: "You cannot connect to your own account." }, 400);
      }
      const [recipientResult, actorMemberships, recipientMemberships, blockForward, blockReverse, existingForward, existingReverse] = await Promise.all([
        admin.from("profiles").select("id, active, account_status, connection_policy")
          .eq("id", recipientId).maybeSingle(),
        admin.from("company_memberships").select("user_id, company_id, status")
          .eq("user_id", authData.user.id).eq("status", "active"),
        admin.from("company_memberships").select("user_id, company_id, status")
          .eq("user_id", recipientId).eq("status", "active"),
        admin.from("user_blocks").select("id")
          .eq("blocker_id", authData.user.id).eq("blocked_id", recipientId).maybeSingle(),
        admin.from("user_blocks").select("id")
          .eq("blocker_id", recipientId).eq("blocked_id", authData.user.id).maybeSingle(),
        admin.from("user_connections").select("id, status")
          .eq("requester_id", authData.user.id).eq("recipient_id", recipientId).maybeSingle(),
        admin.from("user_connections").select("id, status")
          .eq("requester_id", recipientId).eq("recipient_id", authData.user.id).maybeSingle(),
      ]);
      if ([recipientResult, actorMemberships, recipientMemberships, blockForward, blockReverse, existingForward, existingReverse]
        .some(result => result.error)) {
        console.error("connection-request eligibility lookup failed");
        return respond({ error: "Unable to verify connection eligibility." }, 500);
      }
      const recipient = recipientResult.data;
      if (!recipient || recipient.active !== true || recipient.account_status !== "active") {
        return respond({ code: "RECIPIENT_UNAVAILABLE", error: "This account is unavailable." }, 404);
      }
      if (blockForward.data || blockReverse.data) {
        return respond({ code: "BLOCKED", error: "Connection is unavailable." }, 403);
      }
      if (existingForward.data || existingReverse.data) {
        return respond({ code: "CONNECTION_EXISTS", error: "A connection record already exists." }, 409);
      }

      const memberships = [
        ...(Array.isArray(actorMemberships.data) ? actorMemberships.data : []),
        ...(Array.isArray(recipientMemberships.data) ? recipientMemberships.data : []),
      ].map(row => ({
        userId: row.user_id,
        companyId: row.company_id,
        status: row.status,
      }));
      const allowed = canRequestConnection({
        requester: { userId: authData.user.id, status: "active" },
        recipient: { userId: recipient.id, status: recipient.account_status },
        recipientPolicy: recipient.connection_policy,
        memberships,
        blocks: [],
      });
      if (!allowed) {
        return respond({ code: "CONNECTION_NOT_ALLOWED", error: "This person is not accepting connection requests from you." }, 403);
      }

      const { data: created, error: createError } = await admin.from("user_connections")
        .insert({
          requester_id: authData.user.id,
          recipient_id: recipientId,
          status: "pending",
        })
        .select("id, requester_id, recipient_id, status, created_at")
        .maybeSingle();
      if (createError) {
        if (createError.code === "23505") {
          return respond({ code: "CONNECTION_EXISTS", error: "A connection record already exists." }, 409);
        }
        console.error("connection-request create failed");
        return respond({ error: "Unable to create connection request." }, 500);
      }
      return respond({ success: true, connection: created }, 201);
    }

    const { data: current, error: currentError } = await admin.from("user_connections")
      .select("id, requester_id, recipient_id, status")
      .eq("id", body.connection_id as string)
      .maybeSingle();
    if (currentError) return respond({ error: "Unable to load connection." }, 500);
    if (!current) return respond({ code: "CONNECTION_NOT_FOUND", error: "Connection was not found." }, 404);

    const nextStatus = action === "accept" ? "accepted"
      : action === "decline" ? "declined" : "cancelled";
    let transitioned;
    try {
      transitioned = transitionConnection({
        requesterId: current.requester_id,
        recipientId: current.recipient_id,
        status: current.status,
      }, nextStatus, authData.user.id);
    } catch {
      return respond({ code: "CONNECTION_ACTION_DENIED", error: "You cannot perform this connection action." }, 403);
    }

    if (nextStatus === "accepted") {
      const [requesterProfile, recipientProfile, requesterMemberships, recipientMemberships, blockForward, blockReverse] = await Promise.all([
        admin.from("profiles").select("id, active, account_status").eq("id", current.requester_id).maybeSingle(),
        admin.from("profiles").select("id, active, account_status, connection_policy").eq("id", current.recipient_id).maybeSingle(),
        admin.from("company_memberships").select("user_id, company_id, status")
          .eq("user_id", current.requester_id).eq("status", "active"),
        admin.from("company_memberships").select("user_id, company_id, status")
          .eq("user_id", current.recipient_id).eq("status", "active"),
        admin.from("user_blocks").select("id").eq("blocker_id", current.requester_id).eq("blocked_id", current.recipient_id).maybeSingle(),
        admin.from("user_blocks").select("id").eq("blocker_id", current.recipient_id).eq("blocked_id", current.requester_id).maybeSingle(),
      ]);
      if (requesterProfile.error || recipientProfile.error ||
          requesterMemberships.error || recipientMemberships.error ||
          blockForward.error || blockReverse.error) {
        return respond({ error: "Unable to verify connection safety." }, 500);
      }
      if (requesterProfile.data?.active !== true ||
          requesterProfile.data?.account_status !== "active" ||
          recipientProfile.data?.active !== true ||
          recipientProfile.data?.account_status !== "active" ||
          blockForward.data || blockReverse.data) {
        return respond({ code: "CONNECTION_UNAVAILABLE", error: "This connection can no longer be accepted." }, 409);
      }
      const currentMemberships = [
        ...(Array.isArray(requesterMemberships.data) ? requesterMemberships.data : []),
        ...(Array.isArray(recipientMemberships.data) ? recipientMemberships.data : []),
      ].map(row => ({ userId: row.user_id, companyId: row.company_id, status: row.status }));
      const stillAllowed = canRequestConnection({
        requester: { userId: current.requester_id, status: requesterProfile.data.account_status },
        recipient: { userId: current.recipient_id, status: recipientProfile.data.account_status },
        recipientPolicy: recipientProfile.data.connection_policy,
        memberships: currentMemberships,
        blocks: [],
      });
      if (!stillAllowed) {
        return respond({ code: "CONNECTION_POLICY_CHANGED", error: "The recipient's connection settings no longer allow this request." }, 409);
      }
    }

    const { data: updated, error: updateError } = await admin.from("user_connections")
      .update({
        status: transitioned.status,
        updated_at: new Date().toISOString(),
        responded_at: nextStatus === "cancelled" ? null : new Date().toISOString(),
      })
      .eq("id", current.id)
      .eq("status", current.status)
      .select("id, requester_id, recipient_id, status, updated_at, responded_at")
      .maybeSingle();
    if (updateError) {
      console.error("connection-request transition failed");
      return respond({ error: "Unable to update connection." }, 500);
    }
    if (!updated) return respond({ code: "CONNECTION_CHANGED", error: "Connection changed. Reload and try again." }, 409);

    return respond({ success: true, connection: updated });
  } catch (error) {
    console.error("connection-request error", error);
    return respond({ error: "Unexpected server error." }, 500);
  }
});
