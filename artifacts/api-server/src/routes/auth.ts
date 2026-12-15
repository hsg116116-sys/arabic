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
import { checkEmailAllowed, checkFullNameAllowed } from "../lib/email-policy";
import { getAdminEmails, getOwnerEmail } from "./platform";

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
  }
  if (origin) return `${origin}/auth/callback`;
  const forwardedProto = headers["x-forwarded-proto"];
  const proto = typeof forwardedProto === "string"
    ? forwardedProto.split(",")[0].trim()
    : (process.env.NODE_ENV === "production" ? "https" : "http");
  const host = headers.host || (process.env.NODE_ENV === "production" ? "www.dalilek.online" : "localhost:5173");
  return `${proto}://${host}/auth/callback`;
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

  // إيميل واحد = حساب واحد. نمنع قبل إنشاء الحساب حتى لا يضيع وقت الطالب.
  if (await emailAlreadyRegistered(email)) {
    res.status(409).json({
      error: "هذا البريد مسجّل عندنا مسبقاً — لا يمكن إنشاء حساب ثانٍ لنفس الإيميل.",
      hasAccount: true,
    });
    return;
  }

  const { response, data } = await supabaseRequest("signup", {
    email,
    password: parsed.data.password,
    data: {
      full_name: fullName,
      student_number: parsed.data.studentNumber,
      school: parsed.data.school,
      branch: parsed.data.branch,
      grade: parsed.data.grade,
      section: parsed.data.section,
      gender: parsed.data.gender,
      phone: parsed.data.phone,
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
  const profilePayload = {
    id: newUserId,
    email,
    full_name: fullName,
    role: "student",
    student_number: parsed.data.studentNumber || "",
    school: parsed.data.school || "مدرسة وايلد",
    branch: parsed.data.branch || "المسار الأكاديمي",
    grade: parsed.data.grade || "الصف العاشر",
    section: parsed.data.section || "أ",
    gender: parsed.data.gender || "طالب",
    phone: parsed.data.phone || "",
    status: "نشط",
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
    // لا دخول تلقائي للتأسيس — يضيفه الأستاذ يدوياً من نافذة «من يرى التأسيس؟»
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
    res.status(response.status === 400 ? 401 : response.status).json({
      error: String(data.error_description ?? data.msg ?? data.message ?? "بيانات الدخول غير صحيحة"),
    });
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

/** فتح الجلسة بعد عودة Google (تدفّق implicit): التوكنات تصل من الرابط */
router.post("/auth/session", async (req, res): Promise<void> => {
  const accessToken = typeof req.body?.accessToken === "string" ? req.body.accessToken : "";
  const refreshToken = typeof req.body?.refreshToken === "string" ? req.body.refreshToken : "";
  if (!accessToken) {
    res.status(400).json({ error: "رمز الدخول مفقود. أعد المحاولة." });
    return;
  }

  const user = await getSupabaseUser(accessToken);
  if (!user?.id) {
    res.status(401).json({ error: "انتهت صلاحية الدخول عبر Google. اضغط زر Google مرة أخرى." });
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

  res.json({
    authenticated: true,
    needsSetup: isAdmin ? false : profileNeedsSetup(profile),
    role: isAdmin ? "admin" : String(profile?.role || "student"),
    user: {
      id: userId,
      email: String(user.email ?? ""),
      fullName: String(meta.full_name ?? meta.name ?? profile?.full_name ?? ""),
      avatarUrl: String(meta.avatar_url ?? meta.picture ?? profile?.avatar_url ?? ""),
    },
  });
});

/** استبدال رمز التأكيد (auth code) بجلسة فعلية بعد عودة المستخدم من Google */
router.post("/auth/exchange", async (req, res): Promise<void> => {
  // الصفحة ترسل النموذج مباشرة (بلا شاشة وسطية): نجيب بإعادة توجيه 303 إلى
  // مساحة المستخدم. أي طلب JSON آخر (توافق قديم) يأخذ الرد المعتاد.
  const isFormPost = /application\/x-www-form-urlencoded/i.test(
    String(req.headers["content-type"] || ""),
  );
  const fail = (status: number, message: string): void => {
    if (isFormPost) {
      res.redirect(303, `/login?google_error=${encodeURIComponent(message)}`);
      return;
    }
    res.status(status).json({ error: message });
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
      // لا نعرض نص Supabase الإنجليزي للطالب
      const message = /code verifier|auth code|flow state|pkce|invalid request/i.test(raw)
        ? "انتهت صلاحية الدخول عبر Google. اضغط زر Google مرة أخرى."
        : raw;
      fail(response.status === 200 ? 400 : response.status, message);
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

    // الحساب الموجود يدخل مساحته فوراً، والجديد يكمل بياناته، والأدمن لبوابته
    const needsSetup = isAdminEmail ? false : profileNeedsSetup(profile);
    const target = isAdminEmail ? "/teacher" : needsSetup ? "/auth/complete" : "/student";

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

  res.json({
    authenticated: true,
    needsSetup: profileNeedsSetup(profile),
    role: String(profile?.role || (metadata.role as string) || "student"),
    isOwner,
    user: {
      id: userId,
      email: String(user.email ?? ""),
      fullName: String(metadata.full_name ?? metadata.name ?? profile?.full_name ?? ""),
      avatarUrl: syncedPic || String(profile?.avatar_url ?? ""),
      role: String(profile?.role || (metadata.role as string) || "student"),
    },
  });
});

/** إكمال بيانات الحساب الإلزامية قبل دخول الطالب إلى مساحته */
router.post("/auth/complete-profile", async (req, res): Promise<void> => {
  const accessToken = req.cookies?.supabase_access_token;
  const user = accessToken ? await getSupabaseUser(accessToken) : null;
  if (!user) {
    res.status(401).json({ error: "انتهت صلاحية الجلسة. سجل الدخول من جديد." });
    return;
  }

  const body = (req.body ?? {}) as Record<string, any>;
  const profile = {
    id: String(user.id ?? ""),
    email: String(user.email ?? ""),
    full_name: String(body.fullName ?? "").trim(),
    role: "student",
    student_number: String(body.studentNumber ?? ""),
    school: String(body.school ?? "").trim(),
    branch: String(body.branch ?? "المسار الأكاديمي"),
    grade: String(body.grade ?? "").trim(),
    section: String(body.section ?? "أ"),
    gender: String(body.gender ?? ""),
    phone: String(body.phone ?? ""),
    status: "نشط",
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

  const { error } = await supabaseQuery("profiles", {
    method: "POST",
    body: [profile],
    headers: { Prefer: "resolution=merge-duplicates" },
  });
  if (error) {
    logger.error({ error }, "Failed to upsert profile in complete-profile");
    res.status(500).json({ error: "تعذر حفظ بيانات الحساب. حاول مرة أخرى." });
    return;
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