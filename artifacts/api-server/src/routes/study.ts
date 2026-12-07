import { Router, type IRouter } from "express";
import { supabaseQuery } from "../lib/supabase";
import { uploadFile } from "../lib/imagekit";
import { getStudentProfile, getSplitMap, itemVisible, deadlineState } from "./curriculum";
import { requireAuth, requireAdmin, resolveAuth, isStaffRole, type AuthedRequest } from "../middlewares/auth";
import { logger } from "../lib/logger";

const router: IRouter = Router();

/**
 * معرّف الطالب: مما ترسله الواجهة، وإلا من جلسة المتصفح — مع تجديد صامت
 * عند تقادم توكن الوصول.
 * الاعتماد على معرّف الواجهة وحده يُفرغ القوائم في حالتين متكررتين على الهاتف:
 * أن يسبق التحميلُ جاهزيةَ لوحة الطالب (فلا معرّف بعد)، وأن يجمّد كروم أندرويد
 * التبويب في الخلفية فتنتهي توكن الساعة قبل أن تنعشها الواجهة — فتبقى الوحدات
 * ظاهرة لأنها لا تحتاج الجلسة، بينما تختفي الواجبات والدفاتر والمهام.
 */
export async function resolveStudentIdFromRequest(
  req: any,
  res: any,
  requested?: string,
): Promise<string | undefined> {
  const auth = await resolveAuth(req, res);
  if (!auth?.userId) return undefined;
  const fromClient = String(requested || "").trim();
  // فقط المعلم/الإدارة يمكنه تمرير معرّف طالب آخر؛ الطالب يرى ويعدّل حسابه فقط
  if (fromClient && isStaffRole(auth.role)) {
    return fromClient;
  }
  return auth.userId;
}

// ============================================================================
// الملخصات + تكملة الدفتر (صور الدفاتر)
// يتطلب تنفيذ sql_curriculum_v3.sql — وبدونه تُرجع القوائم فارغة ورسالة واضحة
// ============================================================================

const enc = (v: string | string[] | undefined): string =>
  encodeURIComponent(Array.isArray(v) ? v[0] ?? "" : v ?? "");
const V3_HINT = "نفّذ ملف sql_curriculum_v3.sql في Supabase SQL Editor أولاً";

/**
 * تاريخ آمن لقاعدة البيانات: حقل <input type="date"> غير المعبّأ يرسل
 * سلسلة فارغة، وPostgres يرفضها لـ DATE فيسقط الحفظ كله. نحوّلها إلى
 * null (بلا موعد) أو نتركها كما هي إن كانت تاريخاً صحيحاً.
 */
export function dateOrNull(v: unknown, fallback: string | null = null): string | null {
  const s = String(v ?? "").trim();
  if (!s) return fallback;
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : fallback;
}

/**
 * معرّف UUID آمن: محدد الوحدة/الدرس في الواجهة يبدأ فارغاً ("")، و
 * Postgres يرفض السلسلة الفارغة لعمود UUID. نحوّلها إلى null (بلا ربط).
 */
export function uuidOrNull(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ? s : null;
}

/** يختار أول قيمة صالحة من قائمة (يرفض الفارغ وغير الـ UUID) */
export function firstUuid(...vals: unknown[]): string | null {
  for (const v of vals) {
    const u = uuidOrNull(v);
    if (u) return u;
  }
  return null;
}

/**
 * رسالة خطأ تشخّص نفسها: تكشف سبب فشل الحفظ الحقيقي (عمود ناقص، تكرار،
 * ...) بدل جملة عامة عديمة الفائدة. نقصّها إلى 180 حرفاً فلا تتسرب بيانات.
 */
export function saveError(err: any, prefix: string): string {
  const raw = String(err?.message ?? err ?? "").trim();
  const pg = raw.match(/"message"\s*:\s*"([^"]+)"/);
  const detail = (pg ? pg[1] : raw).replace(/\\n/g, " ").slice(0, 180);
  if (/column\s+\S+|schema cache|PGRST204/i.test(detail)) {
    return `${prefix} — قاعدة البيانات ناقصة العمود المطلوب. نفّذ ملفات SQL (${detail})`;
  }
  if (/constraint|duplicate key|23505/i.test(detail)) return `${prefix} — تكرار: ${detail}`;
  return detail ? `${prefix} — ${detail}` : prefix;
}

/* ---------------- الملخصات ---------------- */

function summaryToJson(s: any) {
  return {
    id: s.id,
    title: s.title,
    description: s.description || "",
    content: s.content || "",
    summaryType: s.summary_type || "ملخص",
    grade: s.grade || "الصف العاشر",
    term: s.term || "الفصل الأول",
    unitTitle: s.unit_title || "",
    courseId: s.course_id || null,
    coverUrl: s.cover_url || "",
    fileUrl: s.file_url || "",
    published: s.published !== false,
    sortOrder: s.sort_order ?? 1,
    section: s.section || "الجميع",
    school: s.school || "",
  };
}

router.get("/curriculum/summaries", async (req, res) => {
  try {
    const { grade, term, student_id } = req.query as { grade?: string; term?: string; student_id?: string };
    let endpoint = "summaries?order=sort_order.asc&limit=200";
    if (grade) endpoint += `&grade=eq.${enc(grade)}`;
    if (term) endpoint += `&term=eq.${enc(term)}`;
    const { data, error } = await supabaseQuery<any[]>(endpoint);
    if (error) throw new Error(String(error));
    let list = (data || []).filter((s) => s.published !== false).map(summaryToJson);
    // بلا جلسة طالب لا نكشف بنود صف/مدرسة أخرى — القائمة تُفرَّغ.
    const sid = await resolveStudentIdFromRequest(req, res, student_id);
    if (!sid) {
      res.json([]);
      return;
    }
    {
      const [profile, splitMap] = await Promise.all([getStudentProfile(sid), getSplitMap()]);
      if (!profile) {
        res.json([]);
        return;
      }
      if (!isStaffRole(profile.role)) {
        list = list.filter((s) => itemVisible(s.grade, s.section, profile.grade, profile.gender, splitMap, s.school, profile.school));
      }
    }
    res.json(list);
  } catch (err: any) {
    logger.error({ err }, "GET /curriculum/summaries failed");
    res.json([]);
  }
});

router.get("/teacher/curriculum/summaries", requireAdmin, async (req, res) => {
  try {
    const { grade, term } = req.query as { grade?: string; term?: string };
    let endpoint = "summaries?order=sort_order.asc&limit=200";
    if (grade) endpoint += `&grade=eq.${enc(grade)}`;
    if (term) endpoint += `&term=eq.${enc(term)}`;
    const { data, error } = await supabaseQuery<any[]>(endpoint);
    if (error) throw new Error(String(error));
    res.json((data || []).map(summaryToJson));
  } catch (err: any) {
    logger.error({ err }, "GET teacher summaries failed");
    res.status(500).json({ error: "تعذر جلب الملخصات — " + V3_HINT });
  }
});

router.post("/teacher/curriculum/summaries", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.title) {
      res.status(400).json({ error: "عنوان الملخص مطلوب" });
      return;
    }
    const { error } = await supabaseQuery("summaries", {
      method: "POST",
      body: [{
        title: b.title,
        description: b.description || "",
        content: b.content || "",
        summary_type: b.summaryType || b.summary_type || "ملخص",
        grade: b.grade || "الصف العاشر",
        term: b.term || "الفصل الأول",
        unit_title: b.unitTitle || b.unit_title || "",
        course_id: firstUuid(b.courseId, b.course_id),
        cover_url: b.coverUrl || b.cover_url || "",
        file_url: b.fileUrl || b.file_url || "",
        section: b.section || "الجميع",
        published: b.published !== false,
        sort_order: Number(b.sortOrder ?? b.sort_order) || 1,
      }],
    });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تمت إضافة الملخص بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "POST summary failed");
    res.status(500).json({ error: "تعذر حفظ الملخص — " + V3_HINT });
  }
});

router.patch("/teacher/curriculum/summaries/:id", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const full: Record<string, any> = { updated_at: new Date().toISOString() };
    if (b.title !== undefined) full.title = b.title;
    if (b.description !== undefined) full.description = b.description;
    if (b.content !== undefined) full.content = b.content;
    if (b.summaryType !== undefined || b.summary_type !== undefined) full.summary_type = b.summaryType ?? b.summary_type;
    if (b.grade !== undefined) full.grade = b.grade;
    if (b.term !== undefined) full.term = b.term;
    if (b.unitTitle !== undefined || b.unit_title !== undefined) full.unit_title = b.unitTitle ?? b.unit_title ?? "";
    if (b.courseId !== undefined || b.course_id !== undefined) full.course_id = firstUuid(b.courseId, b.course_id);
    if (b.coverUrl !== undefined || b.cover_url !== undefined) full.cover_url = b.coverUrl ?? b.cover_url ?? "";
    if (b.fileUrl !== undefined || b.file_url !== undefined) full.file_url = b.fileUrl ?? b.file_url ?? "";
    if (b.section !== undefined) full.section = b.section || "الجميع";
    if (b.school !== undefined) full.school = String(b.school || "").trim();
    if (b.published !== undefined) full.published = !!b.published;
    if (b.sortOrder !== undefined || b.sort_order !== undefined) full.sort_order = Number(b.sortOrder ?? b.sort_order) || 1;
    const { error } = await supabaseQuery(`summaries?id=eq.${enc(req.params.id)}`, { method: "PATCH", body: full });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تم حفظ الملخص!" });
  } catch (err: any) {
    logger.error({ err }, "PATCH summary failed");
    res.status(500).json({ error: "تعذر حفظ الملخص" });
  }
});

router.delete("/teacher/curriculum/summaries/:id", requireAdmin, async (req, res) => {
  try {
    const { error } = await supabaseQuery(`summaries?id=eq.${enc(req.params.id)}`, { method: "DELETE" });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تم حذف الملخص!" });
  } catch (err: any) {
    logger.error({ err }, "DELETE summary failed");
    res.status(500).json({ error: "تعذر حذف الملخص" });
  }
});

/* ---------------- مهام تكملة الدفتر ---------------- */

/** أسماء الدروس المرتبطة بمهام معطاة */
async function lessonTitlesFor(ids: (string | null)[]): Promise<Record<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean))] as string[];
  if (!uniq.length) return {};
  try {
    const { data } = await supabaseQuery<any[]>(
      `lessons?id=in.(${uniq.map(enc).join(",")})&select=id,title&limit=200`,
    );
    const map: Record<string, string> = {};
    for (const l of data || []) map[l.id] = l.title;
    return map;
  } catch {
    return {};
  }
}

function taskToJson(t: any, mySubmission?: any, lessonTitles: Record<string, string> = {}) {
  let requirements: any[] = [];
  try {
    requirements = Array.isArray(t.requirements) ? t.requirements : JSON.parse(t.requirements || "[]");
  } catch {
    requirements = [];
  }
  return {
    id: t.id,
    title: t.title,
    description: t.description || "",
    grade: t.grade || "الصف العاشر",
    term: t.term || "الفصل الأول",
    unitTitle: t.unit_title || "",
    courseId: t.course_id || null,
    lessonId: t.lesson_id || null,
    lessonTitle: (t.lesson_id && lessonTitles[t.lesson_id]) || "",
    requirements,
    dueDate: t.due_date || "",
    points: t.points ?? 10,
    published: t.published !== false,
    section: t.section || "الجميع",
    school: t.school || "",
    myStatus: mySubmission?.status || null,
    myScore: mySubmission?.score ?? null,
    myFeedback: mySubmission?.feedback || "",
    submissionsCount: t.submissionsCount ?? undefined,
  };
}

router.get("/curriculum/notebooks", async (req, res) => {
  try {
    const { grade, term, student_id } = req.query as { grade?: string; term?: string; student_id?: string };
    const sid = await resolveStudentIdFromRequest(req, res, student_id);
    let endpoint = "notebook_tasks?order=created_at.desc&limit=200";
    if (grade) endpoint += `&grade=eq.${enc(grade)}`;
    if (term) endpoint += `&term=eq.${enc(term)}`;
    const { data, error } = await supabaseQuery<any[]>(endpoint);
    if (error) throw new Error(String(error));
    let subs: Record<string, any> = {};
    let profile: { grade: string; gender: string | null; school: string; role: string } | null = null;
    let splitMap: Record<string, boolean> = {};
    if (sid) {
      const ids = (data || []).map((t) => t.id);
      if (ids.length) {
        const { data: sdata } = await supabaseQuery<any[]>(
          `notebook_submissions?user_id=eq.${enc(sid)}&select=task_id,status,score,feedback&limit=200`,
        );
        for (const s of sdata || []) subs[s.task_id] = s;
      }
      [profile, splitMap] = await Promise.all([getStudentProfile(sid), getSplitMap()]);
    }
    const lessonTitles = await lessonTitlesFor((data || []).map((t) => t.lesson_id));
    let list = (data || []).filter((t) => t.published !== false).map((t) => taskToJson(t, subs[t.id], lessonTitles));
    // بلا جلسة طالب لا نكشف دفاتر صف/مدرسة أخرى — القائمة تُفرَّغ.
    if (!profile) {
      res.json([]);
      return;
    }
    // الإدارة تراعي كل الصفوف: لا صفّ لها يفلَر به، وإلا فرغت قائمة الطالب/المعلم.
    if (!isStaffRole(profile.role)) {
      list = list.filter((t) => itemVisible(t.grade, t.section, profile!.grade, profile!.gender, splitMap, t.school, profile!.school));
    }
    res.json(list);
  } catch (err: any) {
    logger.error({ err }, "GET /curriculum/notebooks failed");
    res.json([]);
  }
});

router.get("/teacher/curriculum/notebooks", requireAdmin, async (req, res) => {
  try {
    const { grade, term } = req.query as { grade?: string; term?: string };
    let endpoint = "notebook_tasks?order=created_at.desc&limit=200";
    if (grade) endpoint += `&grade=eq.${enc(grade)}`;
    if (term) endpoint += `&term=eq.${enc(term)}`;
    const { data, error } = await supabaseQuery<any[]>(endpoint);
    if (error) throw new Error(String(error));
    const { data: allSubs } = await supabaseQuery<any[]>("notebook_submissions?select=task_id&limit=2000");
    const counts: Record<string, number> = {};
    for (const s of allSubs || []) counts[s.task_id] = (counts[s.task_id] || 0) + 1;
    const lessonTitles = await lessonTitlesFor((data || []).map((t) => t.lesson_id));
    res.json((data || []).map((t) => ({ ...taskToJson(t, undefined, lessonTitles), submissionsCount: counts[t.id] || 0 })));
  } catch (err: any) {
    logger.error({ err }, "GET teacher notebooks failed");
    res.status(500).json({ error: "تعذر جلب مهام الدفتر — " + V3_HINT });
  }
});

router.post("/teacher/curriculum/notebooks", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.title) {
      res.status(400).json({ error: "عنوان المهمة مطلوب" });
      return;
    }
    const requirements = Array.isArray(b.requirements)
      ? b.requirements.filter((r: any) => r?.label?.trim()).slice(0, 20).map((r: any) => ({
          label: String(r.label).slice(0, 200),
          kind: r.kind || "كتابة",
          place: String(r.place || "").slice(0, 120),
        }))
      : [];
    const { error } = await supabaseQuery("notebook_tasks", {
      method: "POST",
      body: [{
        title: b.title,
        description: b.description || "",
        grade: b.grade || "الصف العاشر",
        term: b.term || "الفصل الأول",
        unit_title: b.unitTitle || b.unit_title || "",
        course_id: firstUuid(b.courseId, b.course_id),
        lesson_id: firstUuid(b.lessonId, b.lesson_id),
        requirements,
        due_date: dateOrNull(b.dueDate ?? b.due_date),
        points: Number(b.points) || 10,
        section: b.section || "الجميع",
        published: b.published !== false,
        school: String(b.school || "").trim(),
      }],
    });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تم إنشاء مهمة الدفتر بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "POST notebook task failed");
    res.status(500).json({ error: saveError(err, "تعذر إنشاء المهمة") });
  }
});

router.patch("/teacher/curriculum/notebooks/:id", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const full: Record<string, any> = { updated_at: new Date().toISOString() };
    if (b.title !== undefined) full.title = b.title;
    if (b.description !== undefined) full.description = b.description;
    if (b.grade !== undefined) full.grade = b.grade;
    if (b.term !== undefined) full.term = b.term;
    if (b.unitTitle !== undefined || b.unit_title !== undefined) full.unit_title = b.unitTitle ?? b.unit_title ?? "";
    if (b.courseId !== undefined || b.course_id !== undefined) full.course_id = firstUuid(b.courseId, b.course_id);
    if (b.lessonId !== undefined || b.lesson_id !== undefined) full.lesson_id = firstUuid(b.lessonId, b.lesson_id);
    if (b.requirements !== undefined) {
      full.requirements = Array.isArray(b.requirements)
        ? b.requirements.filter((r: any) => r?.label?.trim()).slice(0, 20).map((r: any) => ({
            label: String(r.label).slice(0, 200),
            kind: r.kind || "كتابة",
            place: String(r.place || "").slice(0, 120),
          }))
        : [];
    }
    if (b.dueDate !== undefined || b.due_date !== undefined) full.due_date = dateOrNull(b.dueDate ?? b.due_date);
    if (b.points !== undefined) full.points = Number(b.points) || 10;
    if (b.section !== undefined) full.section = b.section || "الجميع";
    if (b.school !== undefined) full.school = String(b.school || "").trim();
    if (b.published !== undefined) full.published = !!b.published;
    const { error } = await supabaseQuery(`notebook_tasks?id=eq.${enc(req.params.id)}`, { method: "PATCH", body: full });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تم حفظ المهمة!" });
  } catch (err: any) {
    logger.error({ err }, "PATCH notebook task failed");
    res.status(500).json({ error: saveError(err, "تعذر حفظ المهمة") });
  }
});

router.delete("/teacher/curriculum/notebooks/:id", requireAdmin, async (req, res) => {
  try {
    const { error } = await supabaseQuery(`notebook_tasks?id=eq.${enc(req.params.id)}`, { method: "DELETE" });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تم حذف المهمة وتسليماتها!" });
  } catch (err: any) {
    logger.error({ err }, "DELETE notebook task failed");
    res.status(500).json({ error: "تعذر حذف المهمة" });
  }
});

/** تسليمات مهمة مع أسماء الطلاب */
router.get("/teacher/curriculum/notebooks/:id/submissions", requireAdmin, async (req, res) => {
  try {
    const { data, error } = await supabaseQuery<any[]>(
      `notebook_submissions?task_id=eq.${enc(req.params.id)}&order=submitted_at.desc&limit=500`,
    );
    if (error) throw new Error(String(error));
    const userIds = [...new Set((data || []).map((s) => s.user_id))];
    let names: Record<string, any> = {};
    if (userIds.length) {
      const { data: profiles } = await supabaseQuery<any[]>(
        `profiles?id=in.(${userIds.map(enc).join(",")})&select=id,full_name,grade,section,school,avatar_url&limit=500`,
      );
      for (const p of profiles || []) names[p.id] = p;
    }
    res.json(
      (data || []).map((s) => {
        let checks: any[] = [];
        try {
          checks = Array.isArray(s.checks) ? s.checks : JSON.parse(s.checks || "[]");
        } catch {
          checks = [];
        }
        return {
        id: s.id,
        photos: Array.isArray(s.photos) ? s.photos : [],
        note: s.note || "",
        status: s.status || "مسلّم",
        score: s.score ?? null,
        feedback: s.feedback || "",
        checks,
        submittedAt: s.submitted_at,
        student: {
          id: s.user_id,
          name: names[s.user_id]?.full_name || "طالب",
          grade: names[s.user_id]?.grade || "",
          section: names[s.user_id]?.section || "",
          school: names[s.user_id]?.school || "",
          avatarUrl: names[s.user_id]?.avatar_url || "",
        },
      };
      }),
    );
  } catch (err: any) {
    logger.error({ err }, "GET notebook submissions failed");
    res.status(500).json({ error: "تعذر جلب التسليمات" });
  }
});

/** تسليم الطالب لصور دفتره (إنشاء أو تحديث) */
router.post("/notebooks/:id/submit", requireAuth, async (req, res) => {
  try {
    const { userId, photos, note } = req.body || {};
    if (!userId) {
      res.status(400).json({ error: "تعذر تحديد الطالب" });
      return;
    }
    if (!Array.isArray(photos) || !photos.length) {
      res.status(400).json({ error: "صوّر دفترك وأرفق صورة واحدة على الأقل" });
      return;
    }

    // ══ المهلة: بعد انتهاء موعد التسليم يُمنع تسليم الدفتر نهائياً ══
    try {
      const { data: taskRows } = await supabaseQuery<any[]>(
        `notebook_tasks?id=eq.${enc(req.params.id)}&select=id,title,due_date&limit=1`,
      );
      const dl = deadlineState(taskRows?.[0]?.due_date);
      if (dl.passed) {
        res.status(403).json({
          error: "انتهت مهلة تسليم الدفتر ⛔ — لم يعد التسليم متاحاً. راجع أستاذك إن كان ثم خطأ.",
          code: "DEADLINE_PASSED",
          dueDate: taskRows?.[0]?.due_date || "",
        });
        return;
      }
    } catch { /* جدول بلا عمود due_date أو خطأ شبكة: لا نمنع التسليم */ }
    // تهيئة تقييم البنود من بنود المهمة (كلها غير منجزة)
    let initChecks: any[] = [];
    try {
      const { data: task } = await supabaseQuery<any[]>(
        `notebook_tasks?id=eq.${enc(req.params.id)}&select=requirements&limit=1`,
      );
      const reqs = task?.[0]?.requirements;
      const arr = Array.isArray(reqs) ? reqs : JSON.parse(reqs || "[]");
      initChecks = arr.map((r: any) => ({ label: String(r.label || ""), done: false }));
    } catch { /* تجاهل */ }
    const payload = {
      task_id: req.params.id,
      user_id: userId,
      photos,
      note: note || "",
      status: "مسلّم",
      checks: initChecks,
      submitted_at: new Date().toISOString(),
    };
    const existing = await supabaseQuery<any[]>(
      `notebook_submissions?task_id=eq.${enc(req.params.id)}&user_id=eq.${enc(userId)}&limit=1`,
    );
    if (existing.data?.[0]) {
      const { error } = await supabaseQuery(`notebook_submissions?id=eq.${existing.data[0].id}`, {
        method: "PATCH",
        body: { ...payload, score: null, feedback: "" },
      });
      if (error) throw new Error(String(error));
    } else {
      const { error } = await supabaseQuery("notebook_submissions", { method: "POST", body: [payload] });
      if (error) throw new Error(String(error));
    }
    res.json({ success: true, message: "تم تسليم صور دفترك للأستاذ بنجاح! أحسنت." });
  } catch (err: any) {
    logger.error({ err }, "POST notebook submit failed");
    res.status(500).json({ error: "تعذر تسليم الدفتر — " + V3_HINT });
  }
});

/** تسليم الطالب نفسه (صوره + بنوده + تقييمه) — محمي بالجلسة */
router.get("/notebooks/:id/mine", requireAuth, async (req, res) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const requestedId = String((req.query as { user_id?: string }).user_id || "").trim();
    const sid = requestedId && isStaffRole(auth.role) ? requestedId : auth.userId;
    const { data } = await supabaseQuery<any[]>(
      `notebook_submissions?task_id=eq.${enc(req.params.id)}&user_id=eq.${enc(sid)}&limit=1`,
    );
    const s = data?.[0];
    if (!s) {
      res.json(null);
      return;
    }
    let checks: any[] = [];
    try {
      checks = Array.isArray(s.checks) ? s.checks : JSON.parse(s.checks || "[]");
    } catch {
      checks = [];
    }
    res.json({
      photos: Array.isArray(s.photos) ? s.photos : [],
      note: s.note || "",
      status: s.status || "مسلّم",
      score: s.score ?? null,
      feedback: s.feedback || "",
      checks,
      submittedAt: s.submitted_at,
    });
  } catch (err: any) {
    logger.error({ err }, "GET notebook mine failed");
    res.json(null);
  }
});

/** تقييم المعلم للتسليم */
router.patch("/teacher/curriculum/notebook-submissions/:id", requireAdmin, async (req, res) => {
  try {
    const { score, feedback, status, checks } = req.body || {};
    const full: Record<string, any> = { reviewed_at: new Date().toISOString() };
    if (score !== undefined) full.score = score === null || score === "" ? null : Number(score);
    if (feedback !== undefined) full.feedback = feedback;
    if (checks !== undefined) {
      full.checks = Array.isArray(checks)
        ? checks.map((c: any) => ({ label: String(c.label || ""), done: !!c.done }))
        : [];
    }
    if (status !== undefined) full.status = status;
    else if (score !== undefined || checks !== undefined) full.status = "تم التقييم";
    const { error } = await supabaseQuery(`notebook_submissions?id=eq.${enc(req.params.id)}`, {
      method: "PATCH",
      body: full,
    });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تم حفظ التقييم!" });
  } catch (err: any) {
    logger.error({ err }, "PATCH notebook submission failed");
    res.status(500).json({ error: "تعذر حفظ التقييم" });
  }
});

/** رفع صور الدفاتر للطلاب (مجلد مخصص) */
router.post("/student/upload", requireAuth, async (req, res) => {
  try {
    const { file, fileName } = req.body || {};
    if (!file || typeof file !== "string") {
      res.status(400).json({ error: "ملف غير صالح للرفع" });
      return;
    }
    const result = await uploadFile(file, fileName || `notebook-${Date.now()}`, "/ard-al-lughah/notebooks");
    res.json({ success: true, ...result });
  } catch (err: any) {
    logger.error({ err }, "POST /api/student/upload failed");
    res.status(500).json({ error: err?.message || "تعذر رفع الصورة" });
  }
});

/** تسجيل يدوي لعلامة دفتر لطالب لم يسلّم (أو تحديثها) — ينشئ التسليم إن غاب */
router.post("/teacher/curriculum/notebooks/:id/record", requireAdmin, async (req, res) => {
  try {
    const taskId = String(req.params.id || "");
    const userId = String(req.body?.userId || "").trim();
    if (!taskId || !userId) {
      res.status(400).json({ error: "المهمة والطالب مطلوبان" });
      return;
    }
    const score = req.body?.score === null || req.body?.score === "" || req.body?.score === undefined
      ? null
      : Number(req.body.score);
    const { data: existing } = await supabaseQuery<any[]>(
      `notebook_submissions?task_id=eq.${enc(taskId)}&user_id=eq.${enc(userId)}&select=id&limit=1`,
    );
    if (existing?.[0]?.id) {
      const { error } = await supabaseQuery(`notebook_submissions?id=eq.${enc(existing[0].id)}`, {
        method: "PATCH",
        body: {
          ...(req.body?.score !== undefined ? { score } : {}),
          ...(typeof req.body?.feedback === "string" ? { feedback: req.body.feedback } : {}),
          status: score !== null ? "تم التقييم" : "مسلّم",
          reviewed_at: new Date().toISOString(),
        },
      });
      if (error) throw new Error(String(error));
    } else {
      const { error } = await supabaseQuery("notebook_submissions", {
        method: "POST",
        body: [{
          task_id: taskId,
          user_id: userId,
          photos: [],
          note: "",
          score,
          feedback: typeof req.body?.feedback === "string" ? req.body.feedback : "",
          status: score !== null ? "تم التقييم" : "مسلّم",
          submitted_at: new Date().toISOString(),
          reviewed_at: new Date().toISOString(),
        }],
      });
      if (error) throw new Error(String(error));
    }
    res.json({ success: true, message: "تم تسجيل العلامة!" });
  } catch (err: any) {
    logger.error({ err }, "POST notebook manual record failed");
    res.status(500).json({ error: "تعذر تسجيل العلامة" });
  }
});

export default router;
