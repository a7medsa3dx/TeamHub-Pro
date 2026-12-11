import {loadCompanyEmployeeNotes, loadCompanyEmployeeTasks} from "./company-employee-notebook-client.mjs";

const CONTEXT_EVENT = "teamhub:company-context-change";

/** Mount into a dedicated host in the verified employee dashboard. Destroy it when the host leaves. */
export function mountEmployeeCompanyNotebook({
  root, windowRef = globalThis.window, provider, supabase, employeeId,
  enabled = windowRef?.TEAMHUB_EMPLOYEE_COMPANY_NOTEBOOK_ENABLED === true,
} = {}) {
  if (enabled !== true || provider?.enabled !== true) return null;
  const doc = root?.ownerDocument;
  if (!doc?.createElement || !windowRef?.addEventListener) return null;

  let revision = 0;
  let destroyed = false;
  const add = (parent, tag, content) => {
    const node = doc.createElement(tag);
    if (content !== undefined) node.textContent = content;
    parent.append(node);
    return node;
  };

  function render() {
    if (destroyed) return;
    const ticket = ++revision;
    root.replaceChildren();
    const snapshot = provider.getSnapshot();
    const active = snapshot.company?.active;
    const gate = snapshot.gate;
    if (snapshot.authStatus !== "authenticated" || snapshot.userId !== employeeId ||
      gate?.allowed !== true || gate.decision !== "open_dashboard" || gate.role !== "member" ||
      !active || doc.body?.dataset?.preview === "1") return;

    const lang = (windowRef.getAppLocale?.() ?? doc.documentElement?.lang) === "en" ? "en" : "ar";
    const text = (ar, en) => lang === "en" ? en : ar;
    const dates = new Intl.DateTimeFormat(lang, {dateStyle:"medium", timeStyle:"short", timeZone:"Africa/Cairo"});
    const section = add(root, "section");
    section.style.overflowWrap = "anywhere";
    const heading = text("ملاحظاتي ومهامي", "My notes and tasks");
    section.setAttribute("aria-label", heading);
    add(section, "h2", heading);

    function current() {
      const latest = provider.getSnapshot();
      return !destroyed && ticket === revision && provider.enabled === true &&
        doc.body?.dataset?.preview !== "1" && latest.authStatus === "authenticated" &&
        latest.userId === employeeId && latest.company?.active === active &&
        latest.gate?.companyId === gate.companyId && latest.gate.role === "member" &&
        latest.gate.allowed === true && latest.gate.decision === "open_dashboard";
    }

    async function show({label, load, empty, error, task}) {
      const group = add(section, "section");
      group.setAttribute("aria-label", label);
      add(group, "h3", label);
      const status = add(group, "p", text("جارٍ التحميل…", "Loading…"));
      status.setAttribute("role", "status");
      try {
        const result = await load({supabase, provider, employeeId});
        if (!current() || !result?.isCurrent() || result.companyId !== gate.companyId) return;
        if (!result.rows.length) {
          status.textContent = empty;
          return;
        }
        const entries = doc.createElement("ul");
        for (const row of result.rows) {
          const item = add(entries, "li");
          if (row.title) add(item, "h4", row.title).setAttribute("dir", "auto");
          const body = add(item, "p", row.body);
          body.setAttribute("dir", "auto");
          body.style.whiteSpace = "pre-wrap";
          add(item, "small", row.visibility === "company"
            ? text("مرئية داخل الشركة فقط", "Visible within this company")
            : text("خاصة", "Private"));
          if (task) {
            add(item, "p", row.completed ? text("مكتملة", "Completed") : text("غير مكتملة", "Incomplete"));
            if (row.dueAt) {
              const due = add(item, "p", text("الموعد ", "Due "));
              add(due, "time", dates.format(new Date(row.dueAt))).dateTime = row.dueAt;
            }
          }
        }
        status.remove();
        group.append(entries);
      } catch {
        if (current()) status.textContent = error;
      }
    }

    void show({
      label:text("ملاحظاتي", "My notes"), load:loadCompanyEmployeeNotes,
      empty:text("مفيش ملاحظات في الشركة دي.", "No notes in this company."),
      error:text("تعذر تحميل ملاحظات الشركة دي.", "Could not load notes for this company."),
    });
    void show({
      label:text("مهامي", "My tasks"), load:loadCompanyEmployeeTasks, task:true,
      empty:text("مفيش مهام في الشركة دي.", "No tasks in this company."),
      error:text("تعذر تحميل مهام الشركة دي.", "Could not load tasks for this company."),
    });
  }

  windowRef.addEventListener(CONTEXT_EVENT, render);
  render();
  return Object.freeze({
    destroy() {
      if (destroyed) return;
      destroyed = true;
      ++revision;
      windowRef.removeEventListener(CONTEXT_EVENT, render);
      root.replaceChildren();
    },
  });
}
