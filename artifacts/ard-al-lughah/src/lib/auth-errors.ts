/**
 * توحيد رسائل أخطاء الدخول/التسجيل: لا نعرض أخطاء المتصفح الخام مثل
 * «Load failed» أو «Failed to fetch» أو نصوص Supabase الإنجليزية للطالب.
 */
const NETWORK_RE =
  /load failed|failed to fetch|networkerror|network request failed|fetch failed|typeerror|timed? ?out|aborted|offline/i;

export function friendlyAuthError(
  input: unknown,
  fallback = 'تعذر الاتصال بالخادم. تحقق من الإنترنت وحاول مرة أخرى.',
): string {
  let msg = '';
  if (typeof input === 'string') msg = input.trim();
  else if (input instanceof Error) msg = String(input.message || '').trim();
  else if (input && typeof input === 'object' && 'message' in input) {
    msg = String((input as { message?: unknown }).message || '').trim();
  }

  if (!msg) return fallback;
  if (NETWORK_RE.test(msg)) return fallback;

  // إزالة بادئة HTTP التي تضيفها مكتبة العميل
  msg = msg.replace(/^HTTP\s+\d{3}[^:]*:\s*/i, '').trim();
  if (!msg) return fallback;
  if (NETWORK_RE.test(msg)) return fallback;

  if (/code verifier|auth code|flow state|pkce|invalid request/i.test(msg)) {
    return 'انتهت صلاحية الدخول عبر Google. اضغط زر Google مرة أخرى.';
  }
  if (/access_denied|user denied|cancelled|canceled/i.test(msg)) {
    return 'ألغيت تسجيل الدخول عبر Google. يمكنك المتابعة بالبريد وكلمة المرور.';
  }
  if (/invalid login credentials|invalid credentials|invalid_grant/i.test(msg)) {
    return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
  }
  if (/email not confirmed/i.test(msg)) {
    return 'لم يتم تأكيد البريد الإلكتروني بعد.';
  }
  if (/already registered|already exists|user_already_exists/i.test(msg)) {
    return 'هذا البريد مسجل مسبقاً. استخدم «تسجيل الدخول» بدلاً من إنشاء حساب جديد.';
  }
  if (/rate limit|too many requests|over_.*rate_limit/i.test(msg)) {
    return 'محاولات كثيرة. انتظر قليلاً ثم حاول مرة أخرى.';
  }
  if (/[\u0600-\u06FF]/.test(msg)) return msg;
  return fallback;
}

/** هل الخطأ ناتج عن انقطاع الشبكة/فشل fetch (يستحق إعادة المحاولة تلقائياً)؟ */
export function isNetworkAuthError(input: unknown): boolean {
  const msg =
    typeof input === 'string'
      ? input
      : input instanceof Error
        ? input.message || ''
        : input && typeof input === 'object' && 'message' in input
          ? String((input as { message?: unknown }).message || '')
          : '';
  return (
    NETWORK_RE.test(msg) ||
    /تعذر الاتصال بالخادم|تعذر الاتصال بخدمة|تعذر الاتصال بالإنترنت/.test(msg)
  );
}
