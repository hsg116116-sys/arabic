import { Router, type IRouter } from "express";
import {
  LoginAccountBody,
  LoginAccountResponse,
  LogoutAccountResponse,
  RegisterAccountBody,
  RegisterAccountResponse,
  RequestPasswordResetBody,
  RequestPasswordResetResponse,
} from "@workspace/api-zod";
import { logger } from "../lib/logger";
import { getSupabaseUser, supabaseQuery } from "../lib/supabase";
import {
  createAuthUser,
  findAuthUserByEmail,
  updateAuthUser,
} from "../lib/supabase-auth";
import { checkEmailAllowed, checkFullNameAllowed } from "../lib/email-policy";
import { getAdminEmails, getOwnerEmail } from "./platform";
import {
  enrollUserInVisibleFoundation,
  normalizeFoundationIntake,
  saveFoundationIntake,
} from "./foundation";

function isFoundationTrack(branch?: unknown, grade?: unknown): boolean {
  return String(branch || "").includes("تأسيس") || String(grade || "").trim() === "التأسيس";
}

const router: IRouter = Router();

/** محدّد معدل بسيط لحماية مسارات الدخول والتسجيل واستعادة كلمة المرور */
const authAttempts = new Map<string, { count: number; resetAt: number }>();
function rateLimitAuth(req: any, res: any, next: () => void) {
  const ip = String(req.ip || req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  const key = `${req.path}:${ip}`;
  const now = Date.now();
  const entry = authAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    authAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    next();
    return;
  }
  if (entry.count >= 25) {
    res.status(429).json({ error: "محاولات كثيرة متتالية؛ انتظر قليلاً ثم أعد المحاولة." });
    return;
  }
  entry.count += 1;
  next();
}
const authUnavailableMessage = "خدمة المصادقة غير متاحة مؤقتًا. حاول مرة أخرى بعد قليل.";

const SUPABASE_URL = process.env.SUPABASE_URL || "https://zjxotgcsbsfwrfqtximw.supabase.co";
const SUPABASE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.SUPABASE_SECRET_KEY ||
  "sb_publishable_kPG7zfG0FFZpRTkNnHhO1Q_oXoOq8fg";

async function supabaseRequest(
  path: string,
  body?: Record<string, unknown>,
): Promise<{ response: Response; data: Record<string, unknown> }> {
  let response: Response;
  try {
    const targetUrl = `${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/${path}`;
    response = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    logger.error({ err }, "Supabase request failed");
    response = new Response(
      JSON.stringify({ message: authUnavailableMessage }),
      {
        status: 503,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  const data = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  return { response, data };
}

function authUser(data: Record<string, unknown>) {
  const user = (data.user ?? {}) as Record<string, unknown>;
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  return {
    id: String(user.id ?? ""),
    email: String(user.email ?? ""),
    fullName: String(metadata.full_name ?? metadata.name ?? ""),
    avatarUrl: String(metadata.avatar_url ?? metadata.picture ?? ""),
  };
}

/** مزامنة صورة Google إلى بروفايل الطالب (مرة واحدة عند الدخول) */
async function syncGoogleAvatar(userId: string, metadata: Record<string, unknown>): Promise<string> {
  const pic = String(metadata.avatar_url ?? metadata.picture ?? "");
  if (!userId || !pic) return pic;
  try {
    const { data } = await supabaseQuery<any[]>(`profiles?id=eq.${userId}&select=avatar_url&limit=1`);
    if (!data?.[0]?.avatar_url) {
      await supabaseQuery(`profiles?id=eq.${userId}`, {
        method: "PATCH",
        body: { avatar_url: pic },
      });
    }
  } catch (err) {
    logger.warn({ err }, "Failed to sync Google avatar");
  }
  return pic;
}

// ============================================================================
// Google OAuth (PKCE) - التدفق الآمن لتسجيل الدخول عبر حساب Google
// ============================================================================

/**
 * عناوين العودة المسموح بها فعلياً في قائمة Supabase Redirect URLs:
 *  - https://arabicc.vercel.app/**  (أي مسار)
 *  - https://www.dalilek.online     (الجذر فقط، بلا مسار)
 * أي redirect_to آخر يُهمله Supabase ويعيد التوكنات إلى Site URL (الجذر)
 * فتضيع ولا تُفتح الجلسة. لذلك نختار دائماً عنواناً مسموحاً، والواجهة
 * تلتقط التوكنات من الجذر إن وصلت هناك وتحوّلها إلى /auth/callback.
 */
const SITE_ORIGIN = "https://arabicc.vercel.app";
const CALLBACK_ORIGIN = "https://www.dalilek.online";

function callbackUrlFromRequest(req: { headers: Record<string, unknown> }): string {
  const headers = req.headers as Record<string, string | undefined>;
  // الأولوية لأصل الواجهة الأمامية (Origin/Referer) لأن وسيط Vite يغيّر Host
  let origin: string | null = null;
  if (headers.origin) {
    origin = String(headers.origin).trim().replace(/\/+$/, "");
  } else if (headers.referer) {
    try {
      origin = new URL(String(headers.referer)).origin;
    } catch {
      origin = null;
    }
  } else if (headers["x-forwarded-host"] || headers.host) {
    const rawHost = String(headers["x-forwarded-host"] || headers.host).split(",")[0].trim();
    const rawProto = String(headers["x-forwarded-proto"] || (process.env.NODE_ENV === "production" ? "https" : "http"))
      .split(",")[0]
      .trim();
    if (rawHost) origin = `${rawProto}://${rawHost}`;
  }
  if (origin === CALLBACK_ORIGIN || origin === "https://dalilek.online") {
    // الجذر فقط مسموح في النطاق المخصص؛ الواجهة تكمّل إلى /auth/callback
    return CALLBACK_ORIGIN;
  }
  if (origin === SITE_ORIGIN) {
    return `${SITE_ORIGIN}/auth/callback`;
  }
  if (process.env.NODE_ENV !== "production" && origin) {
    return `${origin}/auth/callback`;
  }
  return `${SITE_ORIGIN}/auth/callback`;
}

/** ترجمة أخطاء OAuth/الشبكة القادمة من Supabase أو Google إلى رسائل عربية واضحة */
function friendlyOAuthError(raw: unknown): string {
  const msg = String(raw ?? "").trim();
  if (!msg || /load failed|failed to fetch|network|typeerror|timed? ?out|abort/i.test(msg)) {
    return "تعذر الاتصال بخدمة الدخول. تحقق من الإنترنت وحاول مرة أخرى.";
  }
  if (/code verifier|auth code|flow state|pkce|invalid request/i.test(msg)) {
    return "انتهت صلاحية الدخول عبر Google. اضغط زر Google مرة أخرى.";
  }
  if (/access_denied|cancel|denied|rejected/i.test(msg)) {
    return "ألغيت تسجيل الدخول عبر Google. يمكنك المتابعة بالبريد وكلمة المرور.";
  }
  if (/exchange external code|oauth|provider|unable to|error getting user/i.test(msg)) {
    return "تعذر إتمام الدخول عبر Google. حاول مرة أخرى.";
  }
  if (/[\u0600-\u06FF]/.test(msg)) return msg;
  return "تعذر إتمام الدخول عبر Google. حاول مرة أخرى.";
}

/** هل ملف المستخدم ناقص ويحتاج إكمال الحساب؟ (الاسم، الجنس، الصف، المدرسة) */
function profileNeedsSetup(profile: any): boolean {
  if (!profile) return true;
  return !profile.full_name || !profile.gender || !profile.grade || !profile.school;
}

async function fetchProfileById(userId: string): Promise<any | null> {
  const { data } = await supabaseQuery<any[]>(
    `profiles?select=*&id=eq.${userId}&limit=1`,
  );
  return data?.[0] || null;
}

const SESSION_COOKIE_OPTIONS = {
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

/** محو كل كوكيز الجلسة — نفس خصائص الإنشاء حتى يُحذف الكوكي من كل المتصفحات */
function clearSessionCookies(
  res: Parameters<Parameters<IRouter["post"]>[1]>[1],
) {
  for (const name of ["supabase_access_token", "supabase_refresh_token", "supabase_pkce_verifier"]) {
    res.clearCookie(name, { ...SESSION_COOKIE_OPTIONS, httpOnly: true });
    res.clearCookie(name, { path: "/" });
  }
}

function setSessionCookies(
  res: Parameters<Parameters<IRouter["post"]>[1]>[1],
  data: Record<string, unknown>,
) {
  const accessToken = data.access_token;
  const refreshToken = data.refresh_token;
  if (typeof accessToken === "string") {
    res.cookie("supabase_access_token", accessToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 1000,
    });
  }
  if (typeof refreshToken === "string") {
    res.cookie("supabase_refresh_token", refreshToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
  }
}

/** تجديد الجلسة صامتاً عبر refresh_token (تدوير تلقائي من Supabase).
 *  يُبقي المستخدم مسجلاً حتى 30 يوماً دون إعادة تسجيل الدخول. */
async function trySilentRefresh(
  req: { cookies?: Record<string, unknown> },
  res: Parameters<Parameters<IRouter["post"]>[1]>[1],
): Promise<string | null> {
  try {
    const refreshToken = req.cookies?.supabase_refresh_token;
    if (typeof refreshToken !== "string" || !refreshToken) return null;
    const { response, data } = await supabaseRequest("token?grant_type=refresh_token", {
      refresh_token: refreshToken,
    });
    if (!response.ok || typeof data.access_token !== "string") return null;
    setSessionCookies(res, data);
    return data.access_token;
  } catch (err) {
    logger.warn({ err }, "Silent session refresh failed");
    return null;
  }
}

// ============================================================================
// إنشاء الحساب — تسجيل مباشر بلا تأكيد بالبريد.
// القاعدة: /auth/register ينشئ الحساب ويفتح الجلسة في الطلب نفسه، فلا صفحة
// كود ولا انتظار. إن كان مشروع Supabase يطلب تأكيداً إضافياً نؤكّده من
// لوحة الإدارة فوراً ثم نفتح الجلسة، فيبقى الطالب داخلاً بلا خطوة زائدة.
// ============================================================================

/** هل البريد مقيَّد بحساب طالب سابق؟ (يمنع أكثر من حساب على نفس الإيميل) */
async function emailAlreadyRegistered(email: string): Promise<boolean> {
  try {
    const { data } = await supabaseQuery<any[]>(
      `profiles?select=id&email=eq.${encodeURIComponent(email)}&limit=1`,
    );
    return Array.isArray(data) && data.length > 0;
  } catch {
    // تعذّر الفحص لا يعني منع — التسجيل نفسه يبقى الحَكَم في النهاية
    return false;
  }
}

/** جلب ملف الطالب الموجود بنفس البريد (قد يكون أضافه المعلم يدوياً) */
async function findProfileByEmail(email: string): Promise<{ id: string; email?: string; role?: string } | null> {
  try {
    const clean = String(email || "").trim().toLowerCase();
    if (!clean) return null;
    const { data } = await supabaseQuery<any[]>(
      `profiles?select=id,email,role&email=eq.${encodeURIComponent(clean)}&limit=1`,
    );
    if (data?.[0]) return data[0];
    const escaped = clean.replace(/[\\%_]/g, (m) => `\\${m}`);
    const ci = await supabaseQuery<any[]>(
      `profiles?select=id,email,role&email=ilike.${encodeURIComponent(escaped)}&limit=1`,
    );
    return ci.data?.[0] || null;
  } catch {
    return null;
  }
}

/* ملاحظة: لا دخول تلقائي للتأسيس عند التسجيل — عمداً.
 *  القاعدة التي طلبها الأستاذ: «لا أحد يرى القسم أصلاً حتى أضع له مستوى».
 *  فالطالب الجديد يرى رسالة «لم يُفتح لك التأسيس بعد» حتى يضيفه الأستاذ
 *  يدوياً من نافذة «من يرى التأسيس؟» (أو زر «فتح للكل»).
 *  الدخول الجماعي عند الحاجة: pnpm run seed:foundation
 */

/* ============================================================================
   بريد الإدارة — مصدر واحد للدخول بالمعلم.
   بريد واحد معتمد (platform_settings.admin_email أو ADMIN_EMAIL في البيئة).
   أي جلسة — بكلمة المرور أو عبر Google — بهذا البريد تُرقّى إلى معلم في
   الحال: يُنشأ له ملف إن لم يكن، أو يُرقّى دوره من طالب إلى admin.
   فالحساب لا يعلق على طريقة دخول واحدة: إن نسي كلمة مرّره من Google نفسُه.
   ============================================================================ */

/** هل هذا البريد بريد الإدارة المعتمد؟ */
async function isAdminEmail(email: string): Promise<boolean> {
  const target = String(email || "").trim().toLowerCase();
  if (!target) return false;
  const adminList = await getAdminEmails().catch(() => [] as string[]);
  return adminList.includes(target);
}

/** يرقّي الحساب إلى معلم (admin) إن كان بريده معتمداً — ويعيد نجاح الترقية */
async function promoteToAdmin(userId: string, email: string, metadata?: Record<string, unknown>): Promise<boolean> {
  if (!userId || !(await isAdminEmail(email))) return false;
  try {
    const profile = await fetchProfileById(userId);
    if (profile?.role === "admin") return true;
    const payload = {
      role: "admin",
      status: "نشط",
      updated_at: new Date().toISOString(),
    };
    if (profile) {
      await supabaseQuery(`profiles?id=eq.${encodeURIComponent(userId)}`, { method: "PATCH", body: payload });
    } else {
      await supabaseQuery("profiles", {
        method: "POST",
        body: [{
          id: userId,
          email: String(email).trim().toLowerCase(),
          full_name: String(metadata?.full_name ?? metadata?.name ?? "المعلم"),
          role: "admin",
          grade: "الصف العاشر",
          school: "",
          status: "نشط",
        }],
        headers: { Prefer: "resolution=merge-duplicates" },
      });
    }
    return true;
  } catch (err) {
    logger.warn({ err, userId }, "Could not promote the account to admin");
    return false;
  }
}

/** يؤكّد البريد من لوحة إدارة Supabase ثم يعيد جلسة — حين يطلب Supabase تأكيداً إضافياً. */
async function confirmEmailAndOpenSession(
  email: string,
  password: string,
  userId: string,
): Promise<Record<string, unknown> | null> {
  const secretKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_KEY;
  if (!secretKey) return null;
  try {
    await fetch(`${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/admin/users/${userId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        apikey: secretKey,
        Authorization: `Bearer ${secretKey}`,
      },
      body: JSON.stringify({ email_confirm: true }),
    });
    const { response, data } = await supabaseRequest("token?grant_type=password", { email, password });
    return response.ok && typeof data.access_token === "string" ? data : null;
  } catch (err) {
    logger.warn({ err }, "Could not open a session right after email verification");
    return null;
  }
}

router.post("/auth/register", rateLimitAuth, async (req, res): Promise<void> => {
  const parsed = RegisterAccountBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  // ── القيد الأمني: منع أسماء الإدارة أو البريد المحجوز + نطاق بريد مسموح ──
  const nameCheck = checkFullNameAllowed(parsed.data.fullName);
  if (!nameCheck.ok) {
    res.status(400).json({ error: nameCheck.error });
    return;
  }

  const emailCheck = checkEmailAllowed(parsed.data.email);
  if (!emailCheck.ok) {
    res.status(400).json({ error: emailCheck.error });
    return;
  }

  // بريد الإدارة محجوز — لا يُنشأ به حساب طالب
  try {
    const adminList = await getAdminEmails().catch(() => [] as string[]);
    if (adminList.includes(emailCheck.email)) {
      res.status(400).json({ error: "هذا البريد محجوز لحساب الإدارة — سجل الدخول به عبر Google." });
      return;
    }
  } catch { /* تجاهل */ }

  const { fullName } = parsed.data;
  // نستعمل البريد المُطبَّع نفسه في الحساب والملف حتى لا يختلفا
  const email = emailCheck.email;

  // إيميل واحد = حساب واحد. لكن إن كان الملف أضافه المعلم مسبقاً بلا حساب دخول
  // (أو حساب بانتظار التفعيل) نكمّل التفعيل ونربط بنفس المعرّف بدل رفض التسجيل.
  const existingProfile = await findProfileByEmail(email);
  if (existingProfile) {
    if (existingProfile.role === "admin" || existingProfile.role === "observer") {
      res.status(409).json({
        error: "هذا البريد مسجّل عندنا مسبقاً — لا يمكن إنشاء حساب ثانٍ لنفس الإيميل.",
        hasAccount: true,
      });
      return;
    }
    const existingAuth = await findAuthUserByEmail(email);
    const isFoundation = isFoundationTrack(parsed.data.branch, parsed.data.grade);
    const foundationIntake = isFoundation && parsed.data.foundationIntake
      ? normalizeFoundationIntake(parsed.data.foundationIntake)
      : null;
    const fndSchool = [foundationIntake?.country, foundationIntake?.city].filter(Boolean).join(" - ");
    const resolvedPhone = parsed.data.phone || foundationIntake?.phone || "";
    const resolvedSchool = isFoundation ? (parsed.data.school || fndSchool || "مسار التأسيس") : (parsed.data.school || "مدرسة وايلد");
    const linkPayload = {
      full_name: fullName,
      role: "student",
      student_number: parsed.data.studentNumber || "",
      school: resolvedSchool,
      branch: isFoundation ? "التأسيس" : (parsed.data.branch || "المسار الأكاديمي"),
      grade: isFoundation ? (parsed.data.grade || "التأسيس") : (parsed.data.grade || "الصف العاشر"),
      section: parsed.data.section || (isFoundation && foundationIntake?.arabicSelfLevel ? foundationIntake.arabicSelfLevel : "أ"),
      gender: parsed.data.gender || "طالب",
      phone: resolvedPhone,
      status: isFoundation && foundationIntake && foundationIntake.status !== "approved" ? "قيد المراجعة" : "نشط",
    };
    let linkedAuthId = existingProfile.id;
    if (existingAuth) {
      const meta = (existingAuth.user_metadata ?? {}) as Record<string, unknown>;
      if (!meta.pending_activation) {
        res.status(409).json({
          error: "هذا البريد مسجّل عندنا مسبقاً — لا يمكن إنشاء حساب ثانٍ لنفس الإيميل.",
          hasAccount: true,
        });
        return;
      }
      linkedAuthId = existingAuth.id;
      const upd = await updateAuthUser(existingAuth.id, {
        password: parsed.data.password,
        email_confirm: true,
        user_metadata: {
          ...meta,
          full_name: fullName,
          pending_activation: false,
          ...(foundationIntake ? { foundation_intake: foundationIntake } : {}),
        },
      });
      if (!upd.ok) {
        res.status(400).json({ error: "تعذر تفعيل الحساب. حاول مرة أخرى." });
        return;
      }
    } else {
      const created = await createAuthUser({
        id: existingProfile.id,
        email,
        password: parsed.data.password,
        metadata: {
          full_name: fullName,
          ...(foundationIntake ? { foundation_intake: foundationIntake } : {}),
        },
      });
      if (!created.ok) {
        const already = /already|exists|registered/i.test(created.error);
        res.status(already ? 409 : 400).json({
          error: already
            ? "هذا البريد مسجّل عندنا مسبقاً — لا يمكن إنشاء حساب ثانٍ لنفس الإيميل."
            : "تعذر إنشاء الحساب. حاول مرة أخرى.",
          ...(already ? { hasAccount: true } : {}),
        });
        return;
      }
    }
    // تحديث الملف الموجود ببيانات التسجيل (نفس المعرّف)
    const { error: linkError } = await supabaseQuery(
      `profiles?id=eq.${encodeURIComponent(existingProfile.id)}`,
      { method: "PATCH", body: linkPayload },
    );
    if (linkError) {
      logger.error({ linkError }, "Failed to update existing profile after signup");
    }
    if (isFoundation) {
      const shouldAutoEnroll = !foundationIntake || foundationIntake.status === "approved";
      await Promise.all([
        ...(shouldAutoEnroll ? [enrollUserInVisibleFoundation(existingProfile.id)] : []),
        ...(foundationIntake ? [saveFoundationIntake(existingProfile.id, foundationIntake)] : []),
      ]);
    }
    const { response: tokRes, data: tokData } = await supabaseRequest(
      "token?grant_type=password",
      { email, password: parsed.data.password },
    );
    let session: Record<string, unknown> = tokRes.ok ? tokData : {};
    if (!session.access_token) {
      const forced = await confirmEmailAndOpenSession(email, parsed.data.password, linkedAuthId);
      if (forced) session = forced;
    }
    setSessionCookies(res, session);
    res.json(
      RegisterAccountResponse.parse({
        message: "تم إنشاء حسابك بنجاح.",
        user: authUser(session),
      }),
    );
    return;
  }
  if (await emailAlreadyRegistered(email)) {
    res.status(409).json({
      error: "هذا البريد مسجّل عندنا مسبقاً — لا يمكن إنشاء حساب ثانٍ لنفس الإيميل.",
      hasAccount: true,
    });
    return;
  }

  const isFoundationSignup = isFoundationTrack(parsed.data.branch, parsed.data.grade);
  const foundationIntakeNew = isFoundationSignup && parsed.data.foundationIntake
    ? normalizeFoundationIntake(parsed.data.foundationIntake)
    : null;
  const fndSchoolNew = [foundationIntakeNew?.country, foundationIntakeNew?.city].filter(Boolean).join(" - ");
  const resolvedPhoneNew = parsed.data.phone || foundationIntakeNew?.phone || "";
  const resolvedSchoolNew = isFoundationSignup
    ? (parsed.data.school || fndSchoolNew || "مسار التأسيس")
    : (parsed.data.school || "مدرسة وايلد");
  const resolvedSectionNew = parsed.data.section || (isFoundationSignup && foundationIntakeNew?.arabicSelfLevel ? foundationIntakeNew.arabicSelfLevel : "أ");

  const { response, data } = await supabaseRequest("signup", {
    email,
    password: parsed.data.password,
    data: {
      full_name: fullName,
      student_number: parsed.data.studentNumber,
      school: resolvedSchoolNew,
      branch: isFoundationSignup ? "التأسيس" : parsed.data.branch,
      grade: isFoundationSignup ? (parsed.data.grade || "التأسيس") : parsed.data.grade,
      section: resolvedSectionNew,
      gender: parsed.data.gender,
      phone: resolvedPhoneNew,
      ...(foundationIntakeNew ? { foundation_intake: foundationIntakeNew } : {}),
    },
  });

  if (!response.ok) {
    const supabaseMessage = String(data.msg ?? data.error_description ?? data.message ?? "تعذر إنشاء الحساب");
    // إيميل واحد = حساب واحد: Supabase يرفض التكرار، ونترجمها للطالب
    const alreadyThere = /already|registered|exists/i.test(supabaseMessage);
    res.status(alreadyThere ? 409 : response.status === 422 ? 400 : response.status).json({
      error: alreadyThere
        ? "هذا البريد مسجّل عندنا مسبقاً — لا يمكن إنشاء حساب ثانٍ لنفس الإيميل."
        : supabaseMessage,
      ...(alreadyThere ? { hasAccount: true } : {}),
    });
    return;
  }

  // إنشاء صف في جدول profiles للمستخدم الجديد
  // (محفز handle_new_user سيقوم بذلك تلقائياً عند تطبيق ملف SQL، لكن هذا ضمان إضافي)
  const newUserId = typeof data.user === "object" && data.user !== null
    ? String((data.user as Record<string, unknown>).id ?? "")
    : "";
  const isFoundationNew = isFoundationSignup;
  const profilePayload = {
    id: newUserId,
    email,
    full_name: fullName,
    role: "student",
    student_number: parsed.data.studentNumber || "",
    school: resolvedSchoolNew,
    branch: isFoundationNew ? "التأسيس" : (parsed.data.branch || "المسار الأكاديمي"),
    grade: isFoundationNew ? (parsed.data.grade || "التأسيس") : (parsed.data.grade || "الصف العاشر"),
    section: resolvedSectionNew,
    gender: parsed.data.gender || "طالب",
    phone: resolvedPhoneNew,
    status: isFoundationNew && foundationIntakeNew && foundationIntakeNew.status !== "approved" ? "قيد المراجعة" : "نشط",
  };
  if (newUserId) {
    try {
      await supabaseQuery("profiles", {
        method: "POST",
        body: [profilePayload],
        headers: { Prefer: "resolution=merge-duplicates" },
      });
    } catch (err) {
      logger.error({ err }, "Failed to create profile after signup");
    }
    if (isFoundationNew) {
      const shouldAutoEnroll = !foundationIntakeNew || foundationIntakeNew.status === "approved";
      await Promise.all([
        ...(shouldAutoEnroll ? [enrollUserInVisibleFoundation(newUserId)] : []),
        ...(foundationIntakeNew ? [saveFoundationIntake(newUserId, foundationIntakeNew)] : []),
      ]);
    }
  }

  // إن كان مشروع Supabase يشترط تأكيد البريد فلا جلسة من signup — نؤكّده من
  // لوحة الإدارة ثم نفتح الجلسة فوراً، فيبقى الطالب داخلاً بلا خطوة زائدة.
  let session = data;
  if (!session.access_token && newUserId) {
    const forced = await confirmEmailAndOpenSession(email, parsed.data.password, newUserId);
    if (forced) session = forced;
  }

  setSessionCookies(res, session);
  res.json(
    RegisterAccountResponse.parse({
      message: session.access_token
        ? "تم إنشاء حسابك بنجاح."
        : "تم إنشاء الحساب. سجّل دخولك بكلمة المرور.",
      user: authUser(session),
    }),
  );
});

router.post("/auth/login", rateLimitAuth, async (req, res): Promise<void> => {
  const parsed = LoginAccountBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { response, data } = await supabaseRequest(
    "token?grant_type=password",
    parsed.data,
  );
  if (!response.ok) {
    const rawErr = String(data.error_description ?? data.msg ?? data.message ?? "").toLowerCase();
    let message =
      /invalid login credentials|invalid credentials|invalid_grant/.test(rawErr)
        ? "البريد الإلكتروني أو كلمة المرور غير صحيحة."
        : /email not confirmed/.test(rawErr)
          ? "لم يتم تأكيد البريد الإلكتروني بعد."
          : /rate limit|too many/.test(rawErr)
            ? "محاولات كثيرة. انتظر قليلاً ثم حاول مرة أخرى."
            : "تعذر تسجيل الدخول. راجع البيانات وحاول مرة أخرى.";
    if (/invalid login credentials|invalid credentials|invalid_grant/.test(rawErr)) {
      try {
        const existingAuth = await findAuthUserByEmail(String(parsed.data.email || "").trim().toLowerCase());
        if (existingAuth) {
          const meta = (existingAuth.user_metadata ?? {}) as Record<string, unknown>;
          const providers = (existingAuth.app_metadata?.providers ?? []) as string[];
          if (meta.pending_activation) {
            message = "حسابك لم يُفعَّل بعد — اضغط «إنشاء حساب» وسجّل بنفس البريد لتعيين كلمة السر.";
          } else if (providers.length && !providers.includes("email")) {
            message = "هذا الحساب أُنشئ عبر Google — اضغط زر «تسجيل الدخول بجوجل». وإن وضع لك المعلم كلمة سر فاكتبها بدقة.";
          }
        }
      } catch { /* تجاهل */ }
    }
    res.status(response.status === 400 ? 401 : response.status).json({ error: message });
    return;
  }

  setSessionCookies(res, data);

  // بريد الإدارة يدخل معلماً بأي طريقة دخول — هنا بكلمة المرور.
  // فالنقل بين كلمة المرور وGoogle لا يسقط الأدمن أبداً.
  const user = (data.user ?? {}) as Record<string, unknown>;
  const userId = String(user.id ?? "");
  const userEmail = String(user.email ?? "").trim().toLowerCase();
  const isAdmin = userId
    ? await promoteToAdmin(userId, userEmail, (user.user_metadata ?? {}) as Record<string, unknown>)
    : false;

  res.json(
    LoginAccountResponse.parse({
      message: isAdmin ? "أهلاً بك في بوابة المعلم." : "تم تسجيل الدخول بنجاح.",
      user: authUser(data),
    }),
  );
});

router.post("/auth/forgot-password", rateLimitAuth, async (req, res): Promise<void> => {
  const parsed = RequestPasswordResetBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { response, data } = await supabaseRequest("recover", {
    email: parsed.data.email,
  });
  if (!response.ok) {
    res.status(response.status).json({
      error: String(data.msg ?? data.error_description ?? data.message ?? "تعذر إرسال رسالة الاستعادة"),
    });
    return;
  }

  res.json(
    RequestPasswordResetResponse.parse({
      message: "إذا كان البريد مسجلاً، ستصلك رسالة لاستعادة كلمة المرور.",
    }),
  );
});

router.get("/auth/google", (req, res) => {
  try {
    const callbackUrl = callbackUrlFromRequest(req);

    // بلا PKCE: الجوال (ومتصفحات التطبيقات) تُفقد الكوكي فيصل الكود بلا
    // مُتحقِّق فيظهر «invalid request: both auth code and code verifier should
    // be non-empty». التوكنات تعود في الرابط ثم يفتحها الخادم في /auth/session.
    const params = new URLSearchParams({
      provider: "google",
      redirect_to: callbackUrl,
      access_type: "offline",
    });
    const url = `${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/authorize?${params.toString()}`;

    res.json({ url });
  } catch (err) {
    logger.error({ err }, "Google OAuth URL generation failed");
    res.status(500).json({ error: "تعذر إنشاء رابط الدخول عبر Google. حاول مرة أخرى." });
  }
});

/**
 * فتح الجلسة بعد عودة Google (تدفّق implicit): التوكنات تصل من الرابط.
 * يدعم JSON (توافق قديم) ونموذج HTML عادي (POST ثم إعادة توجيه 303) —
 * الأخير لا يعتمد على fetch إطلاقاً فلا يظهر «Load failed» على سفاري/الجوال.
 */
router.post("/auth/session", async (req, res): Promise<void> => {
  const isFormPost = /application\/x-www-form-urlencoded/i.test(
    String(req.headers["content-type"] || ""),
  );
  const fail = (status: number, message: string): void => {
    const friendly = friendlyOAuthError(message);
    if (isFormPost) {
      res.redirect(303, `/login?google_error=${encodeURIComponent(friendly)}`);
      return;
    }
    res.status(status).json({ error: friendly });
  };

  const pickField = (...names: string[]): string => {
    for (const name of names) {
      const value = req.body?.[name];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return "";
  };
  const accessToken = pickField("accessToken", "access_token");
  const refreshToken = pickField("refreshToken", "refresh_token");
  if (!accessToken) {
    fail(400, "رمز الدخول مفقود. أعد المحاولة.");
    return;
  }

  try {
    const user = await getSupabaseUser(accessToken);
    if (!user?.id) {
      fail(401, "انتهت صلاحية الدخول عبر Google. اضغط زر Google مرة أخرى.");
      return;
    }

    setSessionCookies(res, { access_token: accessToken, refresh_token: refreshToken });

    const userId = String(user.id ?? "");
    const userEmail = String(user.email ?? "").trim().toLowerCase();
    const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
    await syncGoogleAvatar(userId, meta);
    // بريد الإدارة يدخل معلماً، والحساب الموجود يدخل مساحته بلا خطوة زائدة
    const isAdmin = await promoteToAdmin(userId, userEmail, meta);
    const profile = await fetchProfileById(userId);
    const role = isAdmin ? "admin" : String(profile?.role || "student");
    const isStaff = isAdmin || role === "admin" || role === "observer";
    const needsSetup = isStaff ? false : profileNeedsSetup(profile);

    // نموذج المتصفح: نعيد التوجيه مباشرة إلى المساحة المناسبة (بدون أي fetch في الواجهة)
    if (isFormPost) {
      let target = isStaff ? "/teacher" : needsSetup ? "/auth/complete" : "/student";
      if (!isStaff && !needsSetup) {
        const rawNext = pickField("next");
        // روابط العودة الداخلية فقط (صفحات الطالب) — لا روابط خارجية
        if (/^\/(student)(\/|$|\?)/.test(rawNext) && !rawNext.startsWith("//") && !rawNext.includes("\\")) {
          target = rawNext;
        }
      }
      res.redirect(303, target);
      return;
    }

    res.json({
      authenticated: true,
      needsSetup,
      role,
      user: {
        id: userId,
        email: String(user.email ?? ""),
        fullName: String(meta.full_name ?? meta.name ?? profile?.full_name ?? ""),
        avatarUrl: String(meta.avatar_url ?? meta.picture ?? profile?.avatar_url ?? ""),
      },
    });
  } catch (err) {
    logger.error({ err }, "Google session creation failed");
    fail(500, "تعذر إتمام الدخول عبر Google. حاول مرة أخرى.");
  }
});

/** استبدال رمز التأكيد (auth code) بجلسة فعلية بعد عودة المستخدم من Google */
router.post("/auth/exchange", async (req, res): Promise<void> => {
  // الصفحة ترسل النموذج مباشرة (بلا شاشة وسطية): نجيب بإعادة توجيه 303 إلى
  // مساحة المستخدم. أي طلب JSON آخر (توافق قديم) يأخذ الرد المعتاد.
  const isFormPost = /application\/x-www-form-urlencoded/i.test(
    String(req.headers["content-type"] || ""),
  );
  const fail = (status: number, message: string): void => {
    const friendly = friendlyOAuthError(message);
    if (isFormPost) {
      res.redirect(303, `/login?google_error=${encodeURIComponent(friendly)}`);
      return;
    }
    res.status(status).json({ error: friendly });
  };

  const code = typeof req.body?.code === "string" ? req.body.code : "";
  if (!code) {
    fail(400, "رمز التأكيد مفقود. أعد المحاولة.");
    return;
  }

  // المُتحقِّق يصل مع الرابط (state) — والكوكي احتياط ثانٍ
  const stateVerifier = typeof req.body?.state === "string" ? req.body.state.trim() : "";
  const cookieVerifier =
    typeof req.cookies?.supabase_pkce_verifier === "string"
      ? req.cookies.supabase_pkce_verifier
      : "";
  const verifier = stateVerifier || cookieVerifier;
  res.clearCookie("supabase_pkce_verifier", { ...SESSION_COOKIE_OPTIONS, httpOnly: true });
  res.clearCookie("supabase_pkce_verifier", { path: "/" });

  const callbackUrl = callbackUrlFromRequest(req);

  try {
    const response = await fetch(
      `${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/token?grant_type=pkce`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
        body: JSON.stringify({
          auth_code: code,
          code_verifier: verifier,
          redirect_to: callbackUrl,
          gotrue_meta_security: {},
        }),
      },
    );

    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;

    if (!response.ok || !data.access_token) {
      const raw = String(
        data.msg ?? data.error_description ?? data.message ?? "تعذر تأكيد الجلسة عبر Google. أعد المحاولة.",
      );
      fail(response.status === 200 ? 400 : response.status, raw);
      return;
    }

    setSessionCookies(res, data);

    const userId = String((data.user as Record<string, unknown>)?.id ?? "");
    const userEmail = String((data.user as Record<string, unknown>)?.email ?? "").trim().toLowerCase();
    const meta = ((data.user as Record<string, unknown>)?.user_metadata ?? {}) as Record<string, unknown>;
    await syncGoogleAvatar(userId, meta);
    // بريد الإدارة يدخل معلماً — هنا عبر Google (نفس دالة الدخول بالبريد)
    const isAdminEmail = await promoteToAdmin(userId, userEmail, meta);
    const profile = userId ? await fetchProfileById(userId) : null;
    const role = isAdminEmail ? "admin" : String(profile?.role || "student");
    const isStaff = isAdminEmail || role === "admin" || role === "observer";

    // الحساب الموجود يدخل مساحته فوراً، والجديد يكمل بياناته، والأدمن لبوابته
    const needsSetup = isStaff ? false : profileNeedsSetup(profile);
    const target = isStaff ? "/teacher" : needsSetup ? "/auth/complete" : "/student";

    if (isFormPost) {
      res.redirect(303, target);
      return;
    }

    res.json({
      authenticated: true,
      needsSetup,
      user: authUser(data),
    });
  } catch (err) {
    logger.error({ err }, "Google OAuth exchange failed");
    fail(500, "تعذر تأكيد الجلسة عبر Google. حاول مرة أخرى.");
  }
});

/** حالة الجلسة الحالية + هل يحتاج إكمال الحساب (مع تجديد صامت عند انتهاء التوكن) */
router.get("/auth/me", async (req, res) => {
  let accessToken = req.cookies?.supabase_access_token;
  if (!accessToken) {
    accessToken = await trySilentRefresh(req, res);
    if (!accessToken) {
      res.json({ authenticated: false });
      return;
    }
  }

  let user = await getSupabaseUser(accessToken);
  if (!user) {
    // التوكن منتهٍ؟ جرّب التجديد الصامت قبل رمي الجلسة
    const refreshed = await trySilentRefresh(req, res);
    if (refreshed) {
      accessToken = refreshed;
      user = await getSupabaseUser(accessToken);
    }
  }
  if (!user) {
    clearSessionCookies(res);
    res.json({ authenticated: false });
    return;
  }

  const userId = String(user.id ?? "");
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const profile = userId ? await fetchProfileById(userId) : null;
  const syncedPic = await syncGoogleAvatar(userId, metadata);

  // صاحب المنصة (بريد الإدارة المعتمد) يرث هوية المنصة العامة —
  // أما أي إدارة أخرى فهويتها من ملفها هي: اسمها وصورتها لنفسها.
  let isOwner = false;
  try {
    const owner = await getOwnerEmail();
    isOwner = !!owner && owner === String(user.email ?? "").trim().toLowerCase();
  } catch { /* تجاهل */ }

  const role = String(profile?.role || (metadata.role as string) || "student");
  const isStaff = role === "admin" || role === "observer";
  const branchStr = String(profile?.branch || "");
  const gradeStr = String(profile?.grade || "");
  const curriculum = isFoundationTrack(branchStr, gradeStr)
    ? "التأسيس"
    : branchStr.includes("خليجي")
      ? "المنهج الخليجي"
      : "المنهج الفلسطيني";

  res.json({
    authenticated: true,
    needsSetup: isStaff ? false : profileNeedsSetup(profile),
    role,
    isOwner,
    curriculum,
    user: {
      id: userId,
      email: String(user.email ?? ""),
      fullName: String(metadata.full_name ?? metadata.name ?? profile?.full_name ?? ""),
      avatarUrl: syncedPic || String(profile?.avatar_url ?? ""),
      role,
      branch: branchStr,
      grade: gradeStr,
      curriculum,
    },
  });
});

/** إكمال بيانات الحساب الإلزامية قبل دخول الطالب إلى مساحته */
router.post("/auth/complete-profile", async (req, res): Promise<void> => {
  let accessToken = (req.cookies?.supabase_access_token as string | undefined) || "";
  let user = accessToken ? await getSupabaseUser(accessToken) : null;
  if (!user) {
    const refreshed = await trySilentRefresh(req, res);
    if (refreshed) {
      accessToken = refreshed;
      user = await getSupabaseUser(accessToken);
    }
  }
  if (!user) {
    res.status(401).json({ error: "انتهت صلاحية الجلسة. سجل الدخول من جديد." });
    return;
  }

  const userId = String(user.id ?? "");
  const userEmail = String(user.email ?? "").trim().toLowerCase();
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const existingProfile = userId ? await fetchProfileById(userId) : null;

  const body = (req.body ?? {}) as Record<string, any>;
  const isFoundationComplete = isFoundationTrack(body.branch, body.grade);
  const foundationIntakeComplete = isFoundationComplete && body.foundationIntake
    ? normalizeFoundationIntake(body.foundationIntake)
    : null;
  const completeLoc = [foundationIntakeComplete?.country, foundationIntakeComplete?.city].filter(Boolean).join(" - ");
  const profile = {
    id: userId,
    email: userEmail,
    full_name: String(body.fullName ?? "").trim(),
    role: String(existingProfile?.role || "student"),
    student_number: String(body.studentNumber ?? existingProfile?.student_number ?? ""),
    school: isFoundationComplete ? (String(body.school ?? "").trim() || completeLoc || "مسار التأسيس") : String(body.school ?? "").trim(),
    branch: isFoundationComplete ? "التأسيس" : String(body.branch ?? existingProfile?.branch ?? "المسار الأكاديمي"),
    grade: isFoundationComplete ? (String(body.grade ?? "").trim() || "التأسيس") : String(body.grade ?? "").trim(),
    section: String(body.section ?? existingProfile?.section ?? (foundationIntakeComplete?.arabicSelfLevel || "أ")),
    gender: String(body.gender ?? "") || (isFoundationComplete ? "طالب" : ""),
    phone: String(body.phone ?? foundationIntakeComplete?.phone ?? ""),
    status: String(existingProfile?.status || "نشط"),
    ...(existingProfile ? {} : { avatar_url: String(meta.avatar_url ?? meta.picture ?? "") }),
  };

  if (!profile.full_name || !profile.grade || !profile.school || !profile.gender) {
    res.status(400).json({ error: "الاسم الكامل والجنس والصف والمدرسة حقول مطلوبة." });
    return;
  }

  const nameCheck = checkFullNameAllowed(profile.full_name);
  if (!nameCheck.ok) {
    res.status(400).json({ error: nameCheck.error });
    return;
  }
  profile.full_name = nameCheck.fullName;

  const { error } = existingProfile
    ? await supabaseQuery(`profiles?id=eq.${encodeURIComponent(userId)}`, {
        method: "PATCH",
        body: {
          email: profile.email,
          full_name: profile.full_name,
          student_number: profile.student_number,
          school: profile.school,
          branch: profile.branch,
          grade: profile.grade,
          section: profile.section,
          gender: profile.gender,
          phone: profile.phone,
        },
      })
    : await supabaseQuery("profiles", {
        method: "POST",
        body: [profile],
        headers: { Prefer: "resolution=merge-duplicates" },
      });
  if (error) {
    logger.error({ error }, "Failed to upsert profile in complete-profile");
    res.status(500).json({ error: "تعذر حفظ بيانات الحساب. حاول مرة أخرى." });
    return;
  }
  if (isFoundationComplete) {
    await Promise.all([
      enrollUserInVisibleFoundation(userId),
      ...(foundationIntakeComplete ? [saveFoundationIntake(userId, foundationIntakeComplete)] : []),
    ]);
  }

  try {
    await fetch(`${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/user`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        data: {
          full_name: profile.full_name,
          gender: profile.gender,
          grade: profile.grade,
          school: profile.school,
          section: profile.section,
          branch: profile.branch,
          phone: profile.phone,
          ...(foundationIntakeComplete ? { foundation_intake: foundationIntakeComplete } : {}),
        },
      }),
    });
  } catch (err) {
    logger.warn({ err }, "Failed to sync auth user_metadata after completing profile");
  }

  res.json({
    authenticated: true,
    needsSetup: false,
    message: "تم حفظ بياناتك بنجاح، أهلاً بك في مساحتك!",
    user: { id: profile.id, email: profile.email, fullName: profile.full_name, avatarUrl: "" },
  });
});

/** تجديد صريح للجلسة — تناديه الواجهة دورياً (كل ~45 دقيقة) لإبقاء الدخول */
router.post("/auth/refresh", async (req, res): Promise<void> => {
  const accessToken = await trySilentRefresh(req, res);
  if (!accessToken) {
    res.status(401).json({ authenticated: false, error: "انتهت الجلسة. سجل الدخول من جديد." });
    return;
  }
  res.json({ authenticated: true });
});

/** تغيير كلمة المرور للمستخدم المسجّل */
router.post("/auth/change-password", async (req, res): Promise<void> => {
  const accessToken = (req.cookies?.supabase_access_token as string | undefined) || (await trySilentRefresh(req, res));
  if (!accessToken) {
    res.status(401).json({ error: "انتهت الجلسة. سجل الدخول من جديد." });
    return;
  }
  const user = await getSupabaseUser(accessToken);
  if (!user?.email) {
    res.status(401).json({ error: "تعذر التحقق من الجلسة." });
    return;
  }
  const currentPassword = String(req.body?.currentPassword ?? "");
  const newPassword = String(req.body?.newPassword ?? "");
  if (newPassword.length < 8) {
    res.status(400).json({ error: "كلمة السر الجديدة يجب أن تكون 8 أحرف على الأقل." });
    return;
  }

  // التحقق من كلمة السر الحالية أولاً (إن وُجدت)
  if (currentPassword) {
    const verify = await supabaseRequest("token?grant_type=password", {
      email: user.email,
      password: currentPassword,
    });
    if (!verify.response.ok) {
      res.status(400).json({ error: "كلمة السر الحالية غير صحيحة." });
      return;
    }
  }

  const targetUrl = `${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/user`;
  const upd = await fetch(targetUrl, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ password: newPassword }),
  });
  if (!upd.ok) {
    const errBody = (await upd.json().catch(() => ({}))) as Record<string, unknown>;
    res.status(400).json({ error: String(errBody.msg ?? errBody.message ?? "تعذر تغيير كلمة السر.") });
    return;
  }
  res.json({ ok: true, message: "تم تحديث كلمة السر بنجاح." });
});

router.post("/auth/logout", (_req, res) => {
  clearSessionCookies(res);
  // لا تُخزَّن حالة الجلسة في أي وسيط بين المتصفح والخادم بعد الخروج
  res.setHeader("Cache-Control", "no-store");
  res.json(LogoutAccountResponse.parse({ message: "تم تسجيل الخروج." }));
});

export default router;