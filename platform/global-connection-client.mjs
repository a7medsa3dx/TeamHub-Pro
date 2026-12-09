const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireUuid(value, label) {
  if (typeof value !== "string" || !UUID_RE.test(value)) {
    throw new TypeError("A valid " + label + " is required");
  }
  return value;
}

/** Authenticated browser adapter for atomic global connection mutations. */
export function createGlobalConnectionClient({ supabase } = {}) {
  if (!supabase?.functions || typeof supabase.functions.invoke !== "function") {
    throw new TypeError("A configured authenticated Supabase client is required");
  }

  async function mutate(action, values) {
    const { data, error } = await supabase.functions.invoke("connection-request", {
      body: { action, ...values },
    });
    if (error) throw new Error(typeof error.message === "string" ? error.message : "Connection request failed");
    if (!data || data.success !== true || !data.connection ||
        typeof data.connection.id !== "string" || !UUID_RE.test(data.connection.id) ||
        typeof data.connection.status !== "string") {
      throw new Error(data?.error || "Connection service returned an invalid response");
    }
    return Object.freeze({
      id: data.connection.id,
      requesterId: data.connection.requester_id,
      recipientId: data.connection.recipient_id,
      status: data.connection.status,
    });
  }

  return Object.freeze({
    async request(recipientId) {
      return mutate("request", { recipient_id: requireUuid(recipientId, "recipient ID") });
    },
    async accept(connectionId) {
      return mutate("accept", { connection_id: requireUuid(connectionId, "connection ID") });
    },
    async decline(connectionId) {
      return mutate("decline", { connection_id: requireUuid(connectionId, "connection ID") });
    },
    async cancel(connectionId) {
      return mutate("cancel", { connection_id: requireUuid(connectionId, "connection ID") });
    },
  });
}
