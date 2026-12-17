// ============================================================================
// عمليات إدارة حسابات Supabase Auth (Admin API)
// الهدف: ربط ملف الطالب (profiles) بحساب دخول حقيقي بنفس المعرّف، حتى تعمل
// كلمة السر وGoogle معاً، ولا يتعارض المحفّز handle_new_user مع بريد موجود.
// ============================================================================
import { randomBytes } from "node:crypto";
import { logger } from "./logger";

const SUPABASE_URL = (
  process.env.SUPABASE_URL || "https://zjxotgcsbsfwrfqtximw.supabase.co"
).replace(/\/+$/, "");

export function serviceRoleKey(): string {
  return (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    ""
  );
}

function adminHeaders(): Record<string, string> {
  const key = serviceRoleKey();
  return {
    "Content-Type": "application/json",
    apikey: key,
    // مفاتيح sb_secret_* الجديدة تُرسل في apikey فقط (ليست JWT)
    ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }),
  };
}

export type AuthAdminUser = {
  id: string;
  email?: string;
  app_metadata?: { provider?: string; providers?: string[] } | null;
  user_metadata?: Record<string, unknown> | null;
};

export function isRealEmail(email: unknown): boolean {
  const v = String(email ?? "").trim().toLowerCase();
  return v.includes("@") && !v.endsWith("@student.local") && !v.includes(" ");
}

export function randomPassword(): string {
  return randomBytes(18).toString("base64url");
}

/** جلب مستخدم مصادقة بمعرّفه — null إن لم يوجد */
export async function getAuthUserById(id: string): Promise<AuthAdminUser | null> {
  if (!id || !serviceRoleKey()) return null;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(id)}`,
      { headers: adminHeaders() },
    );
    if (res.status === 404) return null;
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as AuthAdminUser | null;
    return data?.id ? data : null;
  } catch (err) {
    logger.warn({ err, id }, "getAuthUserById failed");
    return null;
  }
}

/** البحث عن مستخدم مصادقة بالبريد (غير حساس لحالة الأحرف) */
export async function findAuthUserByEmail(email: string): Promise<AuthAdminUser | null> {
  const target = String(email || "").trim().toLowerCase();
  if (!target || !target.includes("@") || !serviceRoleKey()) return null;
  try {
    for (let page = 1; page <= 10; page++) {
      const res = await fetch(
        `${SUPABASE_URL}/auth/v1/admin/users?page=${page}&per_page=1000`,
        { headers: adminHeaders() },
      );
      if (!res.ok) return null;
      const data = (await res.json().catch(() => ({}))) as {
        users?: AuthAdminUser[];
      };
      const users = Array.isArray(data?.users)
        ? data.users
        : Array.isArray(data as unknown as AuthAdminUser[])
          ? (data as unknown as AuthAdminUser[])
          : [];
      const hit = users.find(
        (u) => String(u.email || "").trim().toLowerCase() === target,
      );
      if (hit) return hit;
      if (users.length < 1000) break;
    }
    return null;
  } catch (err) {
    logger.warn({ err }, "findAuthUserByEmail failed");
    return null;
  }
}

/** تحديث مستخدم مصادقة (كلمة سر / بريد / بيانات وصفية) */
export async function updateAuthUser(
  id: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; error: string }> {
  if (!id || !serviceRoleKey()) {
    return { ok: false, status: 500, error: "مفتاح الخدمة غير مهيأ في السيرفر." };
  }
  try {
    const res = await fetch(
      `${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(id)}`,
      { method: "PUT", headers: adminHeaders(), body: JSON.stringify(payload) },
    );
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: String(
          data.msg ??
            data.message ??
            data.error_description ??
            data.error ??
            `Auth error ${res.status}`,
        ),
      };
    }
    return { ok: true, status: res.status, error: "" };
  } catch (err) {
    logger.error({ err, id }, "updateAuthUser failed");
    return { ok: false, status: 500, error: "تعذر الاتصال بخدمة المصادقة." };
  }
}

/**
 * إنشاء مستخدم مصادقة. إن مُرّر id يُستخدم نفس معرّف ملف الطالب، فيتجاهل
 * المحفّز handle_new_user الإدراج (ON CONFLICT (id) DO NOTHING) بلا تعارض بريد.
 */
export async function createAuthUser(input: {
  id?: string;
  email: string;
  password?: string;
  metadata?: Record<string, unknown>;
  pendingActivation?: boolean;
}): Promise<{
  ok: boolean;
  status: number;
  error: string;
  user?: AuthAdminUser;
}> {
  if (!serviceRoleKey()) {
    return { ok: false, status: 500, error: "مفتاح الخدمة غير مهيأ في السيرفر." };
  }
  try {
    const body: Record<string, unknown> = {
      email: input.email,
      password: input.password || randomPassword(),
      email_confirm: true,
      user_metadata: {
        ...(input.metadata || {}),
        ...(input.pendingActivation ? { pending_activation: true } : {}),
      },
    };
    if (input.id) body.id = input.id;
    const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: String(
          data.msg ??
            data.message ??
            data.error_description ??
            data.error ??
            `Auth error ${res.status}`,
        ),
      };
    }
    return { ok: true, status: res.status, error: "", user: data as unknown as AuthAdminUser };
  } catch (err) {
    logger.error({ err, email: input.email }, "createAuthUser failed");
    return { ok: false, status: 500, error: "تعذر الاتصال بخدمة المصادقة." };
  }
}
