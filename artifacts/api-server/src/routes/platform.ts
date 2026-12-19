import { Router, type IRouter } from "express";
import {
  GetPlatformOverviewResponse,
  GetStudentDashboardResponse,
  GetTeacherDashboardResponse,
  GetTeacherSettingsResponse,
  ListAnnouncementsResponse,
  ListAssessmentsResponse,
  ListAssignmentsResponse,
  ListCoursesResponse,
  ListStudentsResponse,
  UpdateTeacherSettingsBody,
  UpdateTeacherSettingsResponse,
} from "@workspace/api-zod";
import { supabaseQuery, getSupabaseUser } from "../lib/supabase";
import { createAuthUser, findAuthUserByEmail, isRealEmail } from "../lib/supabase-auth";
import { requireAuth, requireAdmin, trySilentRefresh, isStaffRole, type AuthedRequest } from "../middlewares/auth";
import { logger } from "../lib/logger";
import { saveError, dateOrNull, firstUuid } from "./study";
import { enrollUserInVisibleFoundation } from "./foundation";

const router: IRouter = Router();

const SUPABASE_URL = process.env.SUPABASE_URL || "https://zjxotgcsbsfwrfqtximw.supabase.co";

function serviceKey(): string {
  return (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    ""
  );
}

/** بريد الإدارة المعتمد (من البيئة أو قاعدة البيانات) — الدخول به = معلم */
async function getAdminEmails(): Promise<string[]> {
  const list: string[] = [];
  const push = (v: unknown) => {
    // يُقبل فرد واحد أو قائمة مفصولة بفواصل — فأكثر من إدارة في المنصة
    for (const part of String(v || "").split(",")) {
      const s = part.trim().toLowerCase();
      if (s && s.includes("@") && !list.includes(s)) list.push(s);
    }
  };
  const env = process.env.ADMIN_EMAILS || process.env.ADMIN_EMAIL || "";
  push(env);
  try {
    const { data } = await supabaseQuery<any[]>("platform_settings?select=admin_email&limit=1");
    push(data?.[0]?.admin_email);
  } catch { /* العمود قد لا يكون موجوداً بعد — نفّذ sql_admin_account.sql */ }
  return list;
}

/** بريد صاحب المنصة — هو الذي تُرث منه هوية المنصة العامة (الاسم والصورة).
 *  يُقرأ من قاعدة البيانات أولاً (لأن صفحة الإعدادات هي التي تديره)،
 *  ثم من البيئة كاحتياط. */
async function getOwnerEmail(): Promise<string> {
  try {
    const { data } = await supabaseQuery<any[]>("platform_settings?select=admin_email&limit=1");
    const db = String(data?.[0]?.admin_email || "").trim().toLowerCase();
    if (db && db.includes("@")) return db.split(",")[0].trim();
  } catch { /* العمود قد لا يكون موجوداً */ }
  const env = process.env.ADMIN_EMAILS || process.env.ADMIN_EMAIL || "";
  const first = env.split(",")[0]?.trim().toLowerCase() || "";
  return first.includes("@") ? first : "";
}

// ============================================================================
// Helpers (بيانات حقيقية فقط من قاعدة البيانات - بلا قيم وهمية صلبة)
// ============================================================================

/** هل تفعل بدل الطالب النشط؟ حل الملف الشخصي من جلسة الدخول إن وُجدت */
export async function resolveProfileFromSession(accessToken?: string): Promise<any | null> {
  if (!accessToken) return null;
  try {
    const user = await getSupabaseUser(accessToken);
    if (!user) return null;
    const userId = String(user.id ?? "");
    if (!userId) return null;
    const { data } = await supabaseQuery<any[]>(
      `profiles?select=*&id=eq.${userId}&limit=1`,
    );
    return data?.[0] || null;
  } catch (err) {
    logger.error({ err }, "resolveProfileFromSession failed");
    return null;
  }
}

/** الطالب النشط الحالي: صاحب الجلسة فقط — بلا أي بديل تجريبي (وضع الإنتاج)
 *  توكن الوصول يعيش ساعة واحدة، وكروم أندرويد يجمّد التبويب في الخلفية فيتقادم
 *  قبل أن تنعشه الواجهة. إن جاء الطلب بتوكن منتهٍ نجدّد صامتاً من كوكي التحديث
 *  (ونُخرج كوكيز جديدة) ونعيد المحاولة — وإلا انفرغت قوائم الواجبات والدفاتر
 *  بينما تبقى الوحدات ظاهرة، لأنّها لا تحتاج الجلسة أصلاً. */
async function getActiveStudent(req?: any, res?: any): Promise<any | null> {
  // مسار الجلسة عبر الوسيط (إن وُجد)
  const authUserId = (req as AuthedRequest)?.auth?.userId;
  if (authUserId) {
    try {
      const { data } = await supabaseQuery<any[]>(
        `profiles?id=eq.${encodeURIComponent(authUserId)}&select=*&limit=1`,
      );
      if (data?.[0]) return data[0];
    } catch { /* تجاهل */ }
  }
  const sessionProfile = await resolveProfileFromSession(
    req?.cookies?.supabase_access_token,
  );
  if (sessionProfile) return sessionProfile;
  if (!res) return null;
  const refreshed = await trySilentRefresh(req as any, res);
  if (!refreshed) return null;
  if (req) req.cookies = { ...(req.cookies || {}), supabase_access_token: refreshed };
  return (await resolveProfileFromSession(refreshed)) || null;
}

/** المدرسة الافتراضية — تُستخدم فقط عند إضافة طالب بلا مدرسة */
const DEFAULT_SCHOOL = "مدرسة وايلد";

/** تحويل سجل الملف الشخصي إلى الشكل المطلوب في واجهات المنصة */
function detectStudentCurriculum(profile: any): "التأسيس" | "المنهج الخليجي" | "المنهج الفلسطيني" {
  const b = String(profile?.branch || "");
  const g = String(profile?.grade || "").trim();
  if (b.includes("تأسيس") || g === "التأسيس") return "التأسيس";
  if (b.includes("خليجي")) return "المنهج الخليجي";
  return "المنهج الفلسطيني";
}

function toStudentShape(profile: any, progress: number, foundationEnabled?: boolean, foundationIntake?: any): any {
  return {
    id: profile.id,
    name: profile.full_name,
    email: profile.email || "",
    school: profile.school || "",
    branch: profile.branch || "",
    curriculum: detectStudentCurriculum(profile),
    grade: profile.grade || "",
    section: profile.section || "",
    gender: profile.gender || "",
    phone: profile.phone || "",
    progress,
    status: profile.status || "نشط",
    avatarUrl: profile.avatar_url || "",
    ...(foundationEnabled !== undefined ? { foundationEnabled } : {}),
    ...(foundationIntake !== undefined ? { foundationIntake } : {}),
  };
}

/** مطابقة أيام الأسبوع العربية حسب تاريخ JavaScript (0=الأحد ... 6=السبت) */
const ARABIC_DAY_LABELS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

function toLocalDateKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** النشاط الأسبوعي آخر 7 أيام من جدول learning_activity الحقيقي */
/** النشاط الأسبوعي لطلاب المنصة (آخر 7 أيام).
 *  المشكلة التي كانت: كانت تقرأ جدول learning_activity فقط — وهو فارغ
 *  لأن لا شيء يكتب فيه إطلاقاً — فكان المخطط أصفاراً دائماً.
 *  الحل: ندمج المصادر الثلاثة التي تُسجَّل فعلاً عند الطالب:
 *  إكمال الدرس + تسليم الواجب + تسليم الدفتر (+ محاولة الاختبار). */
async function getWeeklyActivity(): Promise<{ label: string; value: number }[]> {
  const days: Date[] = [];
  const keys: string[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    days.push(d);
    keys.push(toLocalDateKey(d));
  }
  const from = keys[0];

  // كل المصادر بالتوازي حتى لو فشل واحد تبقى البقية تُحتسب
  const [lessons, hw, notebooks, attempts] = await Promise.all([
    supabaseQuery<any[]>(`lesson_progress?select=completed_at&completed_at=gte.${from}&limit=5000`),
    supabaseQuery<any[]>(`assignment_submissions?select=submitted_at&submitted_at=gte.${from}&limit=5000`),
    supabaseQuery<any[]>(`notebook_submissions?select=submitted_at&submitted_at=gte.${from}&limit=5000`),
    supabaseQuery<any[]>(`assessment_attempts?select=completed_at&completed_at=gte.${from}&limit=5000`),
  ]);

  const counts: Record<string, number> = {};
  const bump = (raw: unknown) => {
    if (!raw) return;
    const key = toLocalDateKey(new Date(String(raw)));
    if (key && keys.includes(key)) counts[key] = (counts[key] || 0) + 1;
  };
  for (const r of lessons.data || []) bump(r.completed_at);
  for (const r of hw.data || []) bump(r.submitted_at);
  for (const r of notebooks.data || []) bump(r.submitted_at);
  for (const r of attempts.data || []) bump(r.completed_at);

  return days.map((d, i) => ({ label: ARABIC_DAY_LABELS[d.getDay()], value: counts[keys[i]] || 0 }));
}

/** إجمالي الدروس المكتملة لطالب معين (lesson_progress) — المقارنة على صفه
 *  فقط: طالب الثامن يُقارَن بدروس الثامن لا بكل دروس المنصة. الدرس بلا صف
 *  يُحتسب للكل (توافق مع بيانات قديمة). */
async function getCompletedLessons(userId: string, grade?: string): Promise<{ completed: number; total: number }> {
  const [{ data: lessonsData }, { data: progressData }] = await Promise.all([
    supabaseQuery<any[]>("lessons?published=eq.true&select=id,grade&limit=2000"),
    supabaseQuery<any[]>(`lesson_progress?user_id=eq.${userId}&select=lesson_id&limit=2000`),
  ]);
  const rows = lessonsData || [];
  const total = grade
    ? rows.filter((l: any) => !l.grade || l.grade === grade).length
    : rows.length;
  const completed = progressData?.length || 0;
  return { completed, total };
}

/** تقدم كل طالب (متوسط نسب تقدّمه في الوحدات) من course_progress */
async function getStudentProgressAvg(): Promise<Record<string, number>> {
  const { data } = await supabaseQuery<any[]>("course_progress?select=user_id,progress&limit=1000");
  const sums: Record<string, number[]> = {};
  for (const cp of data || []) {
    (sums[cp.user_id] ||= []).push(cp.progress || 0);
  }
  const map: Record<string, number> = {};
  for (const [uid, vals] of Object.entries(sums)) {
    map[uid] = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
  }
  return map;
}

/** تقدم وحدات طالب معين (course_id -> progress) */
async function getCourseProgressMap(userId: string): Promise<Record<string, number>> {
  const { data } = await supabaseQuery<any[]>(`course_progress?user_id=eq.${userId}&select=course_id,progress&limit=1000`);
  const map: Record<string, number> = {};
  for (const cp of data || []) map[cp.course_id] = cp.progress || 0;
  return map;
}

/** تقويم الاختبار بأسئلته الحقيقية من جدول assessment_questions */
async function getAssessmentQuestions(assessmentId: string): Promise<any[]> {
  const { data } = await supabaseQuery<any[]>(
    `assessment_questions?assessment_id=eq.${assessmentId}&order=position.asc&limit=100`
  );
  return (data || []).map((q) => ({
    id: q.id,
    question: q.question,
    options: q.options || [],
    correctAnswer: q.correct_answer,
    explanation: q.explanation || "",
  }));
}

/** تحديد الطالب الفعلي: الجلسة أولاً ولا شيء غيرها (وضع الإنتاج — لا انتحال هوية) */
async function resolveStudentId(requestedUserId?: string, req?: any): Promise<string | null> {
  const authUserId = (req as AuthedRequest)?.auth?.userId;
  if (authUserId) return authUserId;
  const active = await getActiveStudent(req);
  // السماح بالمعرف الصريح فقط عند غياب الجلسة لمسارات عامة قديمة — الكتابة تتطلب جلسة
  if (active?.id) return active.id;
  return requestedUserId || null;
}

/** تطبيع النصوص العربية لأغراض المقارنة (توحيد الهمزات والمسافات) */
function normalizeArabic(value: string): string {
  return value
    .replace(/[\u0622\u0623\u0625]/g, "\u0627")
    .replace(/[\u0649]/g, "\u064A")
    .replace(/\s+/g, " ")
    .trim();
}

/** جلب الكتب المدرسية بأمان (قبل تطبيق ترقيع الجداول تعيد مصفوفة فارغة) */
async function fetchBooksSafe(): Promise<any[]> {
  try {
    const { data } = await supabaseQuery<any[]>("books?order=sort_order.asc");
    return data || [];
  } catch (err) {
    logger.warn({ err }, "books table not available yet, using empty list");
    return [];
  }
}

// 1. Platform Overview
router.get("/platform/overview", async (_req, res) => {
  try {
    const [{ data: settingsList }, books] = await Promise.all([
      supabaseQuery<any[]>("platform_settings?select=*&limit=1"),
      fetchBooksSafe(),
    ]);
    const settings = settingsList?.[0] || {};

    const semester = settings.semester || "الفصل الأول";
    const booksMapped = books.map((b) => ({
      id: b.id,
      grade: b.grade,
      term: b.term,
      title: b.title,
      coverUrl: b.cover_url,
      pdfUrl: b.pdf_url,
    }));

    const [{ count: studentsCount }, { count: unitsCount }, { count: assignmentsCount }, { count: assessmentsCount }, { count: certificatesCount }] =
      await Promise.all([
        supabaseQuery("profiles?role=eq.student", { headers: { Prefer: "count=exact" } }),
        supabaseQuery("courses?published=eq.true", { headers: { Prefer: "count=exact" } }),
        supabaseQuery("assignments?published=eq.true", { headers: { Prefer: "count=exact" } }),
        supabaseQuery("assessments?published=eq.true", { headers: { Prefer: "count=exact" } }),
        supabaseQuery("certificates", { headers: { Prefer: "count=exact" } }),
      ]);

    const overview = {
      platformName: settings.platform_name || "أرض اللغة",
      teacherName: settings.teacher_name || "المعلم أحمد يحيى الأسطل",
      tagline: settings.tagline || "",
      description: settings.description || "",
      semester,
      books: booksMapped,
      stats: {
        students: studentsCount ?? 0,
        units: unitsCount ?? 0,
        assignments: assignmentsCount ?? 0,
        assessments: assessmentsCount ?? 0,
        certificates: certificatesCount ?? 0,
      },
      settings: {
        platformName: settings.platform_name || "أرض اللغة",
        teacherName: settings.teacher_name || "المعلم أحمد يحيى الأسطل",
        teacherBio: settings.teacher_bio || "",
        teacherImageUrl: settings.teacher_image_url || "/teacher-ahmed.jpg",
        signatureUrl: settings.signature_url || "",
        accentColor: settings.accent_color || "#d7b65e",
      },
    };

    res.json(GetPlatformOverviewResponse.parse(overview));
  } catch (err: any) {
    logger.error({ err }, "Error in GET /platform/overview");
    res.status(500).json({ error: "تعذر جلب بيانات المنصة" });
  }
});

// 2. Student Dashboard
// 0. هوية المنصة العامة (خفيفة للشعار والصورة والاسم في كل الصفحات — بلا مصادقة)
router.get("/platform/identity", async (_req, res) => {
  try {
    const { data } = await supabaseQuery<any[]>("platform_settings?select=*&limit=1");
    const s = data?.[0] || {};
    res.json({
      platformName: s.platform_name || "أرض اللغة",
      teacherName: s.teacher_name || "المعلم أحمد يحيى الأسطل",
      teacherBio: s.teacher_bio || "",
      teacherImageUrl: s.teacher_image_url || "/teacher-ahmed.jpg",
      accentColor: s.accent_color || "#d7b65e",
      semester: s.semester || "الفصل الأول",
    });
  } catch (err: any) {
    logger.error({ err }, "Error in GET /platform/identity");
    res.json({
      platformName: "أرض اللغة",
      teacherName: "المعلم أحمد يحيى الأسطل",
      teacherBio: "",
      teacherImageUrl: "/teacher-ahmed.jpg",
      accentColor: "#d7b65e",
      semester: "الفصل الأول",
    });
  }
});

router.get("/student/dashboard", requireAuth, async (req, res) => {
  try {
    const activeStudent = await getActiveStudent(req, res);
    if (!activeStudent) {
      res.status(404).json({ error: "لا يوجد طلاب مسجلون بعد" });
      return;
    }

    const [{ data: coursesData }, { data: announcementsData }, booksData, { data: settingsData }, { completed, total }, courseProgressMap, { data: foundationMemRows }, { data: portalProfRows }] =
      await Promise.all([
        supabaseQuery<any[]>("courses?published=eq.true&order=sort_order.asc"),
        supabaseQuery<any[]>("announcements?published=eq.true&order=published_at.desc&limit=5"),
        fetchBooksSafe(),
        supabaseQuery<any[]>("platform_settings?select=*&limit=1"),
        getCompletedLessons(activeStudent.id, activeStudent.grade),
        getCourseProgressMap(activeStudent.id),
        supabaseQuery<any[]>(`foundation_members?user_id=eq.${encodeURIComponent(activeStudent.id)}&select=id&limit=1`),
        supabaseQuery<any[]>(`student_portal_profiles?student_id=eq.${encodeURIComponent(activeStudent.id)}&select=settings&limit=1`).catch(() => ({ data: [] })),
      ]);

    const portalSettings = portalProfRows?.[0]?.settings && typeof portalProfRows[0].settings === "object" ? portalProfRows[0].settings : {};
    const foundationIntake = portalSettings.foundationIntake || null;
    const portalSections: string[] | undefined = Array.isArray(portalSettings.portalSections)
      ? portalSettings.portalSections
      : undefined;
    const isFoundationTrack = detectStudentCurriculum(activeStudent) === "التأسيس";
    const foundationStatus: string = foundationIntake?.status
      ? String(foundationIntake.status)
      : isFoundationTrack
        ? "approved"
        : "";
    const accountLocked = isFoundationTrack && (foundationStatus === "pending" || foundationStatus === "rejected");

    const hiddenByTeacher = portalSections !== undefined && !portalSections.includes("foundation");
    let foundationEnabled = !accountLocked && !hiddenByTeacher && ((isFoundationTrack && foundationStatus === "approved") || ((foundationMemRows || []).length > 0));
    if (!accountLocked && !hiddenByTeacher && isFoundationTrack && foundationStatus === "approved" && (foundationMemRows || []).length === 0) {
      await enrollUserInVisibleFoundation(activeStudent.id);
      foundationEnabled = true;
    }

    const semester = settingsData?.[0]?.semester || "الفصل الأول";
    const termBook = accountLocked
      ? null
      : (booksData || []).find((b) => normalizeArabic(b.term) === normalizeArabic(semester) && b.grade === activeStudent.grade);
    const studentBook = termBook
      ? {
          id: termBook.id,
          grade: termBook.grade,
          term: termBook.term,
          title: termBook.title,
          coverUrl: termBook.cover_url,
          pdfUrl: termBook.pdf_url,
        }
      : null;

    const progressPercent = accountLocked ? 0 : (total > 0 ? Math.min(Math.round((completed / total) * 100), 100) : 0);

    const nextUp = accountLocked ? [] : (coursesData || [])
      // لوحة الطالب تعرض وحدات صفه ومدرسته فقط — لا وحدات الصفوف الأخرى.
      // (بلا صف في الملف نعرض الكل كما كان، حتى لا تفرغ اللوحة فجأة)
      .filter((c: any) => {
        if (activeStudent.grade && c.grade && c.grade !== activeStudent.grade) return false;
        if (activeStudent.school && c.school && c.school !== activeStudent.school) return false;
        return true;
      })
      .map((c: any) => ({
        id: c.id,
        title: c.title,
        description: c.description || "",
        lessons: c.lessons_count || 0,
        duration: c.duration || "",
        progress: courseProgressMap[c.id] || 0,
        color: c.color || "#a85d3d",
        icon: c.icon || "book-open",
      }));

    const { getStudentProfile, getSplitMap, itemVisible } = await import('./curriculum');
    const [studentProfile, splitMap] = await Promise.all([
      getStudentProfile(activeStudent.id),
      getSplitMap(),
    ]);
    const announcements = (announcementsData || [])
      .filter((a) => studentProfile && itemVisible(
        a.grade,
        a.section,
        studentProfile.grade,
        studentProfile.gender,
        splitMap,
        a.school,
        studentProfile.school,
      ))
      .map((a) => ({
      id: a.id,
      title: a.title,
      body: a.body,
      date: new Date(a.published_at || a.created_at).toLocaleDateString("ar-EG", { month: "short", day: "numeric" }),
      type: a.announcement_type || "إرشاد",
      audience: a.audience || "الجميع",
      }));

    const studentDashboard = {
      student: {
        ...toStudentShape(activeStudent, progressPercent, foundationEnabled, foundationIntake),
        foundationStatus,
        foundationRejectionReason: foundationIntake?.rejectionReason || "",
        accountLocked,
        ...(portalSections ? { portalSections } : {}),
        book: studentBook,
      },
      progress: progressPercent,
      completedLessons: accountLocked ? 0 : completed,
      nextUp,
      announcements: accountLocked ? [] : announcements,
    };

    res.json(GetStudentDashboardResponse.parse(studentDashboard));
  } catch (err: any) {
    logger.error({ err }, "Error in GET /student/dashboard");
    res.status(500).json({ error: "تعذر تحميل لوحة الطالب" });
  }
});

// 3. Teacher Dashboard
router.get("/teacher/dashboard", requireAdmin, async (_req, res) => {
  try {
    const [{ count: studentsCount }, { count: activeStudents }, { count: unitsCount }, { count: assignmentsCount }, { count: assessmentsCount }, { count: certificatesCount }, { data: recentStudentsData }, { data: assignmentsData }, { data: attemptsData }, { data: schoolsData }, weeklyActivity] =
      await Promise.all([
        supabaseQuery("profiles?role=eq.student", { headers: { Prefer: "count=exact" } }),
        supabaseQuery("profiles?role=eq.student&status=eq.نشط", { headers: { Prefer: "count=exact" } }),
        supabaseQuery("courses?published=eq.true", { headers: { Prefer: "count=exact" } }),
        supabaseQuery("assignments?published=eq.true", { headers: { Prefer: "count=exact" } }),
        supabaseQuery("assessments?published=eq.true", { headers: { Prefer: "count=exact" } }),
        supabaseQuery("certificates", { headers: { Prefer: "count=exact" } }),
        supabaseQuery<any[]>("profiles?role=eq.student&order=created_at.desc&limit=6"),
        supabaseQuery<any[]>("assignments?published=eq.true&order=due_date.asc&limit=50"),
        supabaseQuery<any[]>("assessment_attempts?select=score&limit=1000"),
        supabaseQuery<any[]>("profiles?role=eq.student&select=school&limit=1000"),
        getWeeklyActivity(),
      ]);

    const studentProgressAvg = await getStudentProgressAvg();

    const scores = (attemptsData || []).map((r) => r.score).filter((s): s is number => typeof s === "number");
    const averageScore = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;

    const schoolCount = new Set((schoolsData || []).map((s) => s.school).filter(Boolean)).size;

    const stats = {
      students: studentsCount ?? 0,
      activeStudents,
      schools: schoolCount,
      units: unitsCount ?? 0,
      assignments: assignmentsCount ?? 0,
      assessments: assessmentsCount ?? 0,
      averageScore,
      certificates: certificatesCount ?? 0,
    };

    const recentStudents = (recentStudentsData || []).map((s) => toStudentShape(s, studentProgressAvg[s.id] || 0));

    const submissionsData = await supabaseQuery<any[]>(
      "assignment_submissions?select=assignment_id,score,status&limit=1000"
    );
    const submissionStatusMap: Record<string, string> = {};
    for (const sub of submissionsData.data || []) {
      if (sub.score != null) {
        submissionStatusMap[sub.assignment_id] = "تم التسليم";
      } else if (!submissionStatusMap[sub.assignment_id]) {
        submissionStatusMap[sub.assignment_id] = "قيد المراجعة";
      }
    }

    const pendingAssignments = (assignmentsData || [])
      .filter((a) => submissionStatusMap[a.id] === "قيد المراجعة" || !submissionStatusMap[a.id])
      .map((a) => ({
        id: a.id,
        title: a.title,
        description: a.description || "",
        unit: a.unit || "",
        dueDate: a.due_date || "",
        status: submissionStatusMap[a.id] === "قيد المراجعة" ? "بحاجة للمراجعة" : "لم يبدأ",
        points: a.points || 0,
      }));

    const teacherDashboard = {
      stats,
      weeklyActivity,
      recentStudents,
      pendingAssignments,
    };

    res.json(GetTeacherDashboardResponse.parse(teacherDashboard));
  } catch (err: any) {
    logger.error({ err }, "Error in GET /teacher/dashboard");
    res.status(500).json({ error: "تعذر تحميل لوحة المعلم" });
  }
});

// 4. Courses
router.get("/courses", async (req, res) => {
  try {
    const [activeStudent, { data }] = await Promise.all([
      getActiveStudent(req, res),
      supabaseQuery<any[]>("courses?published=eq.true&order=sort_order.asc"),
    ]);

    const courseProgressMap = activeStudent ? await getCourseProgressMap(activeStudent.id) : {};

    const parsed = (data || []).map((c) => ({
      id: c.id,
      title: c.title,
      description: c.description || "",
      lessons: c.lessons_count || 0,
      duration: c.duration || "",
      progress: courseProgressMap[c.id] || 0,
      color: c.color || "#a85d3d",
      icon: c.icon || "book-open",
    }));

    res.json(ListCoursesResponse.parse(parsed));
  } catch (err: any) {
    logger.error({ err }, "Error in GET /courses");
    res.status(500).json({ error: "تعذر جلب الوحدات التعليمية" });
  }
});

// 4.1 Lessons for a specific course
router.get("/courses/:id/lessons", async (req, res) => {
  try {
    const courseId = req.params.id;
    const { data } = await supabaseQuery<any[]>(`lessons?course_id=eq.${courseId}&order=position.asc`);
    res.json(data || []);
  } catch (err: any) {
    logger.error({ err }, "Error in GET /courses/:id/lessons");
    res.status(500).json({ error: "تعذر جلب دروس الوحدة" });
  }
});

// 4.2 Complete a lesson
router.post("/lessons/:id/complete", requireAuth, async (req, res) => {
  try {
    const lessonId = req.params.id;
    const userId = await resolveStudentId(req.body?.userId, req);
    if (!userId) {
      res.status(404).json({ error: "لم يتم العثور على الطالب النشط" });
      return;
    }

    const nowIso = new Date().toISOString();
    try {
      await supabaseQuery("lesson_progress?on_conflict=user_id,lesson_id", {
        method: "POST",
        body: [{ user_id: userId, lesson_id: lessonId, progress_percent: 100, completed: true, completed_at: nowIso, updated_at: nowIso }],
        headers: { Prefer: "resolution=merge-duplicates" },
      });
    } catch {
      await supabaseQuery("lesson_progress", {
        method: "POST",
        body: [{ user_id: userId, lesson_id: lessonId, completed_at: nowIso }],
        headers: { Prefer: "resolution=merge-duplicates" },
      });
    }

    res.json({ success: true, message: "تم تسجيل إكمال الدرس بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "Error in POST /lessons/:id/complete");
    res.status(500).json({ error: "تعذر تسجيل إكمال الدرس" });
  }
});

// 5. Assignments
router.get("/assignments", async (req, res) => {
  try {
    const [activeStudent, { data }] = await Promise.all([
      getActiveStudent(req, res),
      supabaseQuery<any[]>("assignments?published=eq.true&order=due_date.asc"),
    ]);

    let submissions: any[] = [];
    if (activeStudent) {
      const subRes = await supabaseQuery<any[]>(
        `assignment_submissions?user_id=eq.${activeStudent.id}&select=assignment_id,score&limit=1000`
      );
      submissions = subRes.data || [];
    }
    const statusMap: Record<string, string> = {};
    const scoreMap: Record<string, number | null> = {};
    for (const sub of submissions) {
      statusMap[sub.assignment_id] = sub.score != null ? "تم التقييم" : "قيد المراجعة";
      scoreMap[sub.assignment_id] = sub.score ?? null;
    }

    let parsed = (data || []).map((a) => {
      let images: string[] = [];
      try {
        images = Array.isArray(a.images) ? a.images : JSON.parse(a.images || "[]");
      } catch { images = []; }
      return {
        id: a.id,
        title: a.title,
        description: a.description || "",
        unit: a.unit || "",
        courseId: a.course_id || null,
        lessonId: a.lesson_id || null,
        images: images.filter((u) => String(u || "").trim()),
        dueDate: a.due_date || "",
      status: statusMap[a.id] || "لم يبدأ",
      score: scoreMap[a.id] ?? null,
      points: a.points || 0,
      grade: a.grade || "الجميع",
      section: a.section || "الجميع",
      school: a.school || "",
      };
    });

    // فلترة الأقسام للواجبات — تطابق صارم بالصف ثم المدرسة.
    // بلا طالب نشط لا نكشف شيئاً: القائمة تُفرَّغ بدل تسريب بنود صف/مدرسة أخرى.
    {
      const { getStudentProfile, getSplitMap, itemVisible } = await import("./curriculum");
      const [profile, splitMap] = await Promise.all([
        activeStudent ? getStudentProfile(activeStudent.id) : Promise.resolve(null),
        getSplitMap(),
      ]);
      if (!profile) {
        res.json(ListAssignmentsResponse.parse([]));
        return;
      }
      // الإدارة (معلم/رقابة) تراعي كل الصفوف: صفّها هي غير محدد، ففلترته بصفّه
      // تُفرغ قائمة «الواجبات والتكليفات» عنده وتظهر له كأنها بلا واجبات.
      if (!isStaffRole(activeStudent.role)) {
        parsed = parsed.filter((a) => itemVisible(a.grade, a.section, profile.grade, profile.gender, splitMap, a.school, profile.school));
      }
    }

    res.json(ListAssignmentsResponse.parse(parsed));
  } catch (err: any) {
    logger.error({ err }, "Error in GET /assignments");
    res.status(500).json({ error: "تعذر جلب الواجبات" });
  }
});

// 5.1 Submit Assignment (صور الحل + إنشاء أو تحديث التسليم)
router.post("/assignments/:id/submit", requireAuth, async (req, res) => {
  try {
    const assignmentId = Array.isArray(req.params.id) ? req.params.id[0] : String(req.params.id);
    const { answer, userId, photos } = req.body;
    const studentId = await resolveStudentId(userId, req);
    if (!studentId) {
      res.status(404).json({ error: "لم يتم العثور على الطالب النشط" });
      return;
    }

    // ══ المهلة: بعد انتهاء موعد التسليم يُمنع التسليم نهائياً (مصدر-truth على السيرفر) ══
    //带来ً من رابط مباشر أو نداء قديم لا يكفي أن يخفيه الزر في الواجهة.
    try {
      const { data: hwRows } = await supabaseQuery<any[]>(
        `assignments?id=eq.${encodeURIComponent(assignmentId)}&select=id,title,due_date&limit=1`,
      );
      const { deadlineState } = await import("./curriculum");
      const dl = deadlineState(hwRows?.[0]?.due_date);
      if (dl.passed) {
        res.status(403).json({
          error: "انتهت مهلة التسليم ⛔ — لم يعد التسليم متاحاً لهذا الواجب. راجع أستاذك إن كان ثم خطأ.",
          code: "DEADLINE_PASSED",
          dueDate: hwRows?.[0]?.due_date || "",
        });
        return;
      }
    } catch { /* جدول بلا عمود due_date أو خطأ شبكة: لا نمنع التسليم */ }

    const cleanPhotos = Array.isArray(photos) ? photos.filter((u: unknown) => String(u || "").trim()) : [];
    if (!String(answer || "").trim() && !cleanPhotos.length) {
      res.status(400).json({ error: "اكتب حلّك أو أرفق صورة واحدة على الأقل" });
      return;
    }

    // ممنوع التعديل أثناء المراجعة: تسليم بلا علامة = قيد المراجعة ولا يُمس حتى يقيّمه الأستاذ
    const { data: prev } = await supabaseQuery<any[]>(
      `assignment_submissions?assignment_id=eq.${assignmentId}&user_id=eq.${studentId}&select=id,score,status&limit=1`,
    );
    if (prev?.[0] && prev[0].score == null && String(prev[0].status || "") !== "تم التقييم") {
      res.status(400).json({ error: "تسليمك قيد مراجعة الأستاذ 🔒 — لا يمكن التعديل أو إعادة الرفع حتى يقيّمه." });
      return;
    }

    const fullRow = {
      assignment_id: assignmentId,
      user_id: studentId,
      status: "تم التسليم بنجاح",
      answer: String(answer || "").trim() || "تسليم بصور مرفقة",
      photos: cleanPhotos,
      submitted_at: new Date().toISOString(),
    };
    const writeRow = async (row: Record<string, any>) => {
      if (prev?.[0]) {
        return supabaseQuery(`assignment_submissions?id=eq.${prev[0].id}`, {
          method: "PATCH",
          body: { ...row, score: null, feedback: "" },
        });
      }
      return supabaseQuery("assignment_submissions", { method: "POST", body: [row] });
    };

    let r = await writeRow(fullRow);
    if (r.error && /column|schema cache|Could not find/i.test(String(r.error))) {
      // القاعدة قبل عمود photos — نخزن الصور كنص في attachment_url
      const { photos: _p, ...withoutPhotos } = fullRow;
      if (cleanPhotos.length) (withoutPhotos as any).attachment_url = JSON.stringify(cleanPhotos);
      r = await writeRow(withoutPhotos);
    }
    if (r.error) throw new Error(String(r.error));

    res.json({ success: true, message: "تم إرسال إجابتك إلى الأستاذ أحمد يحيى الأسطل بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "Error in POST /assignments/:id/submit");
    res.status(500).json({ error: "تعذر إرسال الواجب" });
  }
});

// 5.2 My submission for one assignment (حلّي + صوري + تقييم الأستاذ)
router.get("/assignments/:id/mine", requireAuth, async (req, res) => {
  try {
    const assignmentId = req.params.id;
    const { userId } = req.query as { userId?: string };
    const studentId = await resolveStudentId(userId as string, req);
    if (!studentId) {
      res.json(null);
      return;
    }
    const { data } = await supabaseQuery<any[]>(
      `assignment_submissions?assignment_id=eq.${assignmentId}&user_id=eq.${studentId}&order=submitted_at.desc&limit=1`,
    );
    const s = data?.[0];
    if (!s) {
      res.json(null);
      return;
    }
    let photos: string[] = [];
    try {
      if (Array.isArray(s.photos)) photos = s.photos;
      else if (typeof s.photos === "string" && s.photos.trim()) photos = JSON.parse(s.photos);
      else if (s.attachment_url && String(s.attachment_url).trim().startsWith("[")) photos = JSON.parse(s.attachment_url);
      else if (s.attachment_url && String(s.attachment_url).trim()) photos = [String(s.attachment_url)];
    } catch { photos = []; }
    res.json({
      answer: s.answer || "",
      photos: photos.filter((u) => String(u || "").trim()),
      score: s.score ?? null,
      feedback: s.feedback || "",
      status: s.status || "تم التسليم",
      submittedAt: s.submitted_at || null,
    });
  } catch (err: any) {
    logger.error({ err }, "Error in GET /assignments/:id/mine");
    res.json(null);
  }
});

// 6. Assessments
router.get("/assessments", async (req, res) => {
  try {
    const [activeStudent, { data }] = await Promise.all([
      getActiveStudent(req, res),
      supabaseQuery<any[]>("assessments?published=eq.true&order=available_date.asc"),
    ]);

    let attempts: any[] = [];
    if (activeStudent) {
      const attemptsRes = await supabaseQuery<any[]>(
        `assessment_attempts?user_id=eq.${activeStudent.id}&select=assessment_id,score,status&order=completed_at.desc&limit=1000`
      );
      attempts = attemptsRes.data || [];
    }
    const bestAttempt: Record<string, any> = {};
    for (const att of attempts) {
      if (!bestAttempt[att.assessment_id]) bestAttempt[att.assessment_id] = att;
    }

    const { getStudentProfile, getSplitMap, itemVisible, unpackAssessmentRow } = await import("./curriculum");

    const parsed = (data || []).map((ass) => {
      const attempt = bestAttempt[ass.id];
      const rich = unpackAssessmentRow(ass);
      return {
        id: ass.id,
        title: ass.title,
        description: rich.description,
        questions: ass.questions_count || 0,
        duration: ass.duration || "",
        score: attempt?.score || 0,
        status: attempt ? (attempt.status || "مكتمل") : "متاح الآن",
        date: ass.available_date || "",
        grade: ass.grade || "",
        section: ass.section || "",
        school: ass.school || "",
        htmlContent: rich.htmlContent,
        htmlFileUrl: rich.htmlFileUrl,
        documentUrl: rich.documentUrl,
        documentName: rich.documentName,
        examKind: rich.examKind,
        allowRetake: rich.allowRetake,
      };
    });

    // قائمة الطالب = اختبارات صفه ومدرسته فقط — لا اختبارات الصفوف الأخرى.
    // بلا ملف طالب نشط لا نكشف شيئاً: القائمة تُفرَّغ بدل عرض بنود صف/مدرسة أخرى.
    let visible = parsed;
    {
      const [profile, splitMap] = await Promise.all([
        activeStudent ? getStudentProfile(activeStudent.id) : Promise.resolve(null),
        getSplitMap(),
      ]);
      if (!profile) {
        res.json([]);
        return;
      }
      if (!isStaffRole(activeStudent.role)) {
        visible = parsed.filter((a) =>
          itemVisible(a.grade, a.section, profile.grade, profile.gender, splitMap, a.school, profile.school),
        );
      }
    }

    res.json(visible);
  } catch (err: any) {
    logger.error({ err }, "Error in GET /assessments");
    res.status(500).json({ error: "تعذر جلب التقييمات" });
  }
});

// 6.1 Get questions for an assessment
router.get("/assessments/:id/questions", async (req, res) => {
  try {
    const assessmentId = req.params.id;
    const questions = await getAssessmentQuestions(assessmentId);
    res.json(questions);
  } catch (err: any) {
    logger.error({ err }, "Error in GET /assessments/:id/questions");
    res.status(500).json({ error: "تعذر جلب أسئلة الاختبار" });
  }
});

// 6.2 Submit assessment attempt
router.post("/assessments/:id/attempt", requireAuth, async (req, res) => {
  try {
    const assessmentId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const { answers, userId } = req.body;
    const studentId = await resolveStudentId(userId, req);
    if (!studentId) {
      res.status(404).json({ error: "لم يتم العثور على الطالب النشط" });
      return;
    }

    // ══ المهلة: الاختبار بلا موعد إغلاق افتراضياً (يتحكم به الأستاذ من النافذة)،
    //    لكن إن وُجد عمود due_date أو closed_at نمنع التسليم بعده. ══
    try {
      const { data: exRows } = await supabaseQuery<any[]>(
        `assessments?id=eq.${encodeURIComponent(assessmentId)}&select=id,title,due_date,closed_at,description,available_date&limit=1`,
      );
      const { deadlineState, examWindow, unpackAssessmentRow } = await import("./curriculum");
      // مدة ظهور الاختبار التي حددها الأستاذ (تاريخ البداية + عدد الأيام)
      const examRow = exRows?.[0];
      const richExam = unpackAssessmentRow(examRow || {});
      const win = examWindow(examRow?.available_date, richExam.visibleDays);
      if (win.expired) {
        res.status(403).json({
          error: "انتهت مدة ظهور هذا الاختبار ⛔ — لم يعد التسليم متاحاً. راجع أستاذك إن كان ثم خطأ.",
          code: "EXAM_EXPIRED",
          expiresAt: win.expiresAt,
        });
        return;
      }
      const dl = deadlineState(exRows?.[0]?.due_date ?? exRows?.[0]?.closed_at);
      if (dl.passed) {
        res.status(403).json({
          error: "انتهت مهلة الاختبار ⛔ — لم يعد التسليم متاحاً. راجع أستاذك إن كان ثم خطأ.",
          code: "DEADLINE_PASSED",
          dueDate: exRows?.[0]?.due_date ?? exRows?.[0]?.closed_at ?? "",
        });
        return;
      }
    } catch { /* أعمدة غير موجودة: لا نمنع */ }

    try {
      const { data: assMetaRows } = await supabaseQuery<any[]>(`assessments?id=eq.${encodeURIComponent(assessmentId)}&limit=1`);
      const assRow = assMetaRows?.[0];
      const rawDesc = String(assRow?.description || "");
      const metaMatch = rawDesc.match(/\n?<!--ARD_EXAM_META:([\s\S]*?)-->\s*$/);
      let metaAllowRetake = false;
      if (metaMatch?.[1]) {
        try { metaAllowRetake = Boolean(JSON.parse(metaMatch[1])?.allowRetake); } catch { /* ignore */ }
      }
      const allowRetake = assRow?.allow_retake !== undefined ? Boolean(assRow.allow_retake) : metaAllowRetake;
      if (!allowRetake) {
        const { data: prevAtt } = await supabaseQuery<any[]>(
          `assessment_attempts?assessment_id=eq.${encodeURIComponent(assessmentId)}&user_id=eq.${encodeURIComponent(studentId)}&limit=1`,
        );
        if (prevAtt?.length) {
          res.status(403).json({
            error: "تم أداء هذا الاختبار مسبقاً — ممنوع فتح أو إعادة الاختبار مرتين إلا بإذن الأستاذ.",
            code: "ALREADY_ATTEMPTED",
          });
          return;
        }
      }
    } catch { /* ignore */ }

    const questions = await getAssessmentQuestions(assessmentId);
    if (!questions.length) {
      res.status(404).json({ error: "لا توجد أسئلة لهذا الاختبار بعد" });
      return;
    }

    let correct = 0;
    const review = questions.map((q, idx) => {
      const studentAnswer = answers?.[q.id] ?? answers?.[idx];
      const isCorrect = studentAnswer === q.correctAnswer;
      if (isCorrect) correct++;
      return {
        questionId: q.id,
        question: q.question,
        selectedOption: studentAnswer,
        correctOption: q.correctAnswer,
        isCorrect,
        explanation: q.explanation,
      };
    });

    const scorePercentage = Math.round((correct / questions.length) * 100);

    await supabaseQuery("assessment_attempts", {
      method: "POST",
      body: [
        {
          assessment_id: assessmentId,
          user_id: studentId,
          status: "مكتمل",
          score: scorePercentage,
          answers: review,
          completed_at: new Date().toISOString(),
        },
      ],
    });

    res.json({
      success: true,
      score: scorePercentage,
      totalQuestions: questions.length,
      correctAnswers: correct,
      review,
      message: scorePercentage >= 70 ? "مبارك! لقد اجتزت التقييم بنجاح وتفوق." : "أداء جيد، راجع الشروحات وأعد المحاولة لتحقيق درجات أعلى.",
    });
  } catch (err: any) {
    logger.error({ err }, "Error in POST /assessments/:id/attempt");
    res.status(500).json({ error: "تعذر تصحيح الاختبار" });
  }
});

// 7. Announcements
router.get("/announcements", async (_req, res) => {
  try {
    const { data } = await supabaseQuery<any[]>("announcements?published=eq.true&order=published_at.desc");
    const parsed = (data || []).map((a) => ({
      id: a.id,
      title: a.title,
      body: a.body,
      date: new Date(a.published_at || a.created_at).toLocaleDateString("ar-EG", { month: "short", day: "numeric" }),
      type: a.announcement_type || "إرشاد",
      audience: a.audience || "الجميع",
    }));

    res.json(ListAnnouncementsResponse.parse(parsed));
  } catch (err: any) {
    logger.error({ err }, "Error in GET /announcements");
    res.status(500).json({ error: "تعذر جلب الإعلانات" });
  }
});

// 8. Teacher Settings
router.get("/teacher/settings", requireAdmin, async (_req, res) => {
  try {
    const { data } = await supabaseQuery<any[]>("platform_settings?select=*&limit=1");
    const s = data?.[0] || {};
    const settings = {
      platformName: s.platform_name || "أرض اللغة",
      teacherName: s.teacher_name || "المعلم أحمد يحيى الأسطل",
      teacherBio: s.teacher_bio || "",
      teacherImageUrl: s.teacher_image_url || "/teacher-ahmed.jpg",
      signatureUrl: s.signature_url || "",
      accentColor: s.accent_color || "#d7b65e",
      semester: s.semester || "الفصل الأول",
      genderSplit: s.gender_split === true,
    };

    res.json(GetTeacherSettingsResponse.parse(settings));
  } catch (err: any) {
    logger.error({ err }, "Error in GET /teacher/settings");
    res.status(500).json({ error: "تعذر جلب إعدادات المنصة" });
  }
});

router.patch("/teacher/settings", requireAdmin, async (req, res) => {
  const parsed = UpdateTeacherSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  try {
    const updatePayload: Record<string, any> = { updated_at: new Date().toISOString() };
    if (parsed.data.platformName !== undefined) updatePayload.platform_name = parsed.data.platformName;
    if (parsed.data.teacherName !== undefined) updatePayload.teacher_name = parsed.data.teacherName;
    if (parsed.data.teacherBio !== undefined) updatePayload.teacher_bio = parsed.data.teacherBio;
    if (parsed.data.teacherImageUrl !== undefined) updatePayload.teacher_image_url = parsed.data.teacherImageUrl;
    if (parsed.data.signatureUrl !== undefined) updatePayload.signature_url = parsed.data.signatureUrl;
    if (parsed.data.accentColor !== undefined) updatePayload.accent_color = parsed.data.accentColor;
    if (parsed.data.semester !== undefined) updatePayload.semester = parsed.data.semester;
    if ((parsed.data as any).genderSplit !== undefined) updatePayload.gender_split = !!(parsed.data as any).genderSplit;

    try {
      await supabaseQuery("platform_settings?id=eq.true", {
        method: "PATCH",
        body: updatePayload,
      });
    } catch (patchErr) {
      // إذا كان عمود جديد غير موجود بعد في القاعدة، نعيد المحاولة بدونه حتى لا تفشل عملية الحفظ.
      if (updatePayload.semester !== undefined || updatePayload.gender_split !== undefined) {
        logger.warn({ err: patchErr }, "new settings column missing, retrying without it");
        const { semester, gender_split, ...rest } = updatePayload;
        await supabaseQuery("platform_settings?id=eq.true", { method: "PATCH", body: rest });
      } else {
        throw patchErr;
      }
    }

    const { data: updated } = await supabaseQuery<any[]>("platform_settings?select=*&limit=1");
    const s = updated?.[0] || {};

    const response = {
      platformName: s.platform_name || parsed.data.platformName || "أرض اللغة",
      teacherName: s.teacher_name || parsed.data.teacherName || "المعلم أحمد يحيى الأسطل",
      teacherBio: s.teacher_bio || parsed.data.teacherBio || "",
      teacherImageUrl: s.teacher_image_url || parsed.data.teacherImageUrl || "/teacher-ahmed.jpg",
      signatureUrl: s.signature_url || parsed.data.signatureUrl || "",
      accentColor: s.accent_color || parsed.data.accentColor || "#d7b65e",
      semester: s.semester || parsed.data.semester || "الفصل الأول",
      genderSplit: s.gender_split === true || (parsed.data as any).genderSplit === true,
    };

    res.json(UpdateTeacherSettingsResponse.parse(response));
  } catch (err: any) {
    logger.error({ err }, "Error in PATCH /teacher/settings");
    res.status(500).json({ error: "تعذر حفظ إعدادات المنصة" });
  }
});

// 8.5 إدارة الكتب المدرسية (المعلم يحدد كل شيء: الصف/الفصل/الغلاف/الملف)
router.get("/teacher/books", requireAdmin, async (_req, res) => {
  try {
    const { data, error } = await supabaseQuery<any[]>("books?order=sort_order.asc&limit=50");
    if (error) throw new Error(String(error));
    res.json(
      (data || []).map((b) => ({
        id: b.id,
        grade: b.grade || "",
        term: b.term || "",
        title: b.title || "",
        coverUrl: b.cover_url || "",
        pdfUrl: b.pdf_url || "",
        sortOrder: b.sort_order ?? 1,
      })),
    );
  } catch (err: any) {
    logger.error({ err }, "Error in GET /teacher/books");
    res.status(500).json({ error: "تعذر جلب الكتب" });
  }
});

router.post("/teacher/books", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.title?.trim()) {
      res.status(400).json({ error: "عنوان الكتاب مطلوب" });
      return;
    }
    const id = String(b.id || `book-${Date.now()}`).slice(0, 60);
    const full = {
      id,
      grade: b.grade || "الصف الثامن",
      term: b.term || "الفصل الأول",
      title: String(b.title).slice(0, 200),
      cover_url: b.coverUrl || b.cover_url || "",
      pdf_url: b.pdfUrl || b.pdf_url || "",
      sort_order: Number(b.sortOrder ?? b.sort_order) || 1,
    };
    const { error } = await supabaseQuery("books", { method: "POST", body: [full] });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تمت إضافة الكتاب!", id });
  } catch (err: any) {
    logger.error({ err }, "Error in POST /teacher/books");
    res.status(500).json({ error: "تعذر إضافة الكتاب" });
  }
});

router.patch("/teacher/books/:id", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const full: Record<string, any> = {};
    if (b.title !== undefined) full.title = String(b.title).slice(0, 200);
    if (b.grade !== undefined) full.grade = b.grade;
    if (b.term !== undefined) full.term = b.term;
    if (b.coverUrl !== undefined || b.cover_url !== undefined) full.cover_url = b.coverUrl ?? b.cover_url ?? "";
    if (b.pdfUrl !== undefined || b.pdf_url !== undefined) full.pdf_url = b.pdfUrl ?? b.pdf_url ?? "";
    if (b.sortOrder !== undefined || b.sort_order !== undefined) full.sort_order = Number(b.sortOrder ?? b.sort_order) || 1;
    const { error } = await supabaseQuery(`books?id=eq.${encodeURIComponent(String(req.params.id))}`, {
      method: "PATCH",
      body: full,
    });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تم حفظ الكتاب!" });
  } catch (err: any) {
    logger.error({ err }, "Error in PATCH /teacher/books");
    res.status(500).json({ error: "تعذر حفظ الكتاب" });
  }
});

router.delete("/teacher/books/:id", requireAdmin, async (req, res) => {
  try {
    const { error } = await supabaseQuery(`books?id=eq.${encodeURIComponent(String(req.params.id))}`, { method: "DELETE" });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تم حذف الكتاب!" });
  } catch (err: any) {
    logger.error({ err }, "Error in DELETE /teacher/books");
    res.status(500).json({ error: "تعذر حذف الكتاب" });
  }
});

// 9. Teacher Students
router.get("/teacher/students", requireAdmin, async (_req, res) => {
  try {
    const [{ data }, progressAvg, portalRes] = await Promise.all([
      supabaseQuery<any[]>("profiles?order=created_at.desc"),
      getStudentProgressAvg(),
      supabaseQuery<any[]>("student_portal_profiles?select=student_id,settings&limit=5000").catch(() => ({ data: [] })),
    ]);
    const intakeByUser: Record<string, any> = {};
    for (const r of portalRes?.data || []) {
      const fi = r?.settings?.foundationIntake;
      if (fi && r?.student_id) intakeByUser[r.student_id] = fi;
    }
    const parsed = (data || [])
      .filter((s) => s.role === "student")
      .map((s) => toStudentShape(s, progressAvg[s.id] || 0, undefined, intakeByUser[s.id] || null));

    res.json(ListStudentsResponse.parse(parsed));
  } catch (err: any) {
    logger.error({ err }, "Error in GET /teacher/students");
    res.status(500).json({ error: "تعذر جلب قائمة الطلاب" });
  }
});

// 9.05 تقرير الطلاب للكشف — يجمع كل المؤشرات دفعة واحدة (صف/مدرسة/جنس)
router.get("/teacher/students/report", requireAdmin, async (req, res) => {
  try {
    const q = (req.query || {}) as Record<string, string>;
    const grade = (q.grade || "").trim();
    const school = (q.school || "").trim();
    const gender = (q.gender || "").trim();

    const [profilesRes, lessonsRes, cpRes, subRes, attemptRes] = await Promise.all([
      supabaseQuery<any[]>("profiles?role=eq.student&order=full_name.asc&limit=2000"),
      // آخر إكمال درس لكل طالب (لحساب الدروس المكتملة وتاريخ آخر نشاط)
      supabaseQuery<any[]>("lesson_progress?select=user_id,completed_at,lesson_id&limit=20000"),
      supabaseQuery<any[]>("course_progress?select=user_id,progress&limit=20000"),
      supabaseQuery<any[]>("assignment_submissions?select=user_id,score,status&limit=20000"),
      supabaseQuery<any[]>(
        // ملاحظة: لا عمود total في assessment_attempts — طُلب مرة خطأً فكسر
        // الاستعلام كله (42703) وجعل متوسط الاختبارات فارغاً دائماً.
        "assessment_attempts?select=user_id,score,completed_at&limit=20000",
      ),
    ]);

    const lessonCount = new Map<string, Set<string>>();
    const lastLessonAt = new Map<string, string>();
    for (const r of lessonsRes.data || []) {
      if (!r.user_id) continue;
      if (r.lesson_id) {
        if (!lessonCount.has(r.user_id)) lessonCount.set(r.user_id, new Set());
        lessonCount.get(r.user_id)!.add(String(r.lesson_id));
      }
      const at = r.completed_at ? String(r.completed_at) : "";
      if (at && (!lastLessonAt.get(r.user_id) || at > lastLessonAt.get(r.user_id)!)) {
        lastLessonAt.set(r.user_id, at);
      }
    }
    const courseAvg = new Map<string, number>();
    for (const r of cpRes.data || []) {
      if (!r.user_id) continue;
      courseAvg.set(r.user_id, Number(r.progress) || 0);
    }
    const hw = new Map<string, { count: number; graded: number; sum: number; n: number }>();
    for (const r of subRes.data || []) {
      if (!r.user_id) continue;
      const cur = hw.get(r.user_id) || { count: 0, graded: 0, sum: 0, n: 0 };
      cur.count++;
      if (typeof r.score === "number") {
        cur.graded++;
        cur.sum += r.score;
        cur.n++;
      }
      hw.set(r.user_id, cur);
    }
    const exams = new Map<string, { count: number; sum: number; n: number }>();
    for (const r of attemptRes.data || []) {
      if (!r.user_id) continue;
      const cur = exams.get(r.user_id) || { count: 0, sum: 0, n: 0 };
      cur.count++;
      if (typeof r.score === "number") {
        cur.sum += r.score;
        cur.n++;
      }
      exams.set(r.user_id, cur);
    }

    let rows = (profilesRes.data || []).map((p) => {
      const h = hw.get(p.id);
      const e = exams.get(p.id);
      const completedLessons = lessonCount.get(p.id)?.size || 0;
      return {
        id: p.id,
        name: p.full_name || "",
        email: p.email || "",
        phone: p.phone || "",
        school: p.school || "",
        branch: p.branch || "",
        curriculum: detectStudentCurriculum(p),
        grade: p.grade || "",
        section: p.section || "",
        gender: p.gender || "",
        status: p.status || "نشط",
        studentNumber: p.student_number || "",
        createdAt: p.created_at || "",
        progress: Math.round(courseAvg.get(p.id) || 0),
        completedLessons,
        hwSubmitted: h?.count || 0,
        hwGraded: h?.graded || 0,
        hwAvg: h && h.n ? Math.round((h.sum / h.n) * 10) / 10 : null,
        examsTaken: e?.count || 0,
        examAvg: e && e.n ? Math.round((e.sum / e.n) * 10) / 10 : null,
        lastActive: lastLessonAt.get(p.id) || "",
      };
    });

    if (grade) rows = rows.filter((r) => r.grade === grade);
    if (school) rows = rows.filter((r) => r.school === school);
    if (gender) rows = rows.filter((r) => r.gender === gender);

    // القوائم تُبنى من الصفوف والمدارس المُدارة + ما في بيانات الطلاب فعلياً.
    // فلولا الدمج لما ظهر صفٌ جديد بلا طلاب ولا مدرسة بلا طلاب في الكشوف.
    const [{ data: managedGrades }, { data: managedSchools }] = await Promise.all([
      supabaseQuery<any[]>("grade_levels?order=sort_order.asc&limit=500"),
      supabaseQuery<any[]>("schools?order=sort_order.asc&limit=500"),
    ]);
    const allRows = (profilesRes.data || []).map((p) => ({
      school: p.school || "",
      grade: p.grade || "",
    }));
    const schools = [
      ...new Set([
        ...(managedSchools || []).filter((s: any) => s.is_active !== false).map((s: any) => s.name),
        ...allRows.map((r) => r.school),
      ].filter(Boolean)),
    ].sort((a, b) => a.localeCompare(b, "ar"));
    const grades = [
      ...new Set([
        ...(managedGrades || []).filter((g: any) => g.is_active !== false).map((g: any) => g.name),
        ...allRows.map((r) => r.grade),
      ].filter(Boolean)),
    ];

    res.json({
      success: true,
      generatedAt: new Date().toISOString(),
      students: rows,
      schools,
      grades,
    });
  } catch (err: any) {
    logger.error({ err }, "Error in GET /teacher/students/report");
    res.status(500).json({ error: "تعذر تجهيز كشف الطلاب" });
  }
});

// 9.06 دمج/تنظيف أسماء المدارس — يوحّد اسم غريب أو فارغ إلى مدرسة موجودة
router.post("/teacher/schools/merge", requireAdmin, async (req, res) => {
  try {
    const { from, to } = (req.body || {}) as { from?: string; to?: string };
    if (!from || !to) {
      res.status(400).json({ error: "حدّد المدرسة المصدر والوجهة" });
      return;
    }
    if (from === to) {
      res.status(400).json({ error: "المصدر والوجهة متطابقان" });
      return;
    }
    const { error } = await supabaseQuery(
      `profiles?school=eq.${encodeURIComponent(from)}`,
      { method: "PATCH", body: { school: to, updated_at: new Date().toISOString() } },
    );
    if (error) throw new Error(String(error));
    res.json({ success: true, message: `تم توحيد «${from}» إلى «${to}»` });
  } catch (err: any) {
    logger.error({ err }, "Error in POST /teacher/schools/merge");
    res.status(500).json({ error: "تعذر توحيد المدرسة" });
  }
});

// 9.1 Add Student
router.post("/teacher/students", requireAdmin, async (req, res) => {
  try {
    const { name, email, school, grade, section, gender, phone } = req.body;
    if (!name) {
      res.status(400).json({ error: "اسم الطالب مطلوب" });
      return;
    }

    const cleanEmail = String(email || "").trim().toLowerCase();
    const realEmail = isRealEmail(cleanEmail);

    if (realEmail) {
      const { data: existingProf } = await supabaseQuery<any[]>(
        `profiles?select=id&email=eq.${encodeURIComponent(cleanEmail)}&limit=1`,
      );
      if (existingProf?.[0]) {
        res.status(409).json({ error: "يوجد طالب مسجّل بهذا البريد الإلكتروني مسبقاً" });
        return;
      }
    }

    const baseStudent: Record<string, any> = {
      full_name: String(name).trim(),
      email: realEmail ? cleanEmail : `${Date.now()}@student.local`,
      school: school || DEFAULT_SCHOOL,
      grade: grade || "الصف العاشر",
      section: section || "أ",
      gender: gender || "طالب",
      phone: phone || "",
      role: "student",
      status: "نشط",
    };

    if (realEmail) {
      let authId = (await findAuthUserByEmail(cleanEmail))?.id;
      if (!authId) {
        const created = await createAuthUser({
          email: cleanEmail,
          metadata: {
            full_name: baseStudent.full_name,
            school: baseStudent.school,
            grade: baseStudent.grade,
            section: baseStudent.section,
            gender: baseStudent.gender,
            phone: baseStudent.phone,
          },
          pendingActivation: true,
        });
        if (!created.ok) {
          authId = (await findAuthUserByEmail(cleanEmail))?.id;
          if (!authId) {
            res.status(400).json({ error: created.error || "تعذر إنشاء حساب الطالب." });
            return;
          }
        } else {
          authId = created.user?.id;
        }
      }
      if (authId) baseStudent.id = authId;
    }

    const { error } = await supabaseQuery("profiles", {
      method: "POST",
      body: [baseStudent],
      headers: { Prefer: "resolution=merge-duplicates" },
    });
    if (error) throw new Error(String(error));

    res.json({ success: true, message: "تمت إضافة الطالب بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "Error in POST /teacher/students");
    res.status(500).json({ error: "تعذر إضافة الطالب" });
  }
});

// 9.2 Edit Student — تعديل كامل لبيانات الطالب
router.patch("/teacher/students/:id", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    if (b.name !== undefined && !String(b.name).trim()) {
      res.status(400).json({ error: "اسم الطالب مطلوب" });
      return;
    }
    const id = String(req.params.id);
    const { data: exists } = await supabaseQuery<any[]>(`profiles?id=eq.${encodeURIComponent(id)}&select=id&limit=1`);
    if (!exists?.[0]) {
      res.status(404).json({ error: "الطالب غير موجود في القاعدة — حدّث الصفحة وحاول مجدداً" });
      return;
    }
    const full: Record<string, any> = { updated_at: new Date().toISOString() };
    if (b.name !== undefined) full.full_name = String(b.name).trim();
    if (b.email !== undefined) full.email = String(b.email || "").trim();
    if (b.school !== undefined) full.school = String(b.school || "").trim();
    if (b.branch !== undefined) full.branch = String(b.branch || "").trim();
    if (b.grade !== undefined) full.grade = b.grade;
    if (b.section !== undefined) full.section = String(b.section || "").trim();
    if (b.gender !== undefined) full.gender = b.gender;
    if (b.phone !== undefined) full.phone = String(b.phone || "").trim();
    if (b.status !== undefined) full.status = b.status;
    if (b.avatarUrl !== undefined || b.avatar_url !== undefined) full.avatar_url = b.avatarUrl ?? b.avatar_url ?? "";
    const { error } = await supabaseQuery(`profiles?id=eq.${encodeURIComponent(String(req.params.id))}`, {
      method: "PATCH",
      body: full,
    });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تم حفظ بيانات الطالب بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "Error in PATCH /teacher/students/:id");
    res.status(500).json({ error: "تعذر حفظ بيانات الطالب" });
  }
});

// 9.3 Delete Student — حذف الطالب وبياناته (وحساب دخوله إن أمكن)
router.delete("/teacher/students/:id", requireAdmin, async (req, res) => {
  try {
    const id = String(req.params.id);
    const { data: exists } = await supabaseQuery<any[]>(`profiles?id=eq.${encodeURIComponent(id)}&select=id&limit=1`);
    if (!exists?.[0]) {
      res.status(404).json({ error: "الطالب غير موجود في القاعدة — حدّث الصفحة وحاول مجدداً" });
      return;
    }
    const { error } = await supabaseQuery(`profiles?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
    if (error) throw new Error(String(error));
    // محاولة حذف حساب الدخول من المصادقة (best-effort — لا تفشل الحذف إن تعذر)
    try {
      const base = SUPABASE_URL.replace(/\/+$/, "");
      const key =
        process.env.SUPABASE_SECRET_KEY ||
        process.env.SUPABASE_SERVICE_ROLE_KEY ||
        process.env.SUPABASE_KEY ||
        "";
      if (key) {
        await fetch(`${base}/auth/v1/admin/users/${encodeURIComponent(id)}`, {
          method: "DELETE",
          headers: { apikey: key, Authorization: `Bearer ${key}` },
        });
      }
    } catch { /* تجاهل — المهم حذف الملف */ }
    res.json({ success: true, message: "تم حذف الطالب وبياناته!" });
  } catch (err: any) {
    logger.error({ err }, "Error in DELETE /teacher/students/:id");
    res.status(500).json({ error: "تعذر حذف الطالب" });
  }
});

// 9.4 Change Student Password — تغيير كلمة سر حساب الطالب (المعلم فقط)
router.patch("/teacher/students/:id/password", requireAdmin, async (req, res) => {
  try {
    const id = String(req.params.id);
    const password = String(req.body?.password || "");
    if (password.length < 6) {
      res.status(400).json({ error: "كلمة السر 6 أحرف على الأقل" });
      return;
    }
    const { data: exists } = await supabaseQuery<any[]>(`profiles?id=eq.${encodeURIComponent(id)}&select=id&limit=1`);
    if (!exists?.[0]) {
      res.status(404).json({ error: "الطالب غير موجود في القاعدة" });
      return;
    }
    const base = SUPABASE_URL.replace(/\/+$/, "");
    const key =
      process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_KEY ||
      "";
    if (!key) {
      res.status(500).json({ error: "مفتاح الخدمة غير مهيأ في السيرفر (SUPABASE_SECRET_KEY) — أضفه ثم أعد التشغيل" });
      return;
    }
    const response = await fetch(`${base}/auth/v1/admin/users/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({ password }),
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      throw new Error(String((data as any)?.msg ?? (data as any)?.message ?? `Auth error ${response.status}`));
    }
    res.json({ success: true, message: "تم تغيير كلمة سر الطالب بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "Error in PATCH /teacher/students/:id/password");
    res.status(500).json({ error: err?.message || "تعذر تغيير كلمة السر" });
  }
});

// ───────────────────────────── حساب دخول المعلم ─────────────────────────────

// حالة الحساب: البريد + بريد الإدارة + هل Google مربوط؟
router.get("/teacher/account", requireAdmin, async (req, res) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    let adminEmail = "";
    try {
      const { data } = await supabaseQuery<any[]>("platform_settings?select=admin_email&limit=1");
      adminEmail = String(data?.[0]?.admin_email || "").trim();
    } catch { /* العمود غير موجود بعد — نفّذ sql_admin_account.sql */ }
    let googleLinked: boolean | null = null;
    try {
      const key = serviceKey();
      if (key) {
        const r = await fetch(`${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/admin/users/${encodeURIComponent(auth.userId)}`, {
          headers: { apikey: key, Authorization: `Bearer ${key}` },
        });
        if (r.ok) {
          const u = (await r.json().catch(() => ({}))) as any;
          const ids = Array.isArray(u?.identities) ? u.identities : [];
          googleLinked = ids.some((i: any) => String(i?.provider || "").toLowerCase() === "google");
        }
      }
    } catch { /* تجاهل */ }
    res.json({ email: auth.email || "", adminEmail, googleLinked });
  } catch (err: any) {
    logger.error({ err }, "Error in GET /teacher/account");
    res.status(500).json({ error: "تعذر جلب بيانات الحساب" });
  }
});

// تغيير كلمة سر المعلم نفسه (يشترط الحالية)
router.patch("/teacher/account/password", requireAdmin, async (req, res) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const currentPassword = String(req.body?.currentPassword || "");
    const newPassword = String(req.body?.newPassword || "");
    if (newPassword.length < 6) {
      res.status(400).json({ error: "كلمة السر الجديدة 6 أحرف على الأقل" });
      return;
    }
    if (!auth.email) {
      res.status(400).json({ error: "لا يوجد بريد مرتبط بحسابك" });
      return;
    }
    // تحقق من الحالية بتسجيل دخول تجريبي
    const anon =
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.SUPABASE_SECRET_KEY ||
      "";
    const verify = await fetch(`${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: anon, Authorization: `Bearer ${anon}` },
      body: JSON.stringify({ email: auth.email, password: currentPassword }),
    });
    if (!verify.ok) {
      res.status(401).json({ error: "كلمة السر الحالية غير صحيحة" });
      return;
    }
    const key = serviceKey();
    if (!key) {
      res.status(500).json({ error: "مفتاح الخدمة غير مهيأ في السيرفر (SUPABASE_SECRET_KEY)" });
      return;
    }
    const upd = await fetch(`${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/admin/users/${encodeURIComponent(auth.userId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify({ password: newPassword }),
    });
    if (!upd.ok) throw new Error(`Auth error ${upd.status}`);
    res.json({ success: true, message: "تم تغيير كلمة سرك بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "Error in PATCH /teacher/account/password");
    res.status(500).json({ error: err?.message || "تعذر تغيير كلمة السر" });
  }
});

// هوية الإدارة لنفسها: الاسم والصورة في بوابة الإدارة فقط
// (هوية المنصة العامة — اسم الأستاذ وصورته في الصفحة الرئيسية — تبقى كما هي)
router.patch("/teacher/account/profile", requireAdmin, async (req, res) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    const fullName = String(body.fullName ?? "").trim();
    const avatarUrl = String(body.avatarUrl ?? "").trim();
    if (fullName) payload.full_name = fullName;
    if (avatarUrl) payload.avatar_url = avatarUrl;
    if (!fullName && !avatarUrl) {
      res.status(400).json({ error: "لا يوجد ما يُحفظ." });
      return;
    }
    const { error } = await supabaseQuery(`profiles?id=eq.${encodeURIComponent(auth.userId)}`, {
      method: "PATCH",
      body: payload,
    });
    if (error) {
      logger.error({ error }, "Failed to update admin profile identity");
      res.status(500).json({ error: "تعذر حفظ الهوية" });
      return;
    }
    // الاسم أيضاً في بيانات المصادقة — حتى يظهر فوراً في كل مكان
    if (fullName) {
      try {
        const key = serviceKey();
        if (key) {
          await fetch(`${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/admin/users/${encodeURIComponent(auth.userId)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
            body: JSON.stringify({ user_metadata: { full_name: fullName } }),
          });
        }
      } catch { /* تجاهل — البروفايل محفوظ أصلاً */ }
    }
    res.json({ success: true, message: "تم حفظ هويتك ✓" });
  } catch (err: any) {
    logger.error({ err }, "Error in PATCH /teacher/account/profile");
    res.status(500).json({ error: "تعذر حفظ الهوية" });
  }
});

// حفظ بريد الإدارة + حذف أي حساب طالب سابق بنفس البريد (Google للمعلم فقط)
router.patch("/teacher/account/email", requireAdmin, async (req, res) => {
  try {
    const adminEmail = String(req.body?.adminEmail || "").trim().toLowerCase();
    if (!adminEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) {
      res.status(400).json({ error: "اكتب بريد Gmail صحيحاً" });
      return;
    }
    let cleanedProfiles = 0;
    let cleanedAuth = 0;
    try {
      // 1) احذف بروفايلات الطلاب بنفس البريد
      const { data: dupes } = await supabaseQuery<any[]>(
        `profiles?email=eq.${encodeURIComponent(adminEmail)}&select=id,role&limit=50`,
      );
      for (const d of dupes || []) {
        if (String(d.role || "").toLowerCase() === "student") {
          const r = await supabaseQuery(`profiles?id=eq.${encodeURIComponent(d.id)}`, { method: "DELETE" });
          if (!r.error) cleanedProfiles++;
        }
      }
      // 2) احذف حسابات الدخول بنفس البريد (best-effort)
      const key = serviceKey();
      if (key) {
        try {
          const lr = await fetch(
            `${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/admin/users?per_page=200`,
            { headers: { apikey: key, Authorization: `Bearer ${key}` } },
          );
          if (lr.ok) {
            const lu = (await lr.json().catch(() => ({}))) as any;
            const users = Array.isArray(lu?.users) ? lu.users : [];
            for (const u of users) {
              if (String(u?.email || "").toLowerCase() === adminEmail) {
                const dr = await fetch(
                  `${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/admin/users/${encodeURIComponent(String(u.id))}`,
                  { method: "DELETE", headers: { apikey: key, Authorization: `Bearer ${key}` } },
                );
                if (dr.ok) cleanedAuth++;
              }
            }
          }
        } catch { /* تجاهل */ }
      }
    } catch (err) {
      logger.warn({ err }, "Admin email cleanup partial failure");
    }
    // 3) احفظ بريد الإدارة
    const { error } = await supabaseQuery("platform_settings?id=eq.true", {
      method: "PATCH",
      body: { admin_email: adminEmail, updated_at: new Date().toISOString() },
    });
    if (error) {
      const msg = String(error);
      if (/column|schema cache|Could not find/i.test(msg)) {
        res.status(500).json({
          error: `نُظفت الحسابات المكررة (${cleanedProfiles}) لكن حفظ البريد يحتاج تنفيذ ملف sql_admin_account.sql أولاً`,
        });
        return;
      }
      throw new Error(msg);
    }
    res.json({
      success: true,
      message: `تم اعتماد ${adminEmail} بريداً للإدارة ✓ وحُذف ${cleanedProfiles} حساب طالب و${cleanedAuth} حساب دخول بنفس البريد — سجّل به عبر Google لتدخل كمعلم مباشرة.`,
      cleanedProfiles,
      cleanedAuth,
    });
  } catch (err: any) {
    logger.error({ err }, "Error in PATCH /teacher/account/email");
    res.status(500).json({ error: err?.message || "تعذر حفظ بريد الإدارة" });
  }
});

// 10. Teacher Content Creation
router.post("/teacher/courses", requireAdmin, async (req, res) => {
  try {
    const { title, description, lessons, duration, color } = req.body;
    await supabaseQuery("courses", {
      method: "POST",
      body: [
        {
          title: title || "وحدة تعليمية جديدة",
          description: description || "",
          lessons_count: parseInt(lessons, 10) || 4,
          duration: duration || "3 ساعات",
          color: color || "#a85d3d",
          published: true,
        },
      ],
    });
    res.json({ success: true, message: "تمت إضافة الوحدة التعليمية بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "Error in POST /teacher/courses");
    res.status(500).json({ error: "تعذر إنشاء الوحدة" });
  }
});

router.post("/teacher/assignments", requireAdmin, async (req, res) => {
  try {
    const { title, description, unit, dueDate, points, grade, section } = req.body;
    const courseId = firstUuid(req.body?.courseId, req.body?.course_id);
    const lessonId = firstUuid(req.body?.lessonId, req.body?.lesson_id);
    const images = Array.isArray(req.body?.images) ? req.body.images.filter((u: unknown) => String(u || "").trim()) : [];
    const full = {
      title: title || "واجب جديد",
      description: description || "",
      unit: unit || "الوحدة الأولى",
      course_id: courseId,
      lesson_id: lessonId,
      images,
      due_date: dateOrNull(dueDate, new Date(Date.now() + 86400000 * 7).toISOString().split("T")[0]),
      points: parseInt(points, 10) || 20,
      published: true,
      grade: grade || "الجميع",
      section: section || "الجميع",
      school: String(req.body?.school ?? "").trim(),
    };
    let r = await supabaseQuery("assignments", { method: "POST", body: [full] });
    if (r.error && /column|schema cache|Could not find/i.test(String(r.error))) {
      // القاعدة قبل صور الواجبات وربط الدروس — نعيد المحاولة بدونهما
      const { lesson_id: _l, course_id: _c, images: _i, ...withoutNew } = full;
      r = await supabaseQuery("assignments", { method: "POST", body: [withoutNew] });
    }
    if (r.error && /column|schema cache|Could not find/i.test(String(r.error))) {
      // القاعدة قبل v5 — نعيد المحاولة بالحقول الأساسية
      const { grade: _g, section: _s, course_id: _cc, lesson_id: _ll, images: _ii, ...base } = full;
      r = await supabaseQuery("assignments", { method: "POST", body: [base] });
    }
    if (r.error) throw new Error(String(r.error));
    res.json({ success: true, message: "تمت إضافة الواجب بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "Error in POST /teacher/assignments");
    res.status(500).json({ error: saveError(err, "تعذر إنشاء الواجب") });
  }
});

router.post("/teacher/assessments", requireAdmin, async (req, res) => {
  try {
    const { title, questions, duration, date } = req.body;
    await supabaseQuery("assessments", {
      method: "POST",
      body: [
        {
          title: title || "تقييم جديد",
          questions_count: parseInt(questions, 10) || 5,
          duration: duration || "20 دقيقة",
          available_date: date || new Date().toISOString().split("T")[0],
          published: true,
        },
      ],
    });
    res.json({ success: true, message: "تمت إضافة التقييم بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "Error in POST /teacher/assessments");
    res.status(500).json({ error: "تعذر إنشاء التقييم" });
  }
});

// 11. Student Profile Update
router.patch("/student/profile", requireAuth, async (req, res) => {
  try {
    const { id, name, school, branch, grade, section, phone } = req.body;
    const targetId = await resolveStudentId(id, req);
    if (!targetId) {
      res.status(404).json({ error: "لم يتم العثور على الطالب النشط" });
      return;
    }

    const updatePayload: Record<string, any> = { updated_at: new Date().toISOString() };
    if (name) updatePayload.full_name = name;
    if (school) updatePayload.school = school;
    if (branch) updatePayload.branch = branch;
    if (grade) updatePayload.grade = grade;
    if (section) updatePayload.section = section;
    if (phone !== undefined) updatePayload.phone = phone;

    await supabaseQuery(`profiles?id=eq.${targetId}`, {
      method: "PATCH",
      body: updatePayload,
    });

    res.json({ success: true, message: "تم تحديث الملف الشخصي بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "Error in PATCH /student/profile");
    res.status(500).json({ error: "تعذر تحديث الملف الشخصي" });
  }
});

export { getAdminEmails, getOwnerEmail };
// 9.07 صفحة صف واحد — بطاقة مفصّلة لكل مدرسة داخل الصف (طلاب/طالبات)
router.get("/teacher/students/grade-page", requireAdmin, async (req, res) => {
  try {
    const grade = String((req.query as Record<string, string>)?.grade || "").trim();
    if (!grade) {
      res.status(400).json({ error: "حدّد الصف المطلوب" });
      return;
    }
    const { data } = await supabaseQuery<any[]>(
      `profiles?role=eq.student&grade=eq.${encodeURIComponent(grade)}&order=school.asc&limit=2000`,
    );
    const rows = (data || []).map((p) => ({
      id: p.id,
      name: p.full_name || "",
      email: p.email || "",
      phone: p.phone || "",
      school: p.school || "",
      grade: p.grade || grade,
      section: p.section || "",
      gender: p.gender || "",
      status: p.status || "نشط",
      studentNumber: p.student_number || "",
      createdAt: p.created_at || "",
      progress: 0,
      completedLessons: 0,
      hwSubmitted: 0,
      hwGraded: 0,
      hwAvg: null,
      examsTaken: 0,
      examAvg: null,
      lastActive: "",
    }));
    res.json({ success: true, grade, students: rows });
  } catch (err: any) {
    logger.error({ err }, "Error in GET /teacher/students/grade-page");
    res.status(500).json({ error: "تعذر جلب طلاب الصف" });
  }
});

export default router;
