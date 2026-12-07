/**
 * Localized, presentation-only model for the company picker.
 *
 * The company list and active role are always supplied by the authenticated
 * company-context response. This module never reads browser storage and never
 * treats a selected company ID as authorization.
 */
const copy = {
  ar: {
    title: "اختار مساحة العمل",
    description: "حسابك مرتبط بأكتر من شركة. اختار الشركة اللي عايز تفتحها.",
    select: "اختيار الشركة",
    loading: "جارٍ التحقق من صلاحية الشركة...",
    retry: "إعادة المحاولة",
    error: "تعذر تحميل الشركات المتاحة. حاول مرة أخرى.",
    noCompanies: "لا توجد شركات متاحة لهذا الحساب.",
    membershipConflict: "فيه تعارض في عضويات حسابك داخل إحدى الشركات. تواصل مع مسؤول الشركة لمراجعة العضوية.",
    accountInactive: "تم إيقاف الوصول إلى حسابك. تواصل مع مسؤول النظام.",
    settingsNotReady: "الشركة لم تستكمل إعداد مساحة العمل بعد. تواصل مع مسؤول الشركة."
  },
  en: {
    title: "Choose a workspace",
    description: "Your account belongs to more than one company. Choose where to continue.",
    select: "Select company",
    loading: "Verifying company access...",
    retry: "Try again",
    error: "Could not load your available companies. Please try again.",
    noCompanies: "No companies are available for this account.",
    membershipConflict: "Your account has conflicting memberships. Ask a company administrator to review them.",
    accountInactive: "Access to your account is suspended. Contact the platform administrator.",
    settingsNotReady: "This company workspace is not fully configured yet. Contact a company administrator."
  }
};

const freeze = value => Object.freeze(value);

export function buildCompanySelectionViewModel(snapshot, locale = "ar") {
  const language = locale === "en" ? "en" : "ar";
  const text = copy[language];
  const company = snapshot?.company || snapshot || {};
  const status = company.status || "idle";
  const companies = Array.isArray(company.companies) ? company.companies : [];
  const validCompanies = companies.filter(item =>
    item && typeof item.id === "string" && item.id.trim() &&
    typeof item.name === "string" && item.name.trim()
  );

  if (status === "ready") {
    return freeze({ status, visible: false, language, companies: freeze([]), text });
  }
  if (status === "selection_required") {
    return freeze({
      status,
      visible: true,
      language,
      companies: freeze(validCompanies.map(item => freeze({
        id: item.id,
        name: item.name,
        role: typeof item.role === "string" ? item.role : ""
      }))),
      text
    });
  }
  if (status === "loading") {
    return freeze({ status, visible: true, language, companies: freeze([]), text });
  }
  if (status === "error") {
    return freeze({
      status,
      visible: true,
      language,
      companies: freeze([]),
      text: freeze({
        ...text,
        message: company.reason === "company_membership_conflict" ? text.membershipConflict
          : company.reason === "account_inactive" ? text.accountInactive
          : company.reason === "company_settings_not_ready" ? text.settingsNotReady
          : text.error,
        action: company.reason === "account_inactive" ? null : text.retry
      })
    });
  }
  if (status === "unauthenticated" || status === "idle" || status === "stopped") {
    return freeze({ status, visible: false, language, companies: freeze([]), text });
  }
  return freeze({
    status: "unavailable",
    visible: true,
    language,
    companies: freeze([]),
    text: freeze({ ...text, message: text.noCompanies })
  });
}
