import { mountGlobalSocialRuntime } from "./global-social-runtime.mjs";
import { mountAcceptedConnectionConversation } from "./accepted-connection-conversation.mjs";

/**
 * Optional bridge for the legacy TEAMHUB shell.
 * It never mounts for logged-out users and remains disabled unless the
 * deployment explicitly opts in through window.TEAMHUB_GLOBAL_SOCIAL_ENABLED.
 * Server-side Edge Function checks remain authoritative.
 */
export function installLegacyGlobalSocialBridge({
  db = globalThis.db,
  documentRef = globalThis.document,
  windowRef = globalThis.window,
  enabled = windowRef?.TEAMHUB_GLOBAL_SOCIAL_ENABLED === true,
  messagingEnabled = windowRef?.TEAMHUB_CONNECTION_MESSAGING_ENABLED === true,
} = {}) {
  if (enabled !== true) return Object.freeze({ destroy() {} });
  if (!db?.auth?.getSession || !db?.auth?.onAuthStateChange ||
      !documentRef?.createElement || !documentRef?.body) {
    throw new TypeError("Authenticated TEAMHUB shell dependencies are required");
  }

  let runtime = null;
  let conversation = null;
  let destroyed = false;
  let authSubscription = null;
  let shell = null;

  const locale = () => {
    try {
      // Reuse the legacy app's account-aware locale resolver when available.
      const value = windowRef?.getAppLocale?.() ||
        windowRef?.localStorage?.getItem("el_lithy_locale_last") ||
        windowRef?.localStorage?.getItem("el_lithy_locale_guest") || "ar";
      return value === "en" ? "en" : "ar";
    } catch { return "ar"; }
  };
  const clearConversation = () => {
    conversation?.destroy();
    conversation = null;
  };
  const unmount = () => {
    clearConversation();
    runtime?.destroy();
    runtime = null;
    shell?.remove();
    shell = null;
  };
  const openProfile = userId => {
    windowRef?.dispatchEvent?.(new windowRef.CustomEvent("teamhub:open-global-profile", {
      detail: { userId },
    }));
  };
  const mount = () => {
    if (destroyed || runtime || !documentRef.body) return;
    shell = documentRef.createElement("details");
    shell.id = "teamhub-global-social";
    shell.className = "teamhub-global-social";
    const summary = documentRef.createElement("summary");
    summary.textContent = locale() === "en" ? "People & connections" : "الأشخاص والتواصل";
    const discoveryRoot = documentRef.createElement("div");
    discoveryRoot.id = "teamhub-global-discovery";
    const inboxRoot = documentRef.createElement("div");
    inboxRoot.id = "teamhub-global-inbox";
    const conversationRoot = documentRef.createElement("div");
    conversationRoot.id = "teamhub-global-conversation";
    conversationRoot.hidden = true;
    shell.append(summary, discoveryRoot, inboxRoot, conversationRoot);
    documentRef.body.append(shell);

    runtime = mountGlobalSocialRuntime({
      enabled: true,
      supabase: db,
      discoveryRoot,
      inboxRoot,
      documentRef,
      locale: locale(),
      onProfileOpen: openProfile,
      onOpenConversation: (connectionId) => {
        if (!messagingEnabled) {
          windowRef?.dispatchEvent?.(new windowRef.CustomEvent("teamhub:open-accepted-connection", {
            detail: { connectionId },
          }));
          return;
        }
        clearConversation();
        conversationRoot.hidden = false;
        conversation = mountAcceptedConnectionConversation({
          enabled: true,
          connectionStatus: "accepted",
          connectionId,
          supabase: db,
          root: conversationRoot,
          documentRef,
          locale: locale(),
        });
      },
    });
  };

  const handleSession = session => {
    if (session?.user?.id) mount();
    else unmount();
  };
  let active = true;
  db.auth.getSession().then(({ data, error }) => {
    if (!active || destroyed) return;
    if (error) unmount();
    else handleSession(data?.session);
  }).catch(() => { if (active) unmount(); });
  const result = db.auth.onAuthStateChange((_event, session) => handleSession(session));
  authSubscription = result?.data?.subscription || null;

  return Object.freeze({
    destroy() {
      if (destroyed) return;
      destroyed = true;
      active = false;
      authSubscription?.unsubscribe?.();
      unmount();
    },
  });
}
