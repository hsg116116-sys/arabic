import * as webPush from "web-push";
import { supabaseQuery } from "./supabase";
import { logger } from "./logger";
import { cairoDateKey, cairoDayIndex, getDailyGoalXp } from "./focus-goals";

export interface HabitDayEntry {
  d: string; // YYYY-MM-DD (Cairo)
  in: number; // 0..1439
  out: number; // 0..1439
}

export interface PushSubEntry {
  ep: string;
  k: { p256dh: string; auth: string };
  ua?: string;
  at: string;
}

export interface ReminderDeliveryLog {
  t: "scheduled" | "habit" | "streak" | "test";
  title: string;
  at: string;
  ok: boolean;
}

export interface ReminderMeta {
  smartHabitEnabled: boolean;
  skipIfGoalMet: boolean;
  streakGuardEnabled: boolean;
  soundEnabled: boolean;
  timezone: string;
  quietStart: string;
  quietEnd: string;
  lastScheduledSentDate: string;
  lastHabitSentDate: string;
  lastStreakSentDate: string;
  habitDays: HabitDayEntry[];
  pushSubs: PushSubEntry[];
  recentDeliveries: ReminderDeliveryLog[];
}

export interface HabitInsights {
  daysTracked: number;
  hasEnoughData: boolean;
  usualEntryMinute: number | null;
  usualExitMinute: number | null;
  usualEntryTime: string | null;
  usualEntryLabel: string | null;
  avgDurationMinutes: number;
  enteredToday: boolean;
}

export interface ReminderClientView {
  smartHabitEnabled: boolean;
  skipIfGoalMet: boolean;
  streakGuardEnabled: boolean;
  soundEnabled: boolean;
  timezone: string;
  quietStart: string;
  quietEnd: string;
  lastScheduledSentDate: string;
  lastHabitSentDate: string;
  lastStreakSentDate: string;
  pushDevicesCount: number;
  pushEndpoints: string[];
  recentDeliveries: ReminderDeliveryLog[];
  habit: HabitInsights;
}

export const DEFAULT_REMINDER_META: ReminderMeta = {
  smartHabitEnabled: true,
  skipIfGoalMet: false,
  streakGuardEnabled: true,
  soundEnabled: true,
  timezone: "Africa/Cairo",
  quietStart: "22:30",
  quietEnd: "07:00",
  lastScheduledSentDate: "",
  lastHabitSentDate: "",
  lastStreakSentDate: "",
  habitDays: [],
  pushSubs: [],
  recentDeliveries: [],
};

export function isValidTimeZone(tz: string): boolean {
  if (!tz || tz.length > 60) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format();
    return true;
  } catch {
    return false;
  }
}

export function getZonedClock(date = new Date(), timeZone = "Africa/Cairo"): {
  dateKey: string;
  minuteOfDay: number;
  dayIndex: number;
} {
  const tz = isValidTimeZone(timeZone) ? timeZone : "Africa/Cairo";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  const dateKey = `${get("year")}-${get("month")}-${get("day")}`;
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute")) % 60;
  const minuteOfDay = Math.max(0, Math.min(1439, hour * 60 + minute));
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(date);
  const map: Record<string, number> = { Sat: 0, Sun: 1, Mon: 2, Tue: 3, Wed: 4, Thu: 5, Fri: 6 };
  const dayIndex = map[weekday] ?? cairoDayIndex(date);
  return { dateKey, minuteOfDay, dayIndex };
}

export function cairoMinuteOfDay(date = new Date()): number {
  return getZonedClock(date, "Africa/Cairo").minuteOfDay;
}

export function parseTimeToMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
  if (!m) return 18 * 60;
  const h = Math.max(0, Math.min(23, Number(m[1])));
  const min = Math.max(0, Math.min(59, Number(m[2])));
  return h * 60 + min;
}

export function formatMinutes24(totalMinutes: number): string {
  const clamped = ((Math.floor(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatMinutesArabic12(totalMinutes: number): string {
  const clamped = ((Math.floor(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  const period = h24 >= 12 ? "م" : "ص";
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

export function isInQuietHours(nowMin: number, quietStart: string, quietEnd: string): boolean {
  if (!quietStart || !quietEnd) return false;
  const start = parseTimeToMinutes(quietStart);
  const end = parseTimeToMinutes(quietEnd);
  if (start === end) return false;
  if (start < end) return nowMin >= start && nowMin < end;
  return nowMin >= start || nowMin < end;
}

export function normalizeReminderMeta(raw: unknown): ReminderMeta {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, any>) : {};
  const habitDays: HabitDayEntry[] = Array.isArray(obj.habitDays)
    ? obj.habitDays
        .filter((x: any) => x && typeof x.d === "string" && Number.isFinite(Number(x.in)) && Number.isFinite(Number(x.out)))
        .map((x: any) => ({
          d: String(x.d).slice(0, 10),
          in: Math.max(0, Math.min(1439, Math.floor(Number(x.in)))),
          out: Math.max(0, Math.min(1439, Math.floor(Number(x.out)))),
        }))
        .slice(-10)
    : [];

  const pushSubs: PushSubEntry[] = Array.isArray(obj.pushSubs)
    ? obj.pushSubs
        .filter(
          (s: any) =>
            s &&
            typeof s.ep === "string" &&
            s.ep.startsWith("https://") &&
            s.k &&
            typeof s.k.p256dh === "string" &&
            typeof s.k.auth === "string"
        )
        .map((s: any) => ({
          ep: String(s.ep),
          k: { p256dh: String(s.k.p256dh), auth: String(s.k.auth) },
          ua: typeof s.ua === "string" ? s.ua.slice(0, 40) : undefined,
          at: typeof s.at === "string" ? s.at : new Date().toISOString(),
        }))
        .slice(-3)
    : [];

  const recentDeliveries: ReminderDeliveryLog[] = Array.isArray(obj.recentDeliveries)
    ? obj.recentDeliveries
        .filter((l: any) => l && typeof l.title === "string")
        .map((l: any) => ({
          t: (["scheduled", "habit", "streak", "test"].includes(l.t) ? l.t : "scheduled") as ReminderDeliveryLog["t"],
          title: String(l.title).slice(0, 80),
          at: typeof l.at === "string" ? l.at : new Date().toISOString(),
          ok: Boolean(l.ok),
        }))
        .slice(-8)
    : [];

  return {
    smartHabitEnabled: obj.smartHabitEnabled !== false,
    skipIfGoalMet: obj.skipIfGoalMet === true,
    streakGuardEnabled: obj.streakGuardEnabled !== false,
    soundEnabled: obj.soundEnabled !== false,
    timezone: typeof obj.timezone === "string" && isValidTimeZone(obj.timezone) ? obj.timezone : DEFAULT_REMINDER_META.timezone,
    quietStart: typeof obj.quietStart === "string" ? obj.quietStart.slice(0, 5) : DEFAULT_REMINDER_META.quietStart,
    quietEnd: typeof obj.quietEnd === "string" ? obj.quietEnd.slice(0, 5) : DEFAULT_REMINDER_META.quietEnd,
    lastScheduledSentDate: typeof obj.lastScheduledSentDate === "string" ? obj.lastScheduledSentDate.slice(0, 10) : "",
    lastHabitSentDate: typeof obj.lastHabitSentDate === "string" ? obj.lastHabitSentDate.slice(0, 10) : "",
    lastStreakSentDate: typeof obj.lastStreakSentDate === "string" ? obj.lastStreakSentDate.slice(0, 10) : "",
    habitDays,
    pushSubs,
    recentDeliveries,
  };
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
}

export function computeHabitInsights(habitDays: HabitDayEntry[], today = cairoDateKey()): HabitInsights {
  const pastDays = habitDays.filter((h) => h.d !== today);
  const sample = pastDays.length >= 2 ? pastDays : habitDays;
  const enteredToday = habitDays.some((h) => h.d === today);
  const usualIn = median(sample.map((h) => h.in));
  const usualOut = median(sample.map((h) => h.out));
  const avgDuration = sample.length
    ? Math.max(
        1,
        Math.round(sample.reduce((sum, h) => sum + Math.max(1, h.out - h.in), 0) / sample.length)
      )
    : 0;

  return {
    daysTracked: habitDays.length,
    hasEnoughData: pastDays.length >= 2 || habitDays.length >= 2,
    usualEntryMinute: usualIn,
    usualExitMinute: usualOut,
    usualEntryTime: usualIn !== null ? formatMinutes24(usualIn) : null,
    usualEntryLabel: usualIn !== null ? formatMinutesArabic12(usualIn) : null,
    avgDurationMinutes: avgDuration,
    enteredToday,
  };
}

export function buildReminderClientView(raw: unknown, today = cairoDateKey()): ReminderClientView {
  const meta = normalizeReminderMeta(raw);
  return {
    smartHabitEnabled: meta.smartHabitEnabled,
    skipIfGoalMet: meta.skipIfGoalMet,
    streakGuardEnabled: meta.streakGuardEnabled,
    soundEnabled: meta.soundEnabled,
    timezone: meta.timezone,
    quietStart: meta.quietStart,
    quietEnd: meta.quietEnd,
    lastScheduledSentDate: meta.lastScheduledSentDate,
    lastHabitSentDate: meta.lastHabitSentDate,
    lastStreakSentDate: meta.lastStreakSentDate,
    pushDevicesCount: meta.pushSubs.length,
    pushEndpoints: meta.pushSubs.map((s) => s.ep),
    recentDeliveries: [...meta.recentDeliveries].reverse(),
    habit: computeHabitInsights(meta.habitDays, today),
  };
}

/**
 * تحديث سجل دخول/خروج اليوم بأقل قدر من الكتابات:
 * - يسجل الدخول مرة واحدة فقط في اليوم عند أول فتح للمنصة.
 * - يحدث وقت الخروج/النشاط فقط إذا مرّ >= minDeltaMinutes دقيقة لتوفير استهلاك القاعدة.
 */
export function applyVisitHabitUpdate(
  meta: ReminderMeta,
  today: string,
  nowMinute: number,
  options: { mode: "enter" | "exit"; minDeltaMinutes?: number }
): { meta: ReminderMeta; changed: boolean } {
  const nextDays = [...meta.habitDays];
  const idx = nextDays.findIndex((h) => h.d === today);
  const clampedMin = Math.max(0, Math.min(1439, Math.floor(nowMinute)));

  if (idx === -1) {
    nextDays.push({ d: today, in: clampedMin, out: clampedMin });
    return {
      meta: { ...meta, habitDays: nextDays.slice(-10) },
      changed: true,
    };
  }

  const existing = nextDays[idx];
  const minDelta = options.minDeltaMinutes ?? 10;
  if (options.mode === "exit" && clampedMin - existing.out >= minDelta) {
    nextDays[idx] = { ...existing, out: clampedMin };
    return {
      meta: { ...meta, habitDays: nextDays.slice(-10) },
      changed: true,
    };
  }

  return { meta, changed: false };
}

// ---------------------------------------------------------------------------
// Web Push (VAPID) + Scheduler Cache (موفر لاستهلاك خطة Supabase المجانية)
// ---------------------------------------------------------------------------

let vapidConfigured = false;

export function getVapidConfig() {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = (process.env.VAPID_SUBJECT || "mailto:support@dalilek.online").trim();
  return {
    configured: Boolean(publicKey && privateKey),
    publicKey,
    privateKey,
    subject,
  };
}

function ensureWebPush(): boolean {
  const cfg = getVapidConfig();
  if (!cfg.configured) return false;
  if (!vapidConfigured) {
    webPush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
    vapidConfigured = true;
  }
  return true;
}

export interface PushPayload {
  title: string;
  body: string;
  tag: string;
  url?: string;
}

export async function sendPushToSubscriptions(
  subs: PushSubEntry[],
  payload: PushPayload
): Promise<{ sent: number; failed: number; activeSubs: PushSubEntry[] }> {
  if (!subs.length || !ensureWebPush()) {
    return { sent: 0, failed: subs.length ? 1 : 0, activeSubs: subs };
  }

  const encoded = JSON.stringify({
    title: payload.title,
    body: payload.body,
    tag: payload.tag,
    url: payload.url || "/student/profile?tab=goals",
    icon: "/favicon.png",
    badge: "/favicon.png",
  });

  const activeSubs: PushSubEntry[] = [];
  let sent = 0;
  let failed = 0;

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webPush.sendNotification(
          {
            endpoint: sub.ep,
            keys: { p256dh: sub.k.p256dh, auth: sub.k.auth },
          },
          encoded,
          { TTL: 3600 }
        );
        sent += 1;
        activeSubs.push(sub);
      } catch (err: any) {
        const status = Number(err?.statusCode || 0);
        failed += 1;
        if (status !== 404 && status !== 410) {
          // احتفظ بالاشتراك إذا كان الخطأ مؤقتاً (شبكة/مهلة)، واحذف المنتهي فقط (404/410)
          activeSubs.push(sub);
        }
        logger.warn({ status, endpoint: sub.ep.slice(0, 50), err: err?.message }, "Web push send error");
      }
    })
  );

  return { sent, failed, activeSubs };
}

type CachedReminderRow = {
  student_id: string;
  reminder_enabled: boolean;
  reminder_time: string;
  study_days: number[];
  daily_goal_minutes: number;
  today_minutes: number;
  last_active_date: string;
  streak: number;
  settings: Record<string, any>;
};

let reminderCache: { rows: CachedReminderRow[]; fetchedAt: number } | null = null;
const REMINDER_CACHE_TTL_MS = 5 * 60 * 1000;
let dispatchRunning = false;

export function invalidateReminderCache() {
  reminderCache = null;
}

async function loadOptedInReminderRows(forceRefresh = false): Promise<CachedReminderRow[]> {
  const now = Date.now();
  if (!forceRefresh && reminderCache && now - reminderCache.fetchedAt < REMINDER_CACHE_TTL_MS) {
    return reminderCache.rows;
  }

  const { data, error } = await supabaseQuery<CachedReminderRow[]>(
    "student_portal_profiles?reminder_enabled=eq.true&select=student_id,reminder_enabled,reminder_time,study_days,daily_goal_minutes,today_minutes,last_active_date,streak,settings&limit=500"
  );
  if (error || !Array.isArray(data)) {
    return reminderCache?.rows ?? [];
  }
  reminderCache = { rows: data, fetchedAt: now };
  return data;
}

export async function dispatchDueReminders(options?: { forceRefresh?: boolean }): Promise<{
  checked: number;
  sentCount: number;
  skipped: number;
  reasons: string[];
}> {
  if (dispatchRunning) {
    return { checked: 0, sentCount: 0, skipped: 0, reasons: ["already_running"] };
  }
  if (!ensureWebPush()) {
    return { checked: 0, sentCount: 0, skipped: 0, reasons: ["vapid_not_configured"] };
  }

  dispatchRunning = true;
  try {
    const rows = await loadOptedInReminderRows(Boolean(options?.forceRefresh));
    if (!rows.length) {
      return { checked: 0, sentCount: 0, skipped: 0, reasons: [] };
    }

    const now = new Date();
    let sentCount = 0;
    let skipped = 0;
    const reasons: string[] = [];

    for (const row of rows) {
      const settings = row.settings && typeof row.settings === "object" ? { ...row.settings } : {};
      let meta = normalizeReminderMeta(settings._reminders);
      if (!meta.pushSubs.length) {
        skipped += 1;
        continue;
      }

      const clock = getZonedClock(now, meta.timezone);
      const today = clock.dateKey;
      const nowMin = clock.minuteOfDay;
      const dayIdx = clock.dayIndex;
      const inQuiet = isInQuietHours(nowMin, meta.quietStart, meta.quietEnd);

      const studyDays = Array.isArray(row.study_days) ? row.study_days : [0, 1, 2, 3, 4];
      const isStudyDay = studyDays.includes(dayIdx);
      const goalMin = Math.max(0, Math.floor(Number(row.daily_goal_minutes) || 0));
      const todayMin = row.last_active_date === today ? Math.max(0, Math.floor(Number(row.today_minutes) || 0)) : 0;
      const goalMet = goalMin > 0 && todayMin >= goalMin;
      const goalXp = getDailyGoalXp(goalMin);
      const streak = Math.max(0, Math.floor(Number(row.streak) || 0));

      let duePayload: { type: "scheduled" | "habit" | "streak"; payload: PushPayload } | null = null;

      // ١) الموعد اليومي المجدول (لا تحجبه ساعات الهدوء لأنه موعد اختاره الطالب صراحةً)
      const targetMin = parseTimeToMinutes(row.reminder_time || "18:00");
      if (
        isStudyDay &&
        meta.lastScheduledSentDate !== today &&
        nowMin >= targetMin &&
        nowMin <= targetMin + 45
      ) {
        if (meta.skipIfGoalMet && goalMet) {
          meta = { ...meta, lastScheduledSentDate: today };
          // حفظ صامت لتجنب إعادة فحصه اليوم
          settings._reminders = meta;
          row.settings = settings;
          await supabaseQuery(`student_portal_profiles?student_id=eq.${encodeURIComponent(row.student_id)}`, {
            method: "PATCH",
            body: { settings, updated_at: now.toISOString() },
          }).catch(() => undefined);
          skipped += 1;
          continue;
        }
        duePayload = {
          type: "scheduled",
          payload: {
            title: "موعد دراستك في أرض اللغة حان الآن 📚",
            body: goalMin > 0
              ? goalMet
                ? `أحسنت! حققت هدفك (${todayMin}/${goalMin} د). يمكنك مراجعة درس أو جني XP إضافية!`
                : `هدفك اليوم ${goalMin} دقيقة (+${goalXp} XP). تبقّى لك ${Math.max(0, goalMin - todayMin)} دقيقة لإنجازه!`
              : "خصص ١٠–٢٥ دقيقة الآن لمراجعة دروسك وكسب نقاط الخبرة!",
            tag: `ard-scheduled-${today}`,
            url: "/student/profile?tab=goals",
          },
        };
      }

      // ٢) تنبيه الغياب الذكي عن وقت الدخول المعتاد (يحترم ساعات الهدوء)
      if (!duePayload && !inQuiet && meta.smartHabitEnabled && meta.lastHabitSentDate !== today) {
        const insights = computeHabitInsights(meta.habitDays, today);
        if (
          insights.hasEnoughData &&
          insights.usualEntryMinute !== null &&
          !insights.enteredToday &&
          row.last_active_date !== today &&
          nowMin >= insights.usualEntryMinute + 20 &&
          nowMin <= insights.usualEntryMinute + 90
        ) {
          duePayload = {
            type: "habit",
            payload: {
              title: "نفتقد حضورك المعتاد في أرض اللغة ⏰",
              body: `عادةً تبدأ دراستك حول ${insights.usualEntryLabel}. ادخل الآن لتسجّل حضورك وتحافظ على سلسلتك!`,
              tag: `ard-habit-${today}`,
              url: "/student",
            },
          };
        }
      }

      // ٣) تنبيه حماية السلسلة قبل نهاية اليوم (الساعة 9:00 م - 10:30 م)
      if (
        !duePayload &&
        !inQuiet &&
        meta.streakGuardEnabled &&
        meta.lastStreakSentDate !== today &&
        streak >= 2 &&
        todayMin === 0 &&
        nowMin >= 21 * 60 &&
        nowMin <= 22 * 60 + 30
      ) {
        duePayload = {
          type: "streak",
          payload: {
            title: `احمِ سلسلتك (${streak} أيام متواصلة) 🔥`,
            body: "بقيت ساعات قليلة قبل نهاية اليوم! اقضِ بضع دقائق في المنصة حتى لا تنقطع سلسلتك.",
            tag: `ard-streak-${today}`,
            url: "/student/profile?tab=focus",
          },
        };
      }

      if (!duePayload) continue;

      const sendRes = await sendPushToSubscriptions(meta.pushSubs, duePayload.payload);
      const nextLog: ReminderDeliveryLog = {
        t: duePayload.type,
        title: duePayload.payload.title.slice(0, 80),
        at: now.toISOString(),
        ok: sendRes.sent > 0,
      };
      const nextDeliveries = [...meta.recentDeliveries, nextLog].slice(-8);
      const delivered = sendRes.sent > 0;

      // لا نضع علامة «أُرسل» عند فشل خدمة الإرسال؛ هكذا يعيد المجدول
      // المحاولة خلال نافذة الموعد بدلاً من فقدان تذكير اليوم نهائياً.
      meta = {
        ...meta,
        pushSubs: sendRes.activeSubs,
        recentDeliveries: nextDeliveries,
        ...(duePayload.type === "scheduled" && delivered ? { lastScheduledSentDate: today } : {}),
        ...(duePayload.type === "habit" && delivered ? { lastHabitSentDate: today } : {}),
        ...(duePayload.type === "streak" && delivered ? { lastStreakSentDate: today } : {}),
      };

      settings._reminders = meta;
      row.settings = settings;
      await supabaseQuery(`student_portal_profiles?student_id=eq.${encodeURIComponent(row.student_id)}`, {
        method: "PATCH",
        body: { settings, updated_at: now.toISOString() },
      }).catch(() => undefined);

      if (sendRes.sent > 0) {
        sentCount += sendRes.sent;
        reasons.push(`${duePayload.type}:${row.student_id}`);
      }
    }

    return { checked: rows.length, sentCount, skipped, reasons };
  } finally {
    dispatchRunning = false;
  }
}
