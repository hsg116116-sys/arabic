// ============================================================================
// سياسة بريد التسجيل.
// لا يوجد تأكيد بالبريد: التسجيل يفتح الحساب مباشرة بكلمة المرور.
// المتبقي هنا هو القيد الوحيد — أي مزوّد بريد يُسمح بإنشاء حساب طالب عبره.
// السيرفر هو المرجع في هذا القيد، والواجهة تعرضه للطالب مبكراً فقط.
// ============================================================================

/** مزوّدو البريد المسموحون للتسجيل: Gmail و Hotmail و Outlook فقط. */
export const ALLOWED_EMAIL_DOMAINS = [
  "gmail.com",
  "googlemail.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "msn.com",
] as const;

export const ALLOWED_PROVIDERS_LABEL = "Gmail أو Hotmail أو Outlook";

const EMAIL_SHAPE = /^[^\s@]{1,64}@[^\s@.]+(\.[^\s@.]+)+$/;

export function normalizeEmail(raw: unknown): string {
  return String(raw ?? "").trim().toLowerCase();
}

export function emailDomain(email: string): string {
  const at = email.lastIndexOf("@");
  return at === -1 ? "" : email.slice(at + 1);
}

/** نطاق مسموح؟ Gmail و Hotmail و Outlook بكل نطاقاتها الإقليمية. */
function isAllowedDomain(domain: string): boolean {
  if (ALLOWED_EMAIL_DOMAINS.includes(domain as (typeof ALLOWED_EMAIL_DOMAINS)[number])) return true;
  // نطاقات إقليمية: hotmail.co.uk، outlook.ae، live.fr ... كلها عائلة المزوّد نفسه
  return ["hotmail.", "outlook.", "live.", "msn."].some((prefix) => domain.startsWith(prefix));
}

/** كلمات محجوزة لا يُسمح باستخدامها في البريد أو اسم الطالب لحماية الهوية ومنع انتحال صفة الإدارة. */
const RESERVED_EN_WORDS = [
  "admin",
  "administrator",
  "sysadmin",
  "superadmin",
  "root",
  "owner",
  "moderator",
  "staff",
  "support",
  "supervisor",
  "director",
  "manager",
  "principal",
  "ardallughah",
];

const RESERVED_AR_WORDS = [
  "ادمن",
  "الادمن",
  "اداره",
  "الاداره",
  "مدير",
  "المدير",
  "مشرف",
  "المشرف",
  "معلم",
  "المعلم",
  "استاذ",
  "الاستاذ",
  "مالك",
  "رئيس",
];

function normAr(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u0622\u0623\u0625]/g, "\u0627")
    .replace(/\u0629/g, "\u0647")
    .replace(/[\u064B-\u065F\u0670]/g, "");
}

export function isReservedEmailLocal(email: string): boolean {
  const local = email.split("@")[0] ?? "";
  const compact = local.replace(/[^a-z0-9\u0621-\u064A]/gi, "").toLowerCase();
  const lettersOnly = compact.replace(/[0-9]/g, "");
  return RESERVED_EN_WORDS.some(
    (w) => compact.includes(w) || lettersOnly.includes(w),
  );
}

export function checkFullNameAllowed(raw: unknown):
  | { ok: true; fullName: string }
  | { ok: false; error: string } {
  const fullName = String(raw ?? "").trim().replace(/\s+/g, " ");
  if (fullName.length < 3) {
    return { ok: false, error: "اكتب اسمك الكامل (3 أحرف على الأقل)." };
  }
  if (fullName.length > 60) {
    return { ok: false, error: "الاسم طويل جداً." };
  }
  const normalized = normAr(fullName);
  const tokens = normalized.split(/[\s._\-]+/).filter(Boolean);
  const compactEn = normalized.replace(/[^a-z]/g, "");
  const hitEn = RESERVED_EN_WORDS.some(
    (w) => tokens.includes(w) || compactEn === w || compactEn.startsWith(w),
  );
  const hitAr = RESERVED_AR_WORDS.some((w) => tokens.includes(w));
  if (hitEn || hitAr) {
    return {
      ok: false,
      error: "لا يُسمح باستخدام ألقاب الإدارة أو المعلم في اسم الطالب. اكتب اسمك الشخصي الحقيقي.",
    };
  }
  return { ok: true, fullName };
}

export function checkEmailAllowed(raw: unknown):
  | { ok: true; email: string }
  | { ok: false; error: string } {
  const email = normalizeEmail(raw);
  if (!email) return { ok: false, error: "اكتب بريدك الإلكتروني أولاً." };
  if (!EMAIL_SHAPE.test(email)) {
    return { ok: false, error: "صيغة البريد غير صحيحة. مثال صحيح: name@gmail.com" };
  }
  if (isReservedEmailLocal(email)) {
    return {
      ok: false,
      error: "هذا البريد محجوز لإدارة المنصة ولا يُسمح بالتسجيل به. استخدم بريدك الشخصي.",
    };
  }
  if (!isAllowedDomain(emailDomain(email))) {
    return {
      ok: false,
      error: `هذا النطاق غير مسموح بالتسجيل. استخدم بريد ${ALLOWED_PROVIDERS_LABEL} فقط.`,
    };
  }
  return { ok: true, email };
}
