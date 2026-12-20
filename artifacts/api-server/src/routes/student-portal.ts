import { Router, type IRouter } from "express";
import { requireAuth, requireAdmin, type AuthedRequest } from "../middlewares/auth";
import { supabaseQuery } from "../lib/supabase";
import { logger } from "../lib/logger";
import {
  VALID_DAILY_GOAL_MINUTES,
  VALID_FOCUS_TIMER_MINUTES,
  cairoDateKey,
  cairoDayIndex,
  computeDailyGoalStatus,
  getDailyGoalXp,
  getFocusTimerXp,
  normalizeGoalXpMeta,
  type DailyGoalStatus,
  type DailyGoalXpMeta,
} from "../lib/focus-goals";
import {
  applyVisitHabitUpdate,
  buildReminderClientView,
  cairoMinuteOfDay,
  dispatchDueReminders,
  getVapidConfig,
  invalidateReminderCache,
  normalizeReminderMeta,
  sendPushToSubscriptions,
} from "../lib/reminders";

const router: IRouter = Router();

const studentLocks = new Map<string, Promise<void>>();

async function withStudentPortalLock<T>(studentId: string, fn: () => Promise<T>): Promise<T> {
  const prev = studentLocks.get(studentId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  studentLocks.set(studentId, current);
  try {
    await prev;
    return await fn();
  } finally {
    release();
    if (studentLocks.get(studentId) === current) {
      studentLocks.delete(studentId);
    }
  }
}

const DEFAULT_PROFILE = (studentId: string) => ({
  student_id: studentId,
  xp: 0,
  streak: 1,
  longest_streak: 1,
  last_active_date: cairoDateKey(),
  daily_goal_minutes: 0,
  today_minutes: 0,
  weekly_minutes: [0, 0, 0, 0, 0, 0, 0],
  study_days: [0, 1, 2, 3, 4],
  reminder_enabled: false,
  reminder_time: "18:00",
  avatar_color_idx: 0,
  bio: "",
  privacy_leaderboard: true,
  privacy_level: true,
  settings: { anim: 1, fs: 16, nt: 1, na: 1, nc: 1, dark: 0 },
  claimed_challenges: [] as string[],
  earned_badges: [] as string[],
});

const DEFAULT_CHALLENGES = [
  { id: "ch-lessons-3", title: "أنجز ٣ دروس", icon: "book", target_count: 3, xp_reward: 60, metric_key: "lessons", is_active: true },
  { id: "ch-exam-80", title: "حلّ اختباراً بنتيجة ٨٠٪ أو أكثر", icon: "tg", target_count: 1, xp_reward: 80, metric_key: "exams", is_active: true },
  { id: "ch-assign-1", title: "سلّم واجباً في موعده", icon: "ck", target_count: 1, xp_reward: 50, metric_key: "assignments", is_active: true },
  { id: "ch-streak-7", title: "حافظ على سلسلة ٧ أيام", icon: "flame", target_count: 7, xp_reward: 120, metric_key: "streak", is_active: true },
  { id: "ch-focus-2", title: "أكمل جلستَي تركيز", icon: "timer", target_count: 2, xp_reward: 40, metric_key: "focus", is_active: true },
];

async function ensurePortalProfile(studentId: string) {
  try {
    const { data, error } = await supabaseQuery<any[]>(
      `student_portal_profiles?student_id=eq.${encodeURIComponent(studentId)}&limit=1`
    );
    if (!error && data?.[0]) return data[0];
    const initial = DEFAULT_PROFILE(studentId);
    const created = await supabaseQuery<any[]>("student_portal_profiles", {
      method: "POST",
      body: initial,
    });
    return created.data?.[0] ?? initial;
  } catch {
    return DEFAULT_PROFILE(studentId);
  }
}

function sanitizeProfileForClient(profile: any) {
  if (!profile || typeof profile !== "object") return profile;
  const rawSettings = profile.settings && typeof profile.settings === "object" ? { ...profile.settings } : {};
  delete rawSettings._goal_xp;
  delete rawSettings._reminders;
  return {
    ...profile,
    settings: rawSettings,
  };
}

function todayKey() {
  return cairoDateKey();
}

async function getTodayGoalLogAwardedXp(studentId: string, today: string): Promise<number> {
  const { data } = await supabaseQuery<any[]>(
    `student_activity_log?student_id=eq.${encodeURIComponent(studentId)}&icon=eq.tg&order=created_at.desc&limit=15`
  ).catch(() => ({ data: [] as any[] }));
  if (!Array.isArray(data)) return 0;
  return data.reduce((sum: number, row: any) => {
    const rowDate = row?.created_at ? cairoDateKey(new Date(row.created_at)) : "";
    if (rowDate !== today) return sum;
    return sum + Math.max(0, Math.floor(Number(row?.xp_delta) || 0));
  }, 0);
}

/**
 * تقييم ومنح نقاط خبرة الهدف اليومي بذكاء:
 * - يمنح XP الخاص بكل هدف عند تحقيقه لأول مرة في اليوم.
 * - عند ترقية الهدف في نفس اليوم، يمنح الفارق المستحق فقط دون تكرار أو ثغرات.
 * - يتحقق من السجل اليومي لضمان عدم التكرار حتى عبر عدة نسخ للخادم.
 */
async function evaluateDailyGoalXpUnlocked(
  studentId: string,
  knownProfile?: any
): Promise<{ profile: any; awardedNow: number; totalXp: number; status: DailyGoalStatus }> {
  const profile = knownProfile ?? (await ensurePortalProfile(studentId));
  const today = todayKey();
  const goalMinutes = Math.max(0, Math.floor(Number(profile.daily_goal_minutes) || 0));
  const todayMinutes =
    profile.last_active_date === today ? Math.max(0, Math.floor(Number(profile.today_minutes) || 0)) : 0;

  const rawSettings = profile.settings && typeof profile.settings === "object" ? { ...profile.settings } : {};
  const meta = normalizeGoalXpMeta(rawSettings._goal_xp, today);

  const targetXp = getDailyGoalXp(goalMinutes);
  const isGoalMet = goalMinutes > 0 && todayMinutes >= goalMinutes;

  let awardedToday = meta.awardedXp;
  let claimedMinutes = meta.claimedMinutes;
  let awardedNow = 0;
  let currentXp = Math.max(0, Math.floor(Number(profile.xp) || 0));

  if (isGoalMet && targetXp > awardedToday) {
    // تحقق إضافي من سجل النشاط اليومي لمنع أي تكرار عابر للعمليات
    const logSum = await getTodayGoalLogAwardedXp(studentId, today);
    awardedToday = Math.max(awardedToday, logSum);

    if (targetXp > awardedToday) {
      awardedNow = targetXp - awardedToday;
      const nextXp = currentXp + awardedNow;
      const nowIso = new Date().toISOString();
      const nextMeta: DailyGoalXpMeta = {
        date: today,
        awardedXp: targetXp,
        claimedMinutes: Math.max(claimedMinutes, goalMinutes),
        awardedAt: nowIso,
      };
      const nextSettings = { ...rawSettings, _goal_xp: nextMeta };

      const { error } = await supabaseQuery(
        `student_portal_profiles?student_id=eq.${encodeURIComponent(studentId)}`,
        {
          method: "PATCH",
          body: {
            xp: nextXp,
            settings: nextSettings,
            updated_at: nowIso,
          },
        }
      );

      if (!error) {
        currentXp = nextXp;
        profile.xp = nextXp;
        profile.settings = nextSettings;
        const prevAwarded = awardedToday;
        awardedToday = targetXp;
        claimedMinutes = nextMeta.claimedMinutes;

        const logTitle =
          prevAwarded === 0
            ? `حققت هدفك اليومي (${goalMinutes} دقيقة) (+${awardedNow} نقطة خبرة)`
            : `رقّيت هدفك اليومي إلى ${goalMinutes} دقيقة (+${awardedNow} نقطة خبرة إضافية)`;

        await supabaseQuery("student_activity_log", {
          method: "POST",
          body: {
            student_id: studentId,
            title: logTitle,
            icon: "tg",
            xp_delta: awardedNow,
          },
        }).catch(() => undefined);
      } else {
        awardedNow = 0;
      }
    }
  }

  const status = computeDailyGoalStatus({
    date: today,
    goalMinutes,
    todayMinutes,
    awardedXpToday: awardedToday,
    claimedMinutesToday: claimedMinutes,
  });

  return { profile, awardedNow, totalXp: currentXp, status };
}

async function evaluateDailyGoalXp(studentId: string) {
  return withStudentPortalLock(studentId, () => evaluateDailyGoalXpUnlocked(studentId));
}

/** نظرة عامة كاملة لبوابة الطالب: النقاط، السلسلة، الملاحظات، الجلسات، التحديات، لوحة الشرف، الرسائل */
router.get("/student-portal/overview", requireAuth, async (req, res): Promise<void> => {
  const auth = (req as AuthedRequest).auth!;
  const sid = auth.userId;

  const { profile, dailyGoalStatus, reminderState } = await withStudentPortalLock(sid, async () => {
    const prof = await ensurePortalProfile(sid);

    // تحديث السلسلة وتصفير دقائق اليوم عند أول دخول في يوم جديد
    const today = todayKey();
    const nowMin = cairoMinuteOfDay();
    const rawSettings = prof.settings && typeof prof.settings === "object" ? { ...prof.settings } : {};
    const currentMeta = normalizeReminderMeta(rawSettings._reminders);
    const visitEnter = applyVisitHabitUpdate(currentMeta, today, nowMin, { mode: "enter" });

    if (prof.last_active_date !== today) {
      const prev = prof.last_active_date ? new Date(prof.last_active_date + "T00:00:00Z") : null;
      const now = new Date(today + "T00:00:00Z");
      const diffDays = prev ? Math.round((now.getTime() - prev.getTime()) / 86400000) : 0;
      const nextStreak = diffDays === 1 ? (prof.streak || 0) + 1 : Math.max(1, prev ? 1 : (prof.streak || 1));
      const nextLongest = Math.max(prof.longest_streak || 1, nextStreak);
      const prevSettings = { ...rawSettings, _reminders: visitEnter.meta };
      delete prevSettings._goal_xp;
      prof.streak = nextStreak;
      prof.longest_streak = nextLongest;
      prof.today_minutes = 0;
      prof.last_active_date = today;
      prof.settings = prevSettings;
      await supabaseQuery(`student_portal_profiles?student_id=eq.${encodeURIComponent(sid)}`, {
        method: "PATCH",
        body: {
          streak: nextStreak,
          longest_streak: nextLongest,
          today_minutes: 0,
          last_active_date: today,
          settings: prevSettings,
          updated_at: new Date().toISOString(),
        },
      }).catch(() => undefined);
    } else if (visitEnter.changed) {
      // تسجيل أول دخول لليوم في سجل العادات (مرة واحدة فقط في اليوم لتوفير البيانات)
      const nextSettings = { ...rawSettings, _reminders: visitEnter.meta };
      prof.settings = nextSettings;
      await supabaseQuery(`student_portal_profiles?student_id=eq.${encodeURIComponent(sid)}`, {
        method: "PATCH",
        body: { settings: nextSettings, updated_at: new Date().toISOString() },
      }).catch(() => undefined);
    }

    const goalEval = await evaluateDailyGoalXpUnlocked(sid, prof);
    return {
      profile: sanitizeProfileForClient(goalEval.profile),
      dailyGoalStatus: goalEval.status,
      reminderState: buildReminderClientView(goalEval.profile?.settings?._reminders, today),
    };
  });

  const [notesRes, focusRes, activityRes, messagesRes, challengesRes, classmatesRes, allPortalRes, lessonsRes, examsRes, assignRes, allAssignRes, allNbRes, allLessonsRes] =
    await Promise.all([
      supabaseQuery<any[]>(`student_quick_notes?student_id=eq.${encodeURIComponent(sid)}&order=created_at.desc&limit=50`).catch(() => ({ data: [] })),
      supabaseQuery<any[]>(`student_focus_sessions?student_id=eq.${encodeURIComponent(sid)}&order=started_at.desc&limit=200`).catch(() => ({ data: [] })),
      supabaseQuery<any[]>(`student_activity_log?student_id=eq.${encodeURIComponent(sid)}&order=created_at.desc&limit=30`).catch(() => ({ data: [] })),
      supabaseQuery<any[]>(`student_messages?student_id=eq.${encodeURIComponent(sid)}&order=created_at.desc&limit=20`).catch(() => ({ data: [] })),
      supabaseQuery<any[]>(`weekly_challenges?is_active=eq.true&order=created_at.asc`).catch(() => ({ data: [] })),
      supabaseQuery<any[]>(`profiles?role=eq.student&grade=eq.${encodeURIComponent(auth.grade || "الصف العاشر")}&select=id,full_name&limit=30`).catch(() => ({ data: [] })),
      supabaseQuery<any[]>(`student_portal_profiles?select=student_id,xp,privacy_leaderboard&limit=100`).catch(() => ({ data: [] })),
      supabaseQuery<any[]>(`lesson_progress?user_id=eq.${encodeURIComponent(sid)}&select=lesson_id,completed,completed_at`).catch(() => ({ data: [] })),
      supabaseQuery<any[]>(`assessment_attempts?user_id=eq.${encodeURIComponent(sid)}&select=score,total`).catch(() => ({ data: [] })),
      supabaseQuery<any[]>(`assignment_submissions?user_id=eq.${encodeURIComponent(sid)}&select=id`).catch(() => ({ data: [] })),
      supabaseQuery<any[]>(`assignment_submissions?select=user_id,score&limit=5000`).catch(() => ({ data: [] })),
      supabaseQuery<any[]>(`notebook_submissions?select=user_id,score,status&limit=5000`).catch(() => ({ data: [] })),
      supabaseQuery<any[]>(`lesson_progress?select=user_id,completed,completed_at&limit=5000`).catch(() => ({ data: [] })),
    ]);

  const completedLessonsCount = Array.isArray(lessonsRes.data)
    ? lessonsRes.data.filter((l: any) => l.completed === true || Boolean(l.completed_at)).length
    : 0;
  const focusSessions = Array.isArray(focusRes.data) ? focusRes.data : [];
  const completedFocusSessions = focusSessions.filter((session: any) => session.status === "completed");
  const activeFocusSession = focusSessions.find((session: any) => session.status === "running" || session.status === "paused") ?? null;
  const examSubs = Array.isArray(examsRes.data) ? examsRes.data : [];
  const highExamsCount = examSubs.filter((e: any) => e.total > 0 && (e.score / e.total) * 100 >= 80).length;
  const examAvg = examSubs.length
    ? Math.round(
        examSubs.reduce((acc: number, e: any) => acc + (e.total > 0 ? (e.score / e.total) * 100 : 0), 0) / examSubs.length
      )
    : 0;
  const assignCount = Array.isArray(assignRes.data) ? assignRes.data.length : 0;

  // حساب تقدم التحديات
  const rawChallenges = Array.isArray(challengesRes.data) && challengesRes.data.length ? challengesRes.data : DEFAULT_CHALLENGES;
  const metricValues: Record<string, number> = {
    lessons: completedLessonsCount,
    exams: highExamsCount,
    assignments: assignCount,
    streak: profile.streak || 1,
    focus: completedFocusSessions.length,
    notes: Array.isArray(notesRes.data) ? notesRes.data.length : 0,
  };
  const challenges = rawChallenges.map((c: any) => ({
    ...c,
    current_count: metricValues[c.metric_key] ?? 0,
    claimed: Array.isArray(profile.claimed_challenges) && profile.claimed_challenges.includes(c.id),
  }));

  // لوحة الشرف الحقيقية للصف
  const xpMap = new Map<string, { xp: number; show: boolean }>();
  if (Array.isArray(allPortalRes.data)) {
    for (const row of allPortalRes.data) {
      xpMap.set(row.student_id, { xp: row.xp ?? 0, show: row.privacy_leaderboard !== false });
    }
  }

  // احتساب نقاط لوحة الشرف أساساً من الواجبات ودفتري، وبنسبة قليلة جداً من الوحدات/الدروس
  const honorAssignMap = new Map<string, { count: number; pts: number }>();
  for (const row of Array.isArray(allAssignRes.data) ? allAssignRes.data : []) {
    const uid = String(row.user_id || "");
    if (!uid) continue;
    const prev = honorAssignMap.get(uid) || { count: 0, pts: 0 };
    const bonus = row.score != null ? Math.max(0, Math.round(Number(row.score) || 0)) * 5 : 0;
    honorAssignMap.set(uid, { count: prev.count + 1, pts: prev.pts + 120 + bonus });
  }
  const honorNbMap = new Map<string, { count: number; pts: number }>();
  for (const row of Array.isArray(allNbRes.data) ? allNbRes.data : []) {
    const uid = String(row.user_id || "");
    if (!uid) continue;
    const prev = honorNbMap.get(uid) || { count: 0, pts: 0 };
    const bonus = row.score != null ? Math.max(0, Math.round(Number(row.score) || 0)) * 5 : 0;
    honorNbMap.set(uid, { count: prev.count + 1, pts: prev.pts + 100 + bonus });
  }
  const honorLessonMap = new Map<string, { count: number; pts: number }>();
  for (const row of Array.isArray(allLessonsRes.data) ? allLessonsRes.data : []) {
    if (!(row.completed === true || Boolean(row.completed_at))) continue;
    const uid = String(row.user_id || "");
    if (!uid) continue;
    const prev = honorLessonMap.get(uid) || { count: 0, pts: 0 };
    honorLessonMap.set(uid, { count: prev.count + 1, pts: prev.pts + 8 });
  }

  const classmates = Array.isArray(classmatesRes.data) ? classmatesRes.data : [];
  const leaderboard = classmates
    .map((st: any) => {
      const entry = xpMap.get(st.id);
      if (entry && !entry.show && st.id !== sid) return null;
      const a = honorAssignMap.get(st.id) || { count: 0, pts: 0 };
      const n = honorNbMap.get(st.id) || { count: 0, pts: 0 };
      const l = honorLessonMap.get(st.id) || { count: 0, pts: 0 };
      const honorXp = a.pts + n.pts + l.pts;
      return {
        id: st.id,
        name: st.full_name || "طالب",
        xp: honorXp,
        assignCount: a.count,
        notebookCount: n.count,
        lessonsCount: l.count,
        isMe: st.id === sid,
      };
    })
    .filter(Boolean)
    .sort((a: any, b: any) => b.xp - a.xp)
    .slice(0, 8);

  res.json({
    profile,
    dailyGoalStatus,
    reminderState,
    vapidPublicKey: getVapidConfig().publicKey || null,
    notes: Array.isArray(notesRes.data) ? notesRes.data : [],
    focusSessions,
    activeFocusSession,
    activityLog: Array.isArray(activityRes.data) ? activityRes.data : [],
    messages: Array.isArray(messagesRes.data) ? messagesRes.data : [],
    challenges,
    leaderboard,
    metrics: {
      completedLessonsCount,
      examAvg,
      highExamsCount,
      assignCount,
      focusCount: completedFocusSessions.length,
    },
  });
});

/** تحديث ملف بوابة الطالب (الهدف اليومي، التذكير، النبذة، لون الصورة، الإعدادات، الخصوصية) */
router.patch("/student-portal/profile", requireAuth, async (req, res): Promise<void> => {
  const sid = (req as AuthedRequest).auth!.userId;
  const b = (req.body ?? {}) as Record<string, any>;

  const result = await withStudentPortalLock(sid, async () => {
    const existing = await ensurePortalProfile(sid);
    const existingSettings =
      existing.settings && typeof existing.settings === "object" ? { ...existing.settings } : {};
    let nextRemindersMeta = normalizeReminderMeta(existingSettings._reminders);
    let remindersMetaDirty = false;
    let reminderScheduleChanged = false;

    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (
      typeof b.daily_goal_minutes === "number" &&
      (VALID_DAILY_GOAL_MINUTES as readonly number[]).includes(b.daily_goal_minutes)
    ) {
      patch.daily_goal_minutes = b.daily_goal_minutes;
    }
    if (Array.isArray(b.study_days)) {
      patch.study_days = b.study_days;
      reminderScheduleChanged = true;
    }
    if (typeof b.reminder_enabled === "boolean") {
      patch.reminder_enabled = b.reminder_enabled;
      reminderScheduleChanged = true;
    }
    if (typeof b.reminder_time === "string") {
      patch.reminder_time = b.reminder_time.slice(0, 10);
      reminderScheduleChanged = true;
    }
    if (typeof b.avatar_color_idx === "number") patch.avatar_color_idx = b.avatar_color_idx;
    if (typeof b.bio === "string") patch.bio = b.bio.slice(0, 140);
    if (typeof b.privacy_leaderboard === "boolean") patch.privacy_leaderboard = b.privacy_leaderboard;
    if (typeof b.privacy_level === "boolean") patch.privacy_level = b.privacy_level;

    if (b.reminderPrefs && typeof b.reminderPrefs === "object") {
      const rp = b.reminderPrefs as Record<string, any>;
      if (typeof rp.smartHabitEnabled === "boolean") nextRemindersMeta.smartHabitEnabled = rp.smartHabitEnabled;
      if (typeof rp.skipIfGoalMet === "boolean") nextRemindersMeta.skipIfGoalMet = rp.skipIfGoalMet;
      if (typeof rp.streakGuardEnabled === "boolean") nextRemindersMeta.streakGuardEnabled = rp.streakGuardEnabled;
      if (typeof rp.soundEnabled === "boolean") nextRemindersMeta.soundEnabled = rp.soundEnabled;
      if (typeof rp.quietStart === "string") nextRemindersMeta.quietStart = rp.quietStart.slice(0, 5);
      if (typeof rp.quietEnd === "string") nextRemindersMeta.quietEnd = rp.quietEnd.slice(0, 5);
      remindersMetaDirty = true;
      reminderScheduleChanged = true;
    }

    if (b.settings && typeof b.settings === "object" || remindersMetaDirty) {
      const baseSettings = b.settings && typeof b.settings === "object" ? { ...b.settings } : { ...existingSettings };
      delete baseSettings._goal_xp;
      delete baseSettings._reminders;
      patch.settings = {
        ...baseSettings,
        ...(existingSettings._goal_xp ? { _goal_xp: existingSettings._goal_xp } : {}),
        _reminders: nextRemindersMeta,
      };
    }

    let savedProfile: any = null;
    const { data, error } = await supabaseQuery<any[]>(
      `student_portal_profiles?student_id=eq.${encodeURIComponent(sid)}`,
      { method: "PATCH", headers: { Prefer: "return=representation" }, body: patch }
    );
    if (error) {
      logger.error({ error, studentId: sid }, "Failed to update student_portal_profiles");
      return { status: 503 as const, body: { error: "تعذر حفظ إعداد الهدف في قاعدة البيانات.", detail: String(error) } };
    }
    if (!data?.[0]) {
      const { data: inserted, error: insertError } = await supabaseQuery<any[]>(
        "student_portal_profiles?on_conflict=student_id",
        {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=representation" },
          body: { ...DEFAULT_PROFILE(sid), ...patch },
        }
      );
      if (insertError || !inserted?.[0]) {
        logger.error({ error: insertError || "profile_upsert_returned_no_row", studentId: sid }, "Failed to create student portal profile for update");
        return {
          status: 503 as const,
          body: { error: "لم يتم حفظ الهدف في ملف الطالب.", detail: String(insertError || "لم تُرجع قاعدة البيانات الملف بعد الحفظ.") },
        };
      }
      savedProfile = inserted[0];
    } else {
      savedProfile = data[0];
    }

    if (reminderScheduleChanged) invalidateReminderCache();

    const goalEval = await evaluateDailyGoalXpUnlocked(sid, savedProfile);
    const today = todayKey();
    return {
      status: 200 as const,
      body: {
        ok: true,
        profile: sanitizeProfileForClient(goalEval.profile),
        goalXpEarned: goalEval.awardedNow,
        totalXp: goalEval.totalXp,
        dailyGoalStatus: goalEval.status,
        reminderState: buildReminderClientView(goalEval.profile?.settings?._reminders, today),
      },
    };
  });

  res.status(result.status).json(result.body);
});

/** حفظ مجموع وجود الطالب في تبويب ظاهر، مع تحديث وقت الخروج/النشاط بأقل استهلاك للبيانات. */
router.post("/student-portal/focus/site-time", requireAuth, async (req, res): Promise<void> => {
  const sid = (req as AuthedRequest).auth!.userId;
  const trackerId = String(req.body?.trackerId || "");
  const totalSeconds = Math.floor(Number(req.body?.totalSeconds));
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(trackerId) || !Number.isFinite(totalSeconds) || totalSeconds < 0) {
    res.status(400).json({ error: "بيانات وقت الموقع غير صحيحة." });
    return;
  }

  const result = await withStudentPortalLock(sid, async () => {
    const prof = await ensurePortalProfile(sid);
    const { data, error } = await supabaseQuery<any>("rpc/track_student_site_focus", {
      method: "POST",
      body: { p_student_id: sid, p_tracker_id: trackerId, p_total_seconds: Math.min(totalSeconds, 86400) },
    });
    if (error || !data?.ok) {
      logger.error({ error, studentId: sid, trackerId }, "Failed to persist active student site time");
      return {
        status: 503 as const,
        body: { error: "تعذر حفظ دقائق وجودك في الموقع.", detail: String(error || "لم تُرجع قاعدة البيانات نتيجة الحفظ.") },
      };
    }

    // تحديث وقت الخروج/النشاط فقط إذا مرّ >= 10 دقائق لتقليل الكتابات في الخطة المجانية
    const today = todayKey();
    const rawSettings = prof.settings && typeof prof.settings === "object" ? { ...prof.settings } : {};
    const habitUpdate = applyVisitHabitUpdate(
      normalizeReminderMeta(rawSettings._reminders),
      today,
      cairoMinuteOfDay(),
      { mode: "exit", minDeltaMinutes: 10 }
    );
    if (habitUpdate.changed) {
      const nextSettings = { ...rawSettings, _reminders: habitUpdate.meta };
      await supabaseQuery(`student_portal_profiles?student_id=eq.${encodeURIComponent(sid)}`, {
        method: "PATCH",
        body: { settings: nextSettings, updated_at: new Date().toISOString() },
      }).catch(() => undefined);
    }

    const goalEval = await evaluateDailyGoalXpUnlocked(sid);
    return {
      status: 200 as const,
      body: {
        ...data,
        goalXpEarned: goalEval.awardedNow,
        totalXp: goalEval.totalXp,
        goalCompleted: Boolean(data.goalCompleted) || goalEval.awardedNow > 0,
        dailyGoalStatus: goalEval.status,
      },
    };
  });

  res.status(result.status).json(result.body);
});

/** ربط اشتراك Web Push للجهاز الحالي (يسمح بإرسال الإشعارات حتى بعد إغلاق الموقع) */
router.post("/student-portal/reminders/push-subscribe", requireAuth, async (req, res): Promise<void> => {
  const sid = (req as AuthedRequest).auth!.userId;
  const sub = req.body?.subscription as Record<string, any> | undefined;
  const endpoint = String(sub?.endpoint || "");
  const p256dh = String(sub?.keys?.p256dh || "");
  const authKey = String(sub?.keys?.auth || "");
  const ua = String(req.body?.ua || "").slice(0, 40);

  if (!endpoint.startsWith("https://") || !p256dh || !authKey) {
    res.status(400).json({ error: "بيانات اشتراك الإشعارات غير صالحة." });
    return;
  }

  const result = await withStudentPortalLock(sid, async () => {
    const prof = await ensurePortalProfile(sid);
    const rawSettings = prof.settings && typeof prof.settings === "object" ? { ...prof.settings } : {};
    const meta = normalizeReminderMeta(rawSettings._reminders);
    const filtered = meta.pushSubs.filter((s) => s.ep !== endpoint);
    filtered.push({ ep: endpoint, k: { p256dh, auth: authKey }, ua: ua || undefined, at: new Date().toISOString() });
    meta.pushSubs = filtered.slice(-3);

    const nextSettings = { ...rawSettings, _reminders: meta };
    const { error } = await supabaseQuery(`student_portal_profiles?student_id=eq.${encodeURIComponent(sid)}`, {
      method: "PATCH",
      body: { settings: nextSettings, updated_at: new Date().toISOString() },
    });
    if (error) {
      return { status: 503 as const, body: { error: "تعذر حفظ اشتراك الجهاز." } };
    }
    invalidateReminderCache();
    return { status: 200 as const, body: { ok: true, reminderState: buildReminderClientView(meta) } };
  });

  res.status(result.status).json(result.body);
});

/** إلغاء ربط اشتراك الجهاز */
router.post("/student-portal/reminders/push-unsubscribe", requireAuth, async (req, res): Promise<void> => {
  const sid = (req as AuthedRequest).auth!.userId;
  const endpoint = String(req.body?.endpoint || "");

  const result = await withStudentPortalLock(sid, async () => {
    const prof = await ensurePortalProfile(sid);
    const rawSettings = prof.settings && typeof prof.settings === "object" ? { ...prof.settings } : {};
    const meta = normalizeReminderMeta(rawSettings._reminders);
    meta.pushSubs = endpoint ? meta.pushSubs.filter((s) => s.ep !== endpoint) : [];

    const nextSettings = { ...rawSettings, _reminders: meta };
    await supabaseQuery(`student_portal_profiles?student_id=eq.${encodeURIComponent(sid)}`, {
      method: "PATCH",
      body: { settings: nextSettings, updated_at: new Date().toISOString() },
    }).catch(() => undefined);
    invalidateReminderCache();
    return { status: 200 as const, body: { ok: true, reminderState: buildReminderClientView(meta) } };
  });

  res.status(result.status).json(result.body);
});

/** إرسال إشعار تجريبي فوري عبر Web Push */
router.post("/student-portal/reminders/test", requireAuth, async (req, res): Promise<void> => {
  const sid = (req as AuthedRequest).auth!.userId;
  const vapid = getVapidConfig();

  const result = await withStudentPortalLock(sid, async () => {
    const prof = await ensurePortalProfile(sid);
    const rawSettings = prof.settings && typeof prof.settings === "object" ? { ...prof.settings } : {};
    const meta = normalizeReminderMeta(rawSettings._reminders);

    if (!vapid.configured) {
      return {
        status: 200 as const,
        body: { ok: false, reason: "vapid_not_configured", sent: 0, reminderState: buildReminderClientView(meta) },
      };
    }
    if (!meta.pushSubs.length) {
      return {
        status: 200 as const,
        body: { ok: false, reason: "no_push_subscription", sent: 0, reminderState: buildReminderClientView(meta) },
      };
    }

    const sendRes = await sendPushToSubscriptions(meta.pushSubs, {
      title: "تجربة تذكير أرض اللغة 🔔",
      body: "رائع! نظام الإشعارات الذكي يعمل وسيذكّرك في الموعد المحدد حتى خارج الموقع.",
      tag: `ard-test-${Date.now()}`,
      url: "/student/profile?tab=goals",
    });

    meta.pushSubs = sendRes.activeSubs;
    meta.recentDeliveries = [
      ...meta.recentDeliveries,
      {
        t: "test" as const,
        title: "تجربة تذكير فورية",
        at: new Date().toISOString(),
        ok: sendRes.sent > 0,
      },
    ].slice(-8);

    const nextSettings = { ...rawSettings, _reminders: meta };
    await supabaseQuery(`student_portal_profiles?student_id=eq.${encodeURIComponent(sid)}`, {
      method: "PATCH",
      body: { settings: nextSettings, updated_at: new Date().toISOString() },
    }).catch(() => undefined);

    return {
      status: 200 as const,
      body: {
        ok: sendRes.sent > 0,
        sent: sendRes.sent,
        failed: sendRes.failed,
        reminderState: buildReminderClientView(meta),
      },
    };
  });

  res.status(result.status).json(result.body);
});

/** تسجيل إرسال التذكير من المتصفح عند فتح التبويب لمنع التكرار عبر Web Push */
router.post("/student-portal/reminders/mark-fired", requireAuth, async (req, res): Promise<void> => {
  const sid = (req as AuthedRequest).auth!.userId;
  const type = req.body?.type === "habit" || req.body?.type === "streak" ? req.body.type : "scheduled";
  const title = String(req.body?.title || "موعد دراستك في أرض اللغة").slice(0, 80);

  const reminderState = await withStudentPortalLock(sid, async () => {
    const prof = await ensurePortalProfile(sid);
    const today = todayKey();
    const rawSettings = prof.settings && typeof prof.settings === "object" ? { ...prof.settings } : {};
    const meta = normalizeReminderMeta(rawSettings._reminders);

    if (type === "scheduled" && meta.lastScheduledSentDate === today) return buildReminderClientView(meta, today);
    if (type === "habit" && meta.lastHabitSentDate === today) return buildReminderClientView(meta, today);
    if (type === "streak" && meta.lastStreakSentDate === today) return buildReminderClientView(meta, today);

    if (type === "scheduled") meta.lastScheduledSentDate = today;
    if (type === "habit") meta.lastHabitSentDate = today;
    if (type === "streak") meta.lastStreakSentDate = today;

    meta.recentDeliveries = [
      ...meta.recentDeliveries,
      { t: type, title, at: new Date().toISOString(), ok: true },
    ].slice(-8);

    const nextSettings = { ...rawSettings, _reminders: meta };
    await supabaseQuery(`student_portal_profiles?student_id=eq.${encodeURIComponent(sid)}`, {
      method: "PATCH",
      body: { settings: nextSettings, updated_at: new Date().toISOString() },
    }).catch(() => undefined);
    invalidateReminderCache();
    return buildReminderClientView(meta, today);
  });

  res.json({ ok: true, reminderState });
});

/** تسجيل خروج سريع عند إغلاق الصفحة (sendBeacon) فقط إذا مضى وقت كافٍ */
router.post("/student-portal/reminders/visit-exit", requireAuth, async (req, res): Promise<void> => {
  const sid = (req as AuthedRequest).auth!.userId;
  await withStudentPortalLock(sid, async () => {
    const prof = await ensurePortalProfile(sid);
    const today = todayKey();
    const rawSettings = prof.settings && typeof prof.settings === "object" ? { ...prof.settings } : {};
    const habitUpdate = applyVisitHabitUpdate(
      normalizeReminderMeta(rawSettings._reminders),
      today,
      cairoMinuteOfDay(),
      { mode: "exit", minDeltaMinutes: 5 }
    );
    if (habitUpdate.changed) {
      const nextSettings = { ...rawSettings, _reminders: habitUpdate.meta };
      await supabaseQuery(`student_portal_profiles?student_id=eq.${encodeURIComponent(sid)}`, {
        method: "PATCH",
        body: { settings: nextSettings, updated_at: new Date().toISOString() },
      }).catch(() => undefined);
    }
  });
  res.json({ ok: true });
});

/** مسار Cron / مجدول لإرسال التذكيرات المستحقة لجميع الطلاب المشتركين */
const handleReminderDispatch = async (req: any, res: any) => {
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  const isVercelCron = Boolean(req.headers["x-vercel-cron"]);
  const providedSecret = String(
    req.headers["x-cron-secret"] ||
      req.query?.secret ||
      (String(req.headers.authorization || "").startsWith("Bearer ")
        ? String(req.headers.authorization).slice(7)
        : "")
  ).trim();

  if (!isVercelCron && (!cronSecret || providedSecret !== cronSecret)) {
    res.status(401).json({ error: "غير مصرح بتشغيل مجدول الإشعارات." });
    return;
  }

  const report = await dispatchDueReminders({ forceRefresh: true });
  res.json({ ok: true, ...report });
};
router.get("/student-portal/reminders/dispatch", handleReminderDispatch);
router.post("/student-portal/reminders/dispatch", handleReminderDispatch);

/** بدء جلسة محفوظة؛ طلب واحد عند البدء، ولا توجد كتابات كل ثانية. */
router.post("/student-portal/focus/start", requireAuth, async (req, res): Promise<void> => {
  const sid = (req as AuthedRequest).auth!.userId;
  const plannedMinutes = Number(req.body?.plannedMinutes);
  if (!(VALID_FOCUS_TIMER_MINUTES as readonly number[]).includes(plannedMinutes)) {
    res.status(400).json({ error: "اختر مدة جلسة صحيحة." });
    return;
  }
  await ensurePortalProfile(sid);
  const activeResult = await supabaseQuery<any[]>(
    `student_focus_sessions?student_id=eq.${encodeURIComponent(sid)}&status=in.(running,paused)&order=started_at.desc&limit=1`,
  );
  if (activeResult.error) {
    logger.error({ error: activeResult.error, studentId: sid }, "Failed to check active focus session");
    res.status(503).json({ error: "تعذر التحقق من جلسات التركيز في قاعدة البيانات.", detail: String(activeResult.error) });
    return;
  }
  if (activeResult.data?.[0]) {
    res.json({ ok: true, session: activeResult.data[0], resumedExisting: true });
    return;
  }
  const now = new Date().toISOString();
  const { data, error } = await supabaseQuery<any[]>("student_focus_sessions", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: {
      student_id: sid,
      duration_minutes: plannedMinutes,
      planned_minutes: plannedMinutes,
      active_seconds: 0,
      xp_earned: 0,
      status: "running",
      started_at: now,
      segment_started_at: now,
      ended_at: null,
      completed_at: null,
    },
  });
  if (error || !data?.[0]) {
    logger.error({ error }, "Failed to start student focus session");
    res.status(503).json({ error: "تعذر حفظ جلسة التركيز في قاعدة البيانات.", detail: error ? String(error) : "لم تُرجع قاعدة البيانات الجلسة الجديدة." });
    return;
  }
  res.json({ ok: true, session: data[0], resumedExisting: false });
});

router.post("/student-portal/focus/:id/pause", requireAuth, async (req, res): Promise<void> => {
  const sid = (req as AuthedRequest).auth!.userId;
  const { data: rows } = await supabaseQuery<any[]>(
    `student_focus_sessions?id=eq.${encodeURIComponent(String(req.params.id || ""))}&student_id=eq.${encodeURIComponent(sid)}&status=eq.running&limit=1`,
  );
  const session = rows?.[0];
  if (!session) {
    res.status(409).json({ error: "الجلسة غير نشطة أو سبق إيقافها." });
    return;
  }
  const now = new Date();
  const segmentStart = Date.parse(session.segment_started_at || "");
  const activeSeconds = Math.max(0, Number(session.active_seconds || 0) + (Number.isFinite(segmentStart) ? Math.floor((now.getTime() - segmentStart) / 1000) : 0));
  const { error } = await supabaseQuery(
    `student_focus_sessions?id=eq.${encodeURIComponent(String(req.params.id || ""))}&student_id=eq.${encodeURIComponent(sid)}&status=eq.running`,
    { method: "PATCH", body: { status: "paused", active_seconds: activeSeconds, segment_started_at: null } },
  );
  if (error) {
    res.status(503).json({ error: "تعذر حفظ إيقاف المؤقت." });
    return;
  }
  res.json({ ok: true, activeSeconds, plannedMinutes: session.planned_minutes });
});

router.post("/student-portal/focus/:id/resume", requireAuth, async (req, res): Promise<void> => {
  const sid = (req as AuthedRequest).auth!.userId;
  const { data: rows } = await supabaseQuery<any[]>(
    `student_focus_sessions?id=eq.${encodeURIComponent(String(req.params.id || ""))}&student_id=eq.${encodeURIComponent(sid)}&status=eq.paused&limit=1`,
  );
  if (!rows?.[0]) {
    res.status(409).json({ error: "لا توجد جلسة متوقفة لمتابعتها." });
    return;
  }
  const now = new Date().toISOString();
  const { error } = await supabaseQuery(
    `student_focus_sessions?id=eq.${encodeURIComponent(String(req.params.id || ""))}&student_id=eq.${encodeURIComponent(sid)}&status=eq.paused`,
    { method: "PATCH", body: { status: "running", segment_started_at: now } },
  );
  if (error) {
    res.status(503).json({ error: "تعذر متابعة المؤقت." });
    return;
  }
  res.json({ ok: true, segmentStartedAt: now, activeSeconds: Number(rows[0].active_seconds || 0), plannedMinutes: rows[0].planned_minutes });
});

router.post("/student-portal/focus/:id/cancel", requireAuth, async (req, res): Promise<void> => {
  const sid = (req as AuthedRequest).auth!.userId;
  const sessionId = String(req.params.id || "");

  const result = await withStudentPortalLock(sid, async () => {
    const { data: rows } = await supabaseQuery<any[]>(
      `student_focus_sessions?id=eq.${encodeURIComponent(sessionId)}&student_id=eq.${encodeURIComponent(sid)}&status=in.(running,paused)&limit=1`,
    );
    const session = rows?.[0];
    if (!session) {
      return { status: 200 as const, body: { ok: true, alreadyClosed: true } };
    }
    const now = new Date();
    const segmentStart = Date.parse(session.segment_started_at || "");
    const plannedCap = Math.max(0, Number(session.planned_minutes || 0) * 60);
    const rawActiveSeconds = Math.max(
      0,
      Number(session.active_seconds || 0) +
        (session.status === "running" && Number.isFinite(segmentStart)
          ? Math.floor((now.getTime() - segmentStart) / 1000)
          : 0)
    );
    const activeSeconds = plannedCap > 0 ? Math.min(plannedCap, rawActiveSeconds) : rawActiveSeconds;

    const { data: patchedRows, error } = await supabaseQuery<any[]>(
      `student_focus_sessions?id=eq.${encodeURIComponent(sessionId)}&student_id=eq.${encodeURIComponent(sid)}&status=in.(running,paused)`,
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: { status: "cancelled", active_seconds: activeSeconds, segment_started_at: null, ended_at: now.toISOString() },
      },
    );
    if (error) {
      return { status: 503 as const, body: { error: "تعذر حفظ الجلسة الملغاة." } };
    }
    if (!patchedRows?.[0]) {
      return { status: 200 as const, body: { ok: true, alreadyClosed: true } };
    }

    // احتساب الدقائق الفعلية المقضية أثناء المؤقت في الهدف اليومي (بدون نقاط إكمال الجلسة)
    const creditedMinutes = Math.floor(activeSeconds / 60);
    if (creditedMinutes < 1) {
      return { status: 200 as const, body: { ok: true, activeSeconds, creditedMinutes: 0 } };
    }

    const prof = await ensurePortalProfile(sid);
    const today = todayKey();
    const dayIdx = cairoDayIndex();
    const todayBefore = prof.last_active_date === today ? Math.max(0, Number(prof.today_minutes || 0)) : 0;
    const todayAfter = todayBefore + creditedMinutes;
    const week = Array.isArray(prof.weekly_minutes) && prof.weekly_minutes.length === 7
      ? [...prof.weekly_minutes]
      : [0, 0, 0, 0, 0, 0, 0];
    week[dayIdx] = Math.max(0, Number(week[dayIdx] || 0)) + creditedMinutes;

    await supabaseQuery(`student_portal_profiles?student_id=eq.${encodeURIComponent(sid)}`, {
      method: "PATCH",
      body: {
        today_minutes: todayAfter,
        weekly_minutes: week,
        last_active_date: today,
        updated_at: now.toISOString(),
      },
    }).catch(() => undefined);

    prof.today_minutes = todayAfter;
    prof.weekly_minutes = week;
    prof.last_active_date = today;
    const goalEval = await evaluateDailyGoalXpUnlocked(sid, prof);

    return {
      status: 200 as const,
      body: {
        ok: true,
        activeSeconds,
        creditedMinutes,
        todayMinutes: todayAfter,
        goalXpEarned: goalEval.awardedNow,
        totalXp: goalEval.totalXp,
        dailyGoalStatus: goalEval.status,
      },
    };
  });

  res.status(result.status).json(result.body);
});

/** إكمال ذري وموثوق من قاعدة البيانات؛ يسجل الدقائق والنقاط الموزونة ومكافأة الهدف اليومي. */
router.post("/student-portal/focus/:id/complete", requireAuth, async (req, res): Promise<void> => {
  const sid = (req as AuthedRequest).auth!.userId;
  const sessionId = String(req.params.id || "");

  const result = await withStudentPortalLock(sid, async () => {
    const { data: rows } = await supabaseQuery<any[]>(
      `student_focus_sessions?id=eq.${encodeURIComponent(sessionId)}&student_id=eq.${encodeURIComponent(sid)}&limit=1`,
    );
    const session = rows?.[0];
    if (!session) {
      return { status: 404 as const, body: { error: "جلسة التركيز غير موجودة." } };
    }
    if (session.status !== "completed") {
      const start = session.status === "running" ? Date.parse(session.segment_started_at || "") : 0;
      const activeSeconds = Math.max(0, Number(session.active_seconds || 0) + (Number.isFinite(start) && start > 0 ? Math.floor((Date.now() - start) / 1000) : 0));
      const requiredSeconds = Number(session.planned_minutes || 0) * 60;
      if (session.status !== "running" || activeSeconds < requiredSeconds - 5) {
        return { status: 409 as const, body: { error: "لم تكتمل مدة الجلسة بعد.", remainingSeconds: Math.max(1, requiredSeconds - activeSeconds) } };
      }
    }

    const { data, error } = await supabaseQuery<any>("rpc/complete_student_focus_session", {
      method: "POST",
      body: { p_student_id: sid, p_session_id: sessionId },
    });
    if (error || !data) {
      logger.error({ error, studentId: sid, sessionId }, "Failed to complete focus session");
      return { status: 503 as const, body: { error: "تعذر حفظ الجلسة المكتملة." } };
    }

    const durationMinutes = Number(data.durationMinutes || session.planned_minutes || session.duration_minutes || 25);
    const expectedFocusXp = getFocusTimerXp(durationMinutes);

    if (!data.alreadyCompleted) {
      const rpcXp = Number(data.xpEarned || 0);
      if (expectedFocusXp > rpcXp) {
        const focusBonus = expectedFocusXp - rpcXp;
        const prof = await ensurePortalProfile(sid);
        const nextXp = Math.max(0, Number(prof.xp || 0)) + focusBonus;
        await Promise.all([
          supabaseQuery(`student_portal_profiles?student_id=eq.${encodeURIComponent(sid)}`, {
            method: "PATCH",
            body: { xp: nextXp, updated_at: new Date().toISOString() },
          }).catch(() => undefined),
          supabaseQuery(`student_focus_sessions?id=eq.${encodeURIComponent(sessionId)}&student_id=eq.${encodeURIComponent(sid)}`, {
            method: "PATCH",
            body: { xp_earned: expectedFocusXp },
          }).catch(() => undefined),
          supabaseQuery<any[]>(
            `student_activity_log?student_id=eq.${encodeURIComponent(sid)}&icon=eq.timer&order=created_at.desc&limit=1`
          )
            .then(({ data: logs }) => {
              if (logs?.[0]?.id) {
                return supabaseQuery(`student_activity_log?id=eq.${encodeURIComponent(logs[0].id)}`, {
                  method: "PATCH",
                  body: {
                    title: `أكملت ${durationMinutes} دقيقة تركيز (+${expectedFocusXp} نقطة)`,
                    xp_delta: expectedFocusXp,
                  },
                });
              }
              return undefined;
            })
            .catch(() => undefined),
        ]);
      }
    }

    const goalEval = await evaluateDailyGoalXpUnlocked(sid);
    return {
      status: 200 as const,
      body: {
        ...data,
        xpEarned: data.alreadyCompleted ? Number(session.xp_earned || expectedFocusXp) : expectedFocusXp,
        goalXpEarned: goalEval.awardedNow,
        totalXp: goalEval.totalXp,
        goalCompleted: Boolean(data.goalCompleted) || goalEval.awardedNow > 0,
        dailyGoalStatus: goalEval.status,
      },
    };
  });

  res.status(result.status).json(result.body);
});

/** استلام مكافأة تحدٍ مكتمل */
router.post("/student-portal/challenges/:id/claim", requireAuth, async (req, res): Promise<void> => {
  const sid = (req as AuthedRequest).auth!.userId;
  const chId = String(req.params.id ?? "");

  const result = await withStudentPortalLock(sid, async () => {
    const profile = await ensurePortalProfile(sid);
    const claimed = Array.isArray(profile.claimed_challenges) ? [...profile.claimed_challenges] : [];
    if (claimed.includes(chId)) {
      return { status: 400 as const, body: { error: "تم استلام مكافأة هذا التحدي مسبقاً." } };
    }

    const { data: chRows } = await supabaseQuery<any[]>(`weekly_challenges?id=eq.${encodeURIComponent(chId)}&limit=1`).catch(() => ({ data: [] }));
    const ch = chRows?.[0] ?? DEFAULT_CHALLENGES.find((x) => x.id === chId);
    if (!ch) {
      return { status: 404 as const, body: { error: "التحدي غير موجود." } };
    }

    claimed.push(chId);
    const nextXp = (profile.xp ?? 0) + (ch.xp_reward ?? 50);

    await Promise.all([
      supabaseQuery(`student_portal_profiles?student_id=eq.${encodeURIComponent(sid)}`, {
        method: "PATCH",
        body: { xp: nextXp, claimed_challenges: claimed, updated_at: new Date().toISOString() },
      }).catch(() => undefined),
      supabaseQuery("student_activity_log", {
        method: "POST",
        body: {
          student_id: sid,
          title: `استلمت مكافأة تحدي «${ch.title}» (+${ch.xp_reward} نقطة)`,
          icon: "trophy",
          xp_delta: ch.xp_reward,
        },
      }).catch(() => undefined),
    ]);

    return { status: 200 as const, body: { ok: true, xpEarned: ch.xp_reward, totalXp: nextXp, claimed } };
  });

  res.status(result.status).json(result.body);
});

/** إضافة وحذف الملاحظات السريعة */
router.post("/student-portal/notes", requireAuth, async (req, res): Promise<void> => {
  const sid = (req as AuthedRequest).auth!.userId;
  const content = String(req.body?.content ?? "").trim().slice(0, 300);
  if (!content) {
    res.status(400).json({ error: "اكتب ملاحظتك أولاً." });
    return;
  }
  const { data, error } = await supabaseQuery<any[]>("student_quick_notes", {
    method: "POST",
    body: { student_id: sid, content },
  });
  if (error) {
    res.status(500).json({ error: "تعذر حفظ الملاحظة. تأكد من تنفيذ ملف SQL الخاص ببوابة الطالب." });
    return;
  }
  res.json({ ok: true, note: data?.[0] ?? { id: String(Date.now()), student_id: sid, content, created_at: new Date().toISOString() } });
});

router.delete("/student-portal/notes/:id", requireAuth, async (req, res): Promise<void> => {
  const sid = (req as AuthedRequest).auth!.userId;
  const id = String(req.params.id ?? "");
  await supabaseQuery(`student_quick_notes?id=eq.${encodeURIComponent(id)}&student_id=eq.${encodeURIComponent(sid)}`, {
    method: "DELETE",
  });
  res.json({ ok: true });
});

/** إرسال رسالة للمعلم / الدعم الفني */
router.post("/student-portal/messages", requireAuth, async (req, res): Promise<void> => {
  const auth = (req as AuthedRequest).auth!;
  const subject = String(req.body?.subject ?? "سؤال دراسي").trim().slice(0, 60);
  const body = String(req.body?.body ?? "").trim().slice(0, 1000);
  if (!body) {
    res.status(400).json({ error: "اكتب رسالتك أولاً." });
    return;
  }
  const { data, error } = await supabaseQuery<any[]>("student_messages", {
    method: "POST",
    body: {
      student_id: auth.userId,
      student_name: auth.fullName || auth.email || "طالب",
      student_grade: auth.grade || "",
      subject,
      body,
      status: "open",
    },
  });
  if (error) {
    res.status(500).json({ error: "تعذر إرسال الرسالة. تأكد من تنفيذ ملف SQL في Supabase." });
    return;
  }
  res.json({ ok: true, message: data?.[0] });
});

// ============================================================================
// إدارة المعلم والإدارة: رسائل الطلاب + التحديات الأسبوعية + منح نقاط الخبرة
// ============================================================================

router.get("/teacher/messages", requireAdmin, async (req, res): Promise<void> => {
  const { data } = await supabaseQuery<any[]>("student_messages?order=created_at.desc&limit=150").catch(() => ({ data: [] }));
  const rows = Array.isArray(data) ? data : [];
  const userIds = Array.from(new Set(rows.map((r) => String(r.user_id || "").trim()).filter(Boolean)));
  const profileMap: Record<string, any> = {};
  if (userIds.length) {
    try {
      const { data: profs } = await supabaseQuery<any[]>(
        `profiles?id=in.(${userIds.map((id) => encodeURIComponent(id)).join(",")})&select=id,full_name,email,phone,branch,grade,school,status,gender,avatar_url,foundation_intake,created_at`,
      );
      for (const p of profs || []) {
        profileMap[String(p.id)] = p;
      }
    } catch { /* ignore */ }
  }

  const enriched = rows.map((m) => {
    const p = profileMap[String(m.user_id || "")] || {};
    const grade = String(m.student_grade || p.grade || "");
    const branch = String(p.branch || "");
    const school = String(p.school || "");
    const isFoundation = grade.includes("تأسيس") || branch.includes("تأسيس") || school === "مسار التأسيس";
    const isGulf = !isFoundation && (branch.includes("خليجي") || /^(السعودية|الإمارات|الكويت|قطر|البحرين|عُمان|عمان)\s*[-–]?/.test(school));
    const student_workspace: "foundation" | "gulf" | "pal" = isFoundation ? "foundation" : isGulf ? "gulf" : "pal";
    return {
      ...m,
      student_name: m.student_name || p.full_name || "طالب",
      student_grade: grade || m.student_grade || "",
      student_branch: branch,
      student_school: school,
      student_email: p.email || "",
      student_phone: p.phone || "",
      student_profile: p.id ? {
        id: p.id,
        name: p.full_name || m.student_name || "طالب",
        email: p.email || "",
        phone: p.phone || "",
        branch: p.branch || "",
        grade: p.grade || "",
        school: p.school || "",
        gender: p.gender || "",
        status: p.status || "active",
        avatarUrl: p.avatar_url || "",
        foundationIntake: p.foundation_intake || null,
        createdAt: p.created_at || "",
      } : null,
      student_workspace,
    };
  });

  const ws = String(req.query?.workspace || "").trim();
  if (ws === "foundation" || ws === "gulf" || ws === "pal") {
    res.json(enriched.filter((m) => m.student_workspace === ws));
    return;
  }
  res.json(enriched);
});

router.delete("/teacher/messages/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = String(req.params.id ?? "");
  const { error } = await supabaseQuery(`student_messages?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
  if (error) {
    res.status(500).json({ error: "تعذر حذف الرسالة." });
    return;
  }
  res.json({ ok: true });
});

router.patch("/teacher/messages/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = String(req.params.id ?? "");
  const teacherReply = String(req.body?.teacherReply ?? "").trim();
  const status = String(req.body?.status ?? (teacherReply ? "replied" : "closed"));
  const { data, error } = await supabaseQuery<any[]>(`student_messages?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: {
      teacher_reply: teacherReply,
      status,
      replied_at: new Date().toISOString(),
    },
  });
  if (error) {
    res.status(500).json({ error: "تعذر حفظ الرد." });
    return;
  }
  res.json({ ok: true, message: data?.[0] });
});

router.get("/teacher/challenges", requireAdmin, async (_req, res): Promise<void> => {
  const { data } = await supabaseQuery<any[]>("weekly_challenges?order=created_at.asc").catch(() => ({ data: [] }));
  res.json(Array.isArray(data) && data.length ? data : DEFAULT_CHALLENGES);
});

router.post("/teacher/challenges", requireAdmin, async (req, res): Promise<void> => {
  const b = (req.body ?? {}) as Record<string, any>;
  const title = String(b.title ?? "").trim();
  if (!title) {
    res.status(400).json({ error: "اكتب عنوان التحدي." });
    return;
  }
  const id = `ch-${Date.now()}`;
  const { data, error } = await supabaseQuery<any[]>("weekly_challenges", {
    method: "POST",
    body: {
      id,
      title,
      icon: String(b.icon ?? "trophy"),
      target_count: Math.max(1, Number(b.target_count ?? 1)),
      xp_reward: Math.max(10, Number(b.xp_reward ?? 50)),
      metric_key: String(b.metric_key ?? "lessons"),
      is_active: true,
    },
  });
  if (error) {
    res.status(500).json({ error: "تعذر إنشاء التحدي." });
    return;
  }
  res.json({ ok: true, challenge: data?.[0] });
});

router.patch("/teacher/challenges/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = String(req.params.id ?? "");
  const b = (req.body ?? {}) as Record<string, any>;
  const patch: Record<string, any> = {};
  if (typeof b.is_active === "boolean") patch.is_active = b.is_active;
  if (typeof b.title === "string") patch.title = b.title.trim();
  if (typeof b.xp_reward === "number") patch.xp_reward = b.xp_reward;
  if (typeof b.target_count === "number") patch.target_count = b.target_count;
  const { data } = await supabaseQuery<any[]>(`weekly_challenges?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: patch,
  });
  res.json({ ok: true, challenge: data?.[0] });
});

router.delete("/teacher/challenges/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = String(req.params.id ?? "");
  await supabaseQuery(`weekly_challenges?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
  res.json({ ok: true });
});

router.post("/teacher/award-xp", requireAdmin, async (req, res): Promise<void> => {
  const studentId = String(req.body?.studentId ?? "").trim();
  const xp = Math.max(1, Math.min(5000, Number(req.body?.xp ?? 50)));
  const reason = String(req.body?.reason ?? "تكريم من الأستاذ").trim();
  if (!studentId) {
    res.status(400).json({ error: "اختر الطالب أولاً." });
    return;
  }
  const nextXp = await withStudentPortalLock(studentId, async () => {
    const profile = await ensurePortalProfile(studentId);
    const updatedXp = (profile.xp ?? 0) + xp;
    await Promise.all([
      supabaseQuery(`student_portal_profiles?student_id=eq.${encodeURIComponent(studentId)}`, {
        method: "PATCH",
        body: { xp: updatedXp, updated_at: new Date().toISOString() },
      }),
      supabaseQuery("student_activity_log", {
        method: "POST",
        body: {
          student_id: studentId,
          title: `${reason} (+${xp} نقطة خبرة)`,
          icon: "trophy",
          xp_delta: xp,
        },
      }),
    ]);
    return updatedXp;
  });
  res.json({ ok: true, totalXp: nextXp });
});

export default router;
