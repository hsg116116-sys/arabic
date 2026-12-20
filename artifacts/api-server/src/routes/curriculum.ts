import { Router, type IRouter } from "express";
import { supabaseQuery } from "../lib/supabase";
import { requireAuth, requireAdmin, isStaffRole } from "../middlewares/auth";
import { logger } from "../lib/logger";
import { saveError, dateOrNull, firstUuid, resolveStudentIdFromRequest } from "./study";

const router: IRouter = Router();

// ============================================================================
// منظومة المنهاج الكاملة: صفوف × فصول × وحدات × دروس × اختبارات + بوابات
// كل المسارات هنا تُرجع JSON خام (بدون Zod صارم) حتى لا تُفقد الحقول الجديدة.
// القراءات متسامحة مع قاعدة لم تُرقَّ بعد (try/select=* ثم قيم افتراضية).
// ============================================================================

const enc = (v: string | string[] | undefined): string =>
  encodeURIComponent(Array.isArray(v) ? v[0] ?? "" : v ?? "");

/** جنس الطالب من بروفايله (طالب/طالبة) — null إن تعذر */
export async function getStudentGender(userId?: string): Promise<string | null> {
  if (!userId) return null;
  try {
    const { data } = await supabaseQuery<any[]>(`profiles?id=eq.${enc(userId)}&select=gender&limit=1`);
    const g = data?.[0]?.gender;
    return g === "طالب" || g === "طالبة" ? g : null;
  } catch {
    return null;
  }
}

/** هل فعّل الإداري تقسيم الطلاب والطالبات؟ (عام — للتوافق) */
export async function isSplitEnabled(): Promise<boolean> {
  try {
    const { data } = await supabaseQuery<any[]>("platform_settings?select=gender_split&limit=1");
    return data?.[0]?.gender_split === true;
  } catch {
    return false;
  }
}

/** هل هذا المحتوى ظاهر لهذا الطالب؟ (التقسيم يعمل فقط عند تفعيله) */
export function sectionVisible(section: string | undefined, gender: string | null, split: boolean): boolean {
  if (!split || !gender) return true;
  const s = section || "الجميع";
  return s === "الجميع" || s === gender;
}

/** خريطة التقسيم لكل صف: { 'الصف العاشر': true } — يُضبط من الإعدادات لكل صف لحاله */
export async function getSplitMap(): Promise<Record<string, boolean>> {
  try {
    const { data } = await supabaseQuery<any[]>("grade_settings?select=grade,gender_split&limit=20");
    const map: Record<string, boolean> = {};
    for (const g of data || []) {
      if (g.grade) map[g.grade] = g.gender_split === true;
    }
    return map;
  } catch {
    return {};
  }
}

const CURR_TAG_RE = /\n?<!--ARD_CURR:(gulf|pal|foundation|all)-->\s*$/;

export function normalizeCurriculumName(v?: string | null): "المنهج الفلسطيني" | "المنهج الخليجي" | "التأسيس" | "الجميع" {
  const s = String(v || "").trim();
  if (s === "الجميع" || s === "all") return "الجميع";
  if (s.includes("تأسيس") || s === "foundation") return "التأسيس";
  if (s.includes("خليجي") || s === "gulf") return "المنهج الخليجي";
  return "المنهج الفلسطيني";
}

export function packCurriculumTag(text: string, curriculum?: string): string {
  const clean = String(text || "").replace(CURR_TAG_RE, "").trimEnd();
  const norm = normalizeCurriculumName(curriculum);
  if (norm === "التأسيس") return `${clean}\n<!--ARD_CURR:foundation-->`;
  if (norm === "المنهج الخليجي") return `${clean}\n<!--ARD_CURR:gulf-->`;
  if (norm === "الجميع") return `${clean}\n<!--ARD_CURR:all-->`;
  return clean;
}

export function unpackCurriculumTag(rawText: string): { text: string; curriculum: "المنهج الفلسطيني" | "المنهج الخليجي" | "التأسيس" | "الجميع" } {
  const raw = String(rawText || "");
  const m = raw.match(CURR_TAG_RE);
  const text = raw.replace(CURR_TAG_RE, "").trim();
  if (m?.[1] === "foundation") return { text, curriculum: "التأسيس" };
  if (m?.[1] === "gulf") return { text, curriculum: "المنهج الخليجي" };
  if (m?.[1] === "all") return { text, curriculum: "الجميع" };
  return { text, curriculum: "المنهج الفلسطيني" };
}

export function curriculumMatches(itemCurriculum?: string, studentBranch?: string | null): boolean {
  const itemC = normalizeCurriculumName(itemCurriculum);
  if (itemC === "الجميع") return true;
  const sb = String(studentBranch || "");
  if (sb.includes("تأسيس")) return itemC === "التأسيس";
  if (sb.includes("خليجي")) return itemC === "المنهج الخليجي";
  return itemC === "المنهج الفلسطيني";
}

/** بروفايل الطالب المختصر (الصف + الجنس + المدرسة + الدور + المنهج) */
export async function getStudentProfile(
  userId?: string,
): Promise<{ grade: string; gender: string | null; school: string; role: string; branch: string } | null> {
  if (!userId) return null;
  try {
    const { data } = await supabaseQuery<any[]>(
      `profiles?id=eq.${enc(userId)}&select=grade,gender,school,role,branch&limit=1`,
    );
    const p = data?.[0];
    if (!p) return null;
    return {
      grade: p.grade || "",
      gender: p.gender === "طالب" || p.gender === "طالبة" ? p.gender : null,
      school: p.school || "",
      role: p.role || "student",
      branch: p.branch || "المنهج الفلسطيني",
    };
  } catch {
    return null;
  }
}

/** تطبيع للمقارنة — الهمزات والتاء المربوطة والمسافات فلا يتكرر الصف باسمين */
export function foldName(v: unknown): string {
  return String(v ?? "")
    .replace(/[\u0622\u0623\u0625\u0671]/g, "\u0627")
    .replace(/\u0649/g, "\u064A")
    .replace(/\u0629/g, "\u0647")
    .replace(/[\u064B-\u0652]/g, "")
    .replace(/[\s_\-]+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * فلترة المدرسة: محتوى بلا مدرسة = لكل مدارس ذلك الصف (سلوك افتراضي).
 * محتوى موجّه لمدرسة = يراه طلابها فقط.
 */
export function schoolVisible(itemSchool: string | undefined, studentSchool: string | null): boolean {
  const target = String(itemSchool || "").trim();
  if (!target || target === "الجميع") return true;
  if (!studentSchool) return false;
  return foldName(target) === foldName(studentSchool);
}

/** أسماء مدارس صف معيّن — لعرض «هذا الصف له مدرستان» في الإعدادات */
export async function getSchoolsOfGrade(gradeName: string): Promise<string[]> {
  try {
    const { data } = await supabaseQuery<any[]>(
      `profiles?grade=eq.${enc(gradeName)}&select=school&limit=5000`,
    );
    return [...new Set((data || []).map((p: any) => p.school || "").filter(Boolean))];
  } catch {
    return [];
  }
}

/**
 * حالة المهلة — هل انتهى موعد التسليم؟
 * due_date عمود DATE بلا وقت، فننتهي في نهاية يوم الموعد نفسه (23:59:59).
 * بلا موعد = مفتوح بلا حد.
 */
export function deadlineState(dueDate: unknown): { passed: boolean; endOfDay: string; daysLeft: number } {
  const raw = String(dueDate || "").trim();
  if (!raw) return { passed: false, endOfDay: "", daysLeft: Infinity };
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return { passed: false, endOfDay: "", daysLeft: Infinity };
  const end = new Date(`${m[1]}-${m[2]}-${m[3]}T23:59:59.999`);
  if (Number.isNaN(end.getTime())) return { passed: false, endOfDay: "", daysLeft: Infinity };
  const now = new Date();
  // شريط "اليوم" يبدأ بمنتصف ليل اليوم لتفادي انحراف المناطق الزمنية
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysLeft = Math.ceil((end.getTime() - startOfToday.getTime()) / 86400000);
  return { passed: now.getTime() > end.getTime(), endOfDay: end.toISOString(), daysLeft };
}

/**
 * هل هذا العنصر ظاهر لهذا الطالب؟ — تطابق صارم: صف ثم مدرسة ثم قسم.
 *
 * القاعدة الحرفية التي طلبها الأستاذ:
 *  • العنصر لصف معيّن (غير "الجميع") يظهر لطلاب ذلك الصف فقط.
 *    → لا يظهر لصف آخر في نفس المدرسة إطلاقاً.
 *  • العنصر عام (grade = "الجميع" أو فارغ) يظهر لكل الصفوف، بشرط تطابق المدرسة.
 *  • المدرسة: إن كان العنصر موجهاً لمدرسة بعينها فلا يراه إلا طلابها.
 *  • القسم (طلاب/طالبات): يُطبَّق فقط إن كان الصف المعني مقسّماً، وإلا يراه الجميع.
 */
export function itemVisible(
  itemGrade: string | undefined,
  itemSection: string | undefined,
  studentGrade: string,
  studentGender: string | null,
  splitMap: Record<string, boolean>,
  itemSchool?: string,
  studentSchool?: string | null,
): boolean {
  // 1) المدرسة أولاً (أرخص فحص وأعمّ أثراً).
  if (!schoolVisible(itemSchool, studentSchool ?? null)) return false;

// 2) الصف: تطابق حرفي مُطبَّع (الهمزات/التاء المربوطة/التشكيل).
  //    عنصر لصف محدّد لا يظهر لصف آخر في نفس المدرسة.
  const igRaw = String(itemGrade || "").trim();
  const ig = foldName(igRaw);
  const pg = foldName(studentGrade);
  if (ig && ig !== "الجميع") {
    // طالب بلا صف محدّد لا يرى عنصراً مربوطاً بصف.
    if (!pg || pg === "الجميع" || pg !== ig) return false;
  }

  // 3) القسم: الصف المعني هو صف العنصر، أو صف الطالب إن كان العنصر عاماً.
  const section = itemSection || "الجميع";
  if (section === "الجميع") return true;
  const relevant = ig && ig !== "الجميع" ? igRaw : pg;
  if (splitMap[relevant] !== true) return true;
  if (!studentGender) return true;
  return section === studentGender;
}

function courseToJson(c: any) {
  const { text: cleanDesc, curriculum } = unpackCurriculumTag(c.description || "");
  return {
    id: c.id,
    title: c.title,
    description: cleanDesc,
    curriculum,
    lessons: c.lessons_count ?? 0,
    duration: c.duration || "",
    color: c.color || "#2e7d32",
    icon: c.icon || "book-open",
    sort_order: c.sort_order ?? 1,
    published: c.published !== false,
    grade: c.grade || "الصف العاشر",
    term: c.term || "الفصل الأول",
    coverUrl: c.cover_url || "",
    avatarUrl: c.avatar_url || "",
    status: c.status || "published",
    isLocked: !!c.is_locked,
    isVisible: c.is_visible !== false,
    section: c.section || "الجميع",
    school: c.school || "",
  };
}

/** روابط الحزم/الحاويات التي يُهمل عندها حقل اللصق تماماً */
function isRichHtmlUrl(url: unknown): boolean {
  const u = String(url || "");
  if (!u) return false;
  const file = u.split("?")[0]!.split("#")[0]!.slice(u.lastIndexOf("/") + 1);
  if (/\.srcbundle(?:[._-][\w-]*)?\.gz$/i.test(file) || /srcbundle/i.test(file)) return true;
  return /\.(zip|tar|tgz)([._-][\w-]*)?(\.gz)?$/i.test(file);
}

/** هل يبدو النص ثنائياً/مضغوطاً (يحتوي على محارف تحكّم أو بديل)؟ */
function looksBinaryText(s: string): boolean {
  if (!s) return false;
  const sample = s.slice(0, 4000);
  let bad = 0;
  for (let i = 0; i < sample.length; i++) {
    const c = sample.charCodeAt(i);
    if (c === 9 || c === 10 || c === 13) continue;
    if (c < 32 || c === 0xfffd) bad++;
  }
  return bad / Math.max(sample.length, 1) > 0.05;
}

function lessonToJson(l: any) {
  let images: any[] = [];
  try {
    images = Array.isArray(l.images) ? l.images : JSON.parse(l.images || "[]");
  } catch {
    images = [];
  }
  const richUrl = isRichHtmlUrl(l.html_file_url);
  // شفاء ذاتي: مع وجود رابط حزمة يُتجاهل اللصق، ويُمسح أي نص ثنائي ملوث
  let htmlContent = l.html_content || "";
  if (richUrl) {
    htmlContent = "";
  } else if (looksBinaryText(htmlContent)) {
    htmlContent = "";
  }
  return {
    id: l.id,
    course_id: l.course_id,
    title: l.title,
    description: l.description || "",
    position: l.position ?? 1,
    content: l.content || {},
    published: l.published !== false,
    lessonType: l.lesson_type || "مطالعة",
    coverUrl: l.cover_url || "",
    images,
    htmlContent,
    htmlFileUrl: l.html_file_url || "",
    htmlPoisoned: !richUrl && looksBinaryText(l.html_content || ""),
    status: l.status || "published",
    isLocked: !!l.is_locked,
    isVisible: l.is_visible !== false,
    grade: l.grade || "الصف العاشر",
    term: l.term || "الفصل الأول",
    school: l.school || "",
  };
}

/** كتابة متسامحة: إن فشلت الحمولة الكاملة (أعمدة غير موجودة بعد) نعيد المحاولة بالحقول الأساسية */
async function tolerantWrite(
  table: string,
  method: "POST" | "PATCH",
  query: string,
  full: Record<string, any>,
  baseKeys: string[],
) {
  const attempt = await supabaseQuery(query || table, {
    method,
    body: method === "POST" ? [full] : full,
  });
  if (!attempt.error) return attempt;
  const msg = String(attempt.error || "");
  const missingColumn =
    msg.includes("column") || msg.includes("schema cache") || msg.includes("Could not find");
  if (!missingColumn) return attempt;
  const base: Record<string, any> = {};
  for (const k of baseKeys) if (full[k] !== undefined) base[k] = full[k];
  logger.warn({ table, msg }, "tolerantWrite fallback to base columns");
  const retry = await supabaseQuery(query || table, {
    method,
    body: method === "POST" ? [base] : base,
  });
  // نُعلم المستدعي أن حقولاً سقطت — بدل نجاح صامت يُفقد الاستهداف
  return { ...retry, warned: true } as any;
}

const COURSE_BASE = ["title", "description", "lessons_count", "duration", "color", "icon", "sort_order", "published"];
// html_file_url/html_content داخل الأساس: لو فشل ماكرو التوسّع (خطأ عمود) يبقى الرابط محفوظاً
const LESSON_BASE = ["course_id", "title", "description", "position", "content", "published", "html_content", "html_file_url"];
const ASSESSMENT_BASE = ["course_id", "lesson_id", "title", "description", "unit_title", "questions_count", "duration", "available_date", "published", "grade", "term", "is_visible", "section", "school"];

// ───────────────────────────── إعدادات التقسيم لكل صف ─────────────────────────────
router.get("/curriculum/grade-settings", async (_req, res) => {
  try {
    const { data } = await supabaseQuery<any[]>("grade_settings?order=grade.asc&limit=20");
    res.json(
      (data || []).map((g) => ({ grade: g.grade, genderSplit: g.gender_split === true })),
    );
  } catch (err: any) {
    logger.error({ err }, "GET /curriculum/grade-settings failed");
    res.json([]);
  }
});

router.patch("/teacher/grade-settings", requireAdmin, async (req, res) => {
  try {
    const { grade, genderSplit } = req.body || {};
    if (!grade) {
      res.status(400).json({ error: "الصف مطلوب" });
      return;
    }
    const payload = { grade, gender_split: !!genderSplit, updated_at: new Date().toISOString() };
    const existing = await supabaseQuery<any[]>(`grade_settings?grade=eq.${enc(grade)}&limit=1`);
    if (existing.data?.[0]) {
      const r = await supabaseQuery(`grade_settings?grade=eq.${enc(grade)}`, { method: "PATCH", body: payload });
      if (r.error) throw new Error(String(r.error));
    } else {
      const r = await supabaseQuery("grade_settings", { method: "POST", body: [payload] });
      if (r.error) throw new Error(String(r.error));
    }
    res.json({ success: true, message: `تم ${payload.gender_split ? "تفعيل" : "إيقاف"} التقسيم ل${grade}!` });
  } catch (err: any) {
    logger.error({ err }, "PATCH /teacher/grade-settings failed");
    res.status(500).json({ error: "تعذر الحفظ — نفّذ ملف sql_curriculum_v5.sql أولاً" });
  }
});

// ───────────────────────────── الصفوف ─────────────────────────────
router.get("/curriculum/grades", async (_req, res) => {
  try {
    const { data } = await supabaseQuery<any[]>("grade_levels?order=sort_order.asc");
    if (data && data.length) {
      res.json(data.map((g) => ({ id: g.id, name: g.name, sortOrder: g.sort_order ?? 1 })));
      return;
    }
  } catch (err) {
    logger.warn({ err }, "grade_levels missing, using defaults");
  }
  res.json([
    { id: "grade-7", name: "الصف السابع", sortOrder: 0 },
    { id: "grade-8", name: "الصف الثامن", sortOrder: 1 },
    { id: "grade-9", name: "الصف التاسع", sortOrder: 2 },
    { id: "grade-10", name: "الصف العاشر", sortOrder: 3 },
    { id: "grade-11-lit", name: "الصف الحادي عشر الأدبي", sortOrder: 4 },
    { id: "grade-11-sci", name: "الصف الحادي عشر العلمي", sortOrder: 5 },
  ]);
});

// ───────────────────────────── البوابات (أُزيلت نهائياً) ─────────────────────────────
// قسم "آخر ما وصلنا" حُذف من المنصة: ما يراه الطالب يحدده قفل الوحدة/الدرس فقط.
// أُبقي المسارين أدناه كجسر توافق (يُرجعان نجاحاً فارغاً) حتى لا تنكسر أي نسخة قديمة.

router.get("/curriculum/gates", async (_req, res) => {
  res.json([]);
});

router.patch("/teacher/gates", requireAdmin, async (_req, res) => {
  res.json({ success: true, message: "قسم البوابات أُزيل — استخدم قفل الوحدة مباشرة." });
});

// ───────────────────────────── الوحدات ─────────────────────────────
router.get("/curriculum/courses", async (req, res) => {
  try {
    const { grade, term, student, progress, curriculum } = req.query as {
      grade?: string;
      term?: string;
      student?: string;
      progress?: string;
      curriculum?: string;
    };
    let endpoint = "courses?order=sort_order.asc&limit=200";
    if (grade) endpoint += `&grade=eq.${enc(grade)}`;
    if (term) endpoint += `&term=eq.${enc(term)}`;
    const { data } = await supabaseQuery<any[]>(endpoint);
    let courses = (data || []).map(courseToJson);
    if (curriculum && curriculum !== "الجميع") {
      const targetC = normalizeCurriculumName(curriculum);
      courses = courses.filter((c) => c.curriculum === targetC || c.curriculum === "الجميع");
    }

    // فلترة الأقسام والمنهج (فلسطيني / خليجي)
    if (student === "1" && progress) {
      const [profile, splitMap] = await Promise.all([getStudentProfile(progress), getSplitMap()]);
      if (profile) {
        courses = courses.filter((c) =>
          itemVisible(c.grade, c.section, profile!.grade, profile!.gender, splitMap, c.school, profile!.school)
          && curriculumMatches(c.curriculum, profile!.branch),
        );
      }
    }

    // تقدم الطالب (اختياري)
    let progressMap: Record<string, number> = {};
    if (progress) {
      try {
        const { data: cp } = await supabaseQuery<any[]>(
          `course_progress?user_id=eq.${enc(progress)}&select=course_id,progress&limit=500`,
        );
        for (const row of cp || []) progressMap[row.course_id] = row.progress || 0;
      } catch { /* تجاهل */ }
    }

    // لا بوابات: ما يراه الطالب يحدده القفل اليدوي فقط (isLocked/الحالة/الظهور).
    // (قسم "آخر ما وصلنا" أُزيل نهائياً — أي صف قديم في grade_gates يُتجاهل عمداً)
    courses = courses.map((c) => {
      const statusLocked = c.status === "locked" || c.status === "hidden";
      const manualLocked = !!c.isLocked || statusLocked || !c.isVisible || !c.published;
      const empty = c.status === "empty" || (c.lessons ?? 0) === 0;
      return {
        ...c,
        locked: manualLocked,
        gateLocked: false,
        manualLocked,
        isEmpty: empty,
        lockReason: manualLocked ? "manual" : empty ? "empty" : "open",
      };
    });

    res.json(courses.map((c) => ({ ...c, progress: progressMap[c.id] || 0 })));
  } catch (err: any) {
    logger.error({ err }, "GET /curriculum/courses failed");
    res.status(500).json({ error: "تعذر جلب الوحدات" });
  }
});

router.post("/teacher/curriculum/courses", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const full = {
      title: b.title || "وحدة تعليمية جديدة",
      description: packCurriculumTag(b.description || "", b.curriculum),
      lessons_count: Number(b.lessons) || Number(b.lessons_count) || 0,
      duration: b.duration || "",
      color: b.color || "#2e7d32",
      icon: b.icon || "book-open",
      sort_order: Number(b.sortOrder) || Number(b.sort_order) || 1,
      published: b.published !== false,
      grade: b.grade || "الصف العاشر",
      term: b.term || "الفصل الأول",
      cover_url: b.coverUrl || b.cover_url || "",
      avatar_url: b.avatarUrl || b.avatar_url || "",
      status: b.status || "published",
      is_locked: !!b.isLocked,
      is_visible: b.isVisible !== false,
      section: b.section || "الجميع",
      school: String(b.school || "").trim(),
    };
    const r = await tolerantWrite("courses", "POST", "courses", full, COURSE_BASE);
    if (r.error) throw new Error(String(r.error));
    res.json({ success: true, message: "تمت إضافة الوحدة بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "POST /teacher/curriculum/courses failed");
    res.status(500).json({ error: "تعذر إنشاء الوحدة" });
  }
});

router.patch("/teacher/curriculum/courses/:id", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const full: Record<string, any> = { updated_at: new Date().toISOString() };
    if (b.title !== undefined) full.title = b.title;
    if (b.description !== undefined || b.curriculum !== undefined) {
      let curCurr = b.curriculum;
      let curDesc = b.description;
      if (curDesc === undefined || curCurr === undefined) {
        const { data: existing } = await supabaseQuery<any[]>(`courses?id=eq.${enc(req.params.id)}&select=description&limit=1`);
        const unpacked = unpackCurriculumTag(existing?.[0]?.description || "");
        if (curDesc === undefined) curDesc = unpacked.text;
        if (curCurr === undefined) curCurr = unpacked.curriculum;
      }
      full.description = packCurriculumTag(curDesc || "", curCurr);
    }
    if (b.lessons !== undefined || b.lessons_count !== undefined) full.lessons_count = Number(b.lessons ?? b.lessons_count) || 0;
    if (b.duration !== undefined) full.duration = b.duration;
    if (b.color !== undefined) full.color = b.color;
    if (b.icon !== undefined) full.icon = b.icon;
    if (b.sortOrder !== undefined || b.sort_order !== undefined) full.sort_order = Number(b.sortOrder ?? b.sort_order) || 1;
    if (b.published !== undefined) full.published = !!b.published;
    if (b.grade !== undefined) full.grade = b.grade;
    if (b.term !== undefined) full.term = b.term;
    if (b.coverUrl !== undefined || b.cover_url !== undefined) full.cover_url = b.coverUrl ?? b.cover_url ?? "";
    if (b.avatarUrl !== undefined || b.avatar_url !== undefined) full.avatar_url = b.avatarUrl ?? b.avatar_url ?? "";
    if (b.status !== undefined) full.status = b.status;
    if (b.isLocked !== undefined || b.is_locked !== undefined) full.is_locked = !!(b.isLocked ?? b.is_locked);
    if (b.isVisible !== undefined || b.is_visible !== undefined) full.is_visible = (b.isVisible ?? b.is_visible) !== false;
    if (b.section !== undefined) full.section = b.section || "الجميع";
  if (b.school !== undefined) full.school = String(b.school || "").trim();
    const r = await tolerantWrite("courses", "PATCH", `courses?id=eq.${enc(req.params.id)}`, full, [...COURSE_BASE]);
    if (r.error) throw new Error(String(r.error));
    res.json({ success: true, message: "تم حفظ الوحدة بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "PATCH /teacher/curriculum/courses failed");
    res.status(500).json({ error: saveError(err, "تعذر حفظ الوحدة") });
  }
});

router.delete("/teacher/curriculum/courses/:id", requireAdmin, async (req, res) => {
  try {
    const r = await supabaseQuery(`courses?id=eq.${enc(req.params.id)}`, { method: "DELETE" });
    if (r.error) throw new Error(String(r.error));
    res.json({ success: true, message: "تم حذف الوحدة ودروسها!" });
  } catch (err: any) {
    logger.error({ err }, "DELETE course failed");
    res.status(500).json({ error: "تعذر حذف الوحدة" });
  }
});

// ───────────────────────────── درس واحد ─────────────────────────────
router.get("/curriculum/lessons/:id", async (req, res) => {
  try {
    const { data } = await supabaseQuery<any[]>(`lessons?id=eq.${enc(req.params.id)}&limit=1`);
    if (!data?.[0]) {
      res.status(404).json({ error: "الدرس غير موجود" });
      return;
    }
    const lesson: any = lessonToJson(data[0]);
    const studentId = await resolveStudentIdFromRequest(req, res).catch(() => null);
    if (studentId) {
      const lpRes = await supabaseQuery<any[]>(
        `lesson_progress?user_id=eq.${enc(studentId)}&lesson_id=eq.${enc(req.params.id)}&limit=1`,
      ).catch(() => ({ data: [] }));
      const lp = lpRes.data?.[0];
      if (lp) {
        const completed = Boolean(lp.completed || lp.completed_at);
        lesson.progressPercent = completed ? 100 : Math.max(0, Math.min(100, Number(lp.progress_percent ?? 0)));
        lesson.completed = completed;
        lesson.completedAt = lp.completed_at || null;
        lesson.htmlState = lp.html_state || {};
        lesson.timeSpentSeconds = Number(lp.time_spent_seconds || 0);
      }
    }
    res.json(lesson);
  } catch (err: any) {
    logger.error({ err }, "GET /curriculum/lessons/:id failed");
    res.status(500).json({ error: "تعذر جلب الدرس" });
  }
});

// ───────────────────────────── تقدم الدرس (HTML / تفاعلي) ─────────────────────────────
router.get("/curriculum/lessons/:id/progress", requireAuth, async (req, res) => {
  try {
    const studentId = await resolveStudentIdFromRequest(req, res);
    if (!studentId) {
      res.json({ progressPercent: 0, completed: false, htmlState: {}, timeSpentSeconds: 0 });
      return;
    }
    const { data } = await supabaseQuery<any[]>(
      `lesson_progress?user_id=eq.${enc(studentId)}&lesson_id=eq.${enc(req.params.id)}&limit=1`,
    ).catch(() => ({ data: [] }));
    const lp = data?.[0];
    if (!lp) {
      res.json({ progressPercent: 0, completed: false, htmlState: {}, timeSpentSeconds: 0 });
      return;
    }
    const completed = Boolean(lp.completed || lp.completed_at);
    res.json({
      progressPercent: completed ? 100 : Math.max(0, Math.min(100, Number(lp.progress_percent ?? 0))),
      completed,
      completedAt: lp.completed_at || null,
      htmlState: lp.html_state || {},
      timeSpentSeconds: Number(lp.time_spent_seconds || 0),
    });
  } catch (err: any) {
    logger.error({ err }, "GET /curriculum/lessons/:id/progress failed");
    res.status(500).json({ error: "تعذر جلب تقدم الدرس" });
  }
});

router.post("/curriculum/lessons/:id/progress", requireAuth, async (req, res) => {
  try {
    const lessonId = String(req.params.id);
    const studentId = await resolveStudentIdFromRequest(req, res);
    if (!studentId) {
      res.status(401).json({ error: "يجب تسجيل الدخول أولاً" });
      return;
    }

    const rawPct = Number(req.body?.progressPercent ?? 0);
    const incomingPct = Number.isFinite(rawPct) ? Math.max(0, Math.min(100, Math.round(rawPct))) : 0;
    const incomingCompleted = Boolean(req.body?.completed) || incomingPct >= 95;
    const incomingState = req.body?.htmlState && typeof req.body.htmlState === "object" ? req.body.htmlState : {};
    const incomingSeconds = Math.max(0, Math.round(Number(req.body?.timeSpentSeconds ?? 0)));

    const existingRes = await supabaseQuery<any[]>(
      `lesson_progress?user_id=eq.${enc(studentId)}&lesson_id=eq.${enc(lessonId)}&limit=1`,
    ).catch(() => ({ data: [] }));
    const existing = existingRes.data?.[0];

    const wasCompleted = Boolean(existing?.completed || existing?.completed_at);
    const prevPct = wasCompleted ? 100 : Math.max(0, Number(existing?.progress_percent ?? 0));
    const finalCompleted = wasCompleted || incomingCompleted;
    const finalPct = finalCompleted ? 100 : Math.max(prevPct, incomingPct);
    const mergedState = { ...(existing?.html_state || {}), ...incomingState };
    const finalSeconds = Math.max(Number(existing?.time_spent_seconds || 0), incomingSeconds);
    const completedAt = existing?.completed_at || (finalCompleted ? new Date().toISOString() : null);

    // حفظ في lesson_progress (مع توافق خلفي لو لم تُضَف الأعمدة الجديدة بعد)
    try {
      await supabaseQuery("lesson_progress?on_conflict=user_id,lesson_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: [{
          user_id: studentId,
          lesson_id: lessonId,
          progress_percent: finalPct,
          completed: finalCompleted,
          completed_at: completedAt,
          html_state: mergedState,
          time_spent_seconds: finalSeconds,
          updated_at: new Date().toISOString(),
        }],
      });
    } catch {
      if (finalCompleted) {
        await supabaseQuery("lesson_progress", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates" },
          body: [{ user_id: studentId, lesson_id: lessonId, completed_at: completedAt || new Date().toISOString() }],
        }).catch(() => undefined);
      }
    }

    // إعادة حساب تقدم الوحدة تلقائياً في course_progress
    let courseProgress = 0;
    let courseId = String(req.body?.courseId || "");
    if (!courseId) {
      const lRes = await supabaseQuery<any[]>(`lessons?id=eq.${enc(lessonId)}&select=course_id,title&limit=1`).catch(() => ({ data: [] }));
      courseId = lRes.data?.[0]?.course_id || "";
    }
    if (courseId) {
      const [cLessonsRes, cProgRes] = await Promise.all([
        supabaseQuery<any[]>(`lessons?course_id=eq.${enc(courseId)}&published=eq.true&select=id&limit=300`).catch(() => ({ data: [] })),
        supabaseQuery<any[]>(`lesson_progress?user_id=eq.${enc(studentId)}&select=lesson_id,progress_percent,completed,completed_at&limit=500`).catch(() => ({ data: [] })),
      ]);
      const courseLessons = cLessonsRes.data || [];
      if (courseLessons.length > 0) {
        const lpMap = new Map<string, number>();
        for (const r of cProgRes.data || []) {
          const pct = (r.completed || r.completed_at) ? 100 : Math.max(0, Math.min(100, Number(r.progress_percent ?? 0)));
          lpMap.set(String(r.lesson_id), pct);
        }
        lpMap.set(lessonId, finalPct);
        const totalPct = courseLessons.reduce((sum, l) => sum + (lpMap.get(String(l.id)) || 0), 0);
        courseProgress = Math.round(totalPct / courseLessons.length);
        await supabaseQuery("course_progress?on_conflict=user_id,course_id", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: [{ user_id: studentId, course_id: courseId, progress: courseProgress }],
        }).catch(() => undefined);
      }
    }

    // منح نقاط خبرة عند إكمال الدرس لأول مرة
    if (finalCompleted && !wasCompleted) {
      const profRes = await supabaseQuery<any[]>(`student_portal_profiles?student_id=eq.${enc(studentId)}&select=xp&limit=1`).catch(() => ({ data: [] }));
      if (profRes.data?.[0]) {
        const nextXp = Number(profRes.data[0].xp || 0) + 25;
        await supabaseQuery(`student_portal_profiles?student_id=eq.${enc(studentId)}`, {
          method: "PATCH",
          body: { xp: nextXp, updated_at: new Date().toISOString() },
        }).catch(() => undefined);
      }
      await supabaseQuery("student_activity_log", {
        method: "POST",
        body: {
          student_id: studentId,
          title: "إكمال درس تفاعلي",
          icon: "book",
          xp_delta: 25,
        },
      }).catch(() => undefined);
    }

    res.json({
      success: true,
      progressPercent: finalPct,
      completed: finalCompleted,
      courseProgress,
      htmlState: mergedState,
      timeSpentSeconds: finalSeconds,
    });
  } catch (err: any) {
    logger.error({ err }, "POST /curriculum/lessons/:id/progress failed");
    res.status(500).json({ error: "تعذر حفظ تقدم الدرس" });
  }
});

// ───────────────────────────── الدروس ─────────────────────────────
router.get("/curriculum/courses/:id/lessons", async (req, res) => {
  try {
    const courseId = req.params.id;
    // وضع brief=1: قائمة خفيفة بلا محتوى ثقيل (توفير Egress) — التفاصيل تُجلب عند فتح الدرس
    const brief = (req.query as { brief?: string }).brief === "1";
    const { data } = await supabaseQuery<any[]>(
      brief
        ? `lessons?course_id=eq.${enc(courseId)}&select=id,course_id,title,description,position,published,lesson_type,cover_url,status,is_locked,is_visible,grade,term&order=position.asc&limit=200`
        : `lessons?course_id=eq.${enc(courseId)}&order=position.asc&limit=200`,
    );
    let lessons = (data || []).map(lessonToJson);

    const studentId = await resolveStudentIdFromRequest(req, res).catch(() => null);
    const progressMap = new Map<string, any>();
    if (studentId && lessons.length > 0) {
      const lpRes = await supabaseQuery<any[]>(
        `lesson_progress?user_id=eq.${enc(studentId)}&select=lesson_id,progress_percent,completed,completed_at,time_spent_seconds&limit=500`,
      ).catch(() => ({ data: [] }));
      for (const row of lpRes.data || []) {
        progressMap.set(String(row.lesson_id), row);
      }
    }

    // لا بوابات: قفل الدرس يدوي فقط (زر/حالة/ظهور) — قسم "آخر ما وصلنا" أُزيل نهائياً.
    lessons = lessons.map((l) => {
      const statusLocked = l.status === "locked" || l.status === "hidden";
      const manualLocked = !!l.isLocked || statusLocked || !l.isVisible || l.published === false;
      const lp = progressMap.get(String(l.id));
      const completed = Boolean(lp?.completed || lp?.completed_at);
      const progressPercent = completed ? 100 : Math.max(0, Math.min(100, Number(lp?.progress_percent ?? 0)));
      return {
        ...l,
        locked: manualLocked,
        gateLocked: false,
        manualLocked,
        isEmpty: l.status === "empty",
        lockReason: manualLocked ? "manual" : "open",
        progressPercent,
        completed,
        completedAt: lp?.completed_at || null,
        timeSpentSeconds: Number(lp?.time_spent_seconds || 0),
      };
    });
    res.json(lessons);
  } catch (err: any) {
    logger.error({ err }, "GET /curriculum/courses/:id/lessons failed");
    res.status(500).json({ error: "تعذر جلب الدروس" });
  }
});

router.post("/teacher/curriculum/lessons", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.course_id && !b.courseId) {
      res.status(400).json({ error: "الوحدة مطلوبة للدرس" });
      return;
    }
    const full = {
      course_id: b.course_id || b.courseId,
      title: b.title || "درس جديد",
      description: b.description || "",
      position: Number(b.position) || 1,
      content: b.content || {},
      published: b.published !== false,
      lesson_type: b.lessonType || b.lesson_type || "مطالعة",
      cover_url: b.coverUrl || b.cover_url || "",
      images: b.images || [],
      html_content: b.htmlContent || b.html_content || "",
      html_file_url: b.htmlFileUrl || b.html_file_url || "",
      status: b.status || "published",
      is_locked: !!b.isLocked,
      is_visible: b.isVisible !== false,
      grade: b.grade || "الصف العاشر",
      term: b.term || "الفصل الأول",
    };
    const r = await tolerantWrite("lessons", "POST", "lessons?select=id", full, LESSON_BASE);
    if (r.error) throw new Error(String(r.error));
    let newLessonId: string | null = null;
    if (Array.isArray(r.data) && r.data[0]?.id) newLessonId = r.data[0].id;
    // حدّث عداد الدروس
    try {
      const { data } = await supabaseQuery<any[]>(`lessons?course_id=eq.${enc(full.course_id)}&select=id`);
      await supabaseQuery(`courses?id=eq.${enc(full.course_id)}`, { method: "PATCH", body: { lessons_count: (data || []).length } });
    } catch { /* تجاهل */ }
    res.json({ success: true, message: "تمت إضافة الدرس بنجاح!", id: newLessonId });
  } catch (err: any) {
    logger.error({ err }, "POST lesson failed");
    res.status(500).json({ error: "تعذر إنشاء الدرس" });
  }
});

router.patch("/teacher/curriculum/lessons/:id", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const full: Record<string, any> = {};
    if (b.course_id !== undefined || b.courseId !== undefined) full.course_id = firstUuid(b.course_id, b.courseId);
    if (b.title !== undefined) full.title = b.title;
    if (b.description !== undefined) full.description = b.description;
    if (b.position !== undefined) full.position = Number(b.position) || 1;
    if (b.content !== undefined) full.content = b.content;
    if (b.published !== undefined) full.published = !!b.published;
    if (b.lessonType !== undefined || b.lesson_type !== undefined) full.lesson_type = b.lessonType || b.lesson_type;
    if (b.coverUrl !== undefined || b.cover_url !== undefined) full.cover_url = b.coverUrl ?? b.cover_url ?? "";
    if (b.images !== undefined) full.images = b.images;
    if (b.htmlContent !== undefined || b.html_content !== undefined) full.html_content = b.htmlContent ?? b.html_content ?? "";
    if (b.htmlFileUrl !== undefined || b.html_file_url !== undefined) full.html_file_url = b.htmlFileUrl ?? b.html_file_url ?? "";
    // رابط الحزمة يغني عن اللصق: نُفرغه دائماً حتى لا تتسرب بقايا ثنائية
    if (isRichHtmlUrl(full.html_file_url)) full.html_content = "";
    if (b.status !== undefined) full.status = b.status;
    if (b.isLocked !== undefined || b.is_locked !== undefined) full.is_locked = !!(b.isLocked ?? b.is_locked);
    if (b.isVisible !== undefined || b.is_visible !== undefined) full.is_visible = (b.isVisible ?? b.is_visible) !== false;
    if (b.grade !== undefined) full.grade = b.grade;
    if (b.term !== undefined) full.term = b.term;
    const r = await tolerantWrite("lessons", "PATCH", `lessons?id=eq.${enc(req.params.id)}`, full, LESSON_BASE);
    if (r.error) throw new Error(String(r.error));
    res.json({ success: true, message: "تم حفظ الدرس بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "PATCH lesson failed");
    res.status(500).json({ error: saveError(err, "تعذر حفظ الدرس") });
  }
});

router.delete("/teacher/curriculum/lessons/:id", requireAdmin, async (req, res) => {
  try {
    const r = await supabaseQuery(`lessons?id=eq.${enc(req.params.id)}`, { method: "DELETE" });
    if (r.error) throw new Error(String(r.error));
    res.json({ success: true, message: "تم حذف الدرس!" });
  } catch (err: any) {
    logger.error({ err }, "DELETE lesson failed");
    res.status(500).json({ error: "تعذر حذف الدرس" });
  }
});

const EXAM_META_B64_RE = /\n?<!--ARD_EXAM_META_B64:([A-Za-z0-9+/=]+)-->\s*$/;
const EXAM_META_LEGACY_RE = /\n?<!--ARD_EXAM_META:([\s\S]*)-->\s*$/;

type RichExamMeta = {
  htmlContent?: string;
  htmlFileUrl?: string;
  documentUrl?: string;
  documentName?: string;
  examKind?: string;
  allowRetake?: boolean;
  curriculum?: string;
  /** كم يوماً يبقى الاختبار ظاهراً للطلاب بعد تاريخ البداية — 0 أو غياب = بلا حد */
  visibleDays?: number;
};

function packAssessmentDescription(desc: string, meta: RichExamMeta): string {
  const cleanDesc = String(desc || "")
    .replace(EXAM_META_B64_RE, "")
    .replace(EXAM_META_LEGACY_RE, "")
    .trimEnd();
  const compact: RichExamMeta = {};
  if (meta.htmlContent) compact.htmlContent = meta.htmlContent;
  if (meta.htmlFileUrl) compact.htmlFileUrl = meta.htmlFileUrl;
  if (meta.documentUrl) compact.documentUrl = meta.documentUrl;
  if (meta.documentName) compact.documentName = meta.documentName;
  if (meta.examKind && meta.examKind !== "quiz") compact.examKind = meta.examKind;
  if (meta.allowRetake) compact.allowRetake = true;
  if (meta.visibleDays && Number(meta.visibleDays) > 0) compact.visibleDays = Math.round(Number(meta.visibleDays));
  if (meta.curriculum && meta.curriculum !== "المنهج الفلسطيني") compact.curriculum = meta.curriculum;
  if (!Object.keys(compact).length) return cleanDesc;
  const b64 = Buffer.from(JSON.stringify(compact), "utf8").toString("base64");
  return `${cleanDesc}\n<!--ARD_EXAM_META_B64:${b64}-->`;
}

export function unpackAssessmentRow(a: any): {
  description: string;
  htmlContent: string;
  htmlFileUrl: string;
  documentUrl: string;
  documentName: string;
  examKind: "quiz" | "html" | "bundle" | "document";
  allowRetake: boolean;
  curriculum: "المنهج الفلسطيني" | "المنهج الخليجي" | "التأسيس" | "الجميع";
  visibleDays: number;
} {
  const rawDesc = String(a?.description || "");
  let meta: RichExamMeta = {};
  const b64Match = rawDesc.match(EXAM_META_B64_RE);
  if (b64Match?.[1]) {
    try {
      meta = JSON.parse(Buffer.from(b64Match[1], "base64").toString("utf8")) || {};
    } catch {
      meta = {};
    }
  } else {
    const match = rawDesc.match(EXAM_META_LEGACY_RE);
    if (match?.[1]) {
      try {
        meta = JSON.parse(match[1]) || {};
      } catch {
        meta = {};
      }
    }
  }
  const description = rawDesc
    .replace(EXAM_META_B64_RE, "")
    .replace(EXAM_META_LEGACY_RE, "")
    .trim();
  const htmlContent = String(a?.html_content || meta.htmlContent || "");
  const htmlFileUrl = String(a?.html_file_url || meta.htmlFileUrl || "");
  const documentUrl = String(a?.document_url || meta.documentUrl || "");
  const documentName = String(a?.document_name || meta.documentName || "");
  const allowRetake = a?.allow_retake !== undefined && a?.allow_retake !== null ? Boolean(a.allow_retake) : Boolean(meta.allowRetake);
  const curriculum = normalizeCurriculumName(a?.curriculum || meta.curriculum);
  const rawDays = Number(a?.visible_days ?? meta.visibleDays ?? 0);
  const visibleDays = Number.isFinite(rawDays) && rawDays > 0 ? Math.round(rawDays) : 0;
  let examKind = String(a?.exam_kind || meta.examKind || "") as any;
  if (!["quiz", "html", "bundle", "document"].includes(examKind)) {
    const urlLower = (htmlFileUrl || documentUrl).toLowerCase();
    if (documentUrl || /\.(pdf|docx?|pptx?)(\?|$)/i.test(urlLower)) examKind = "document";
    else if (/\.(tar|tar\.gz|tgz|zip|srcbundle)(\?|$)/i.test(urlLower) || urlLower.includes("/bundles/") || urlLower.includes("ard-source")) examKind = "bundle";
    else if (htmlContent || htmlFileUrl) examKind = "html";
    else examKind = "quiz";
  }
  return { description, htmlContent, htmlFileUrl, documentUrl, documentName, examKind, allowRetake, curriculum, visibleDays };
}

/**
 * نافذة ظهور الاختبار للطلاب: تاريخ البداية + عدد الأيام.
 * ينتهي الظهور في آخر لحظة من اليوم الأخير (23:59:59).
 * visibleDays = 0 أو غيابها = بلا حد (يبقى ظاهراً حتى يقفله الأستاذ).
 */
export function examWindow(startDate: unknown, visibleDays: unknown): {
  startsAt: string;
  expiresAt: string;
  expired: boolean;
  notStarted: boolean;
} {
  const raw = String(startDate || "").trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const days = Number(visibleDays) || 0;
  if (!m) return { startsAt: "", expiresAt: "", expired: false, notStarted: false };
  const start = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00`);
  if (Number.isNaN(start.getTime())) return { startsAt: "", expiresAt: "", expired: false, notStarted: false };
  const now = new Date();
  const notStarted = now.getTime() < start.getTime();
  if (days <= 0) {
    return { startsAt: `${m[1]}-${m[2]}-${m[3]}`, expiresAt: "", expired: false, notStarted };
  }
  const lastDay = new Date(start.getFullYear(), start.getMonth(), start.getDate() + days - 1, 23, 59, 59, 999);
  const expiresAt = `${lastDay.getFullYear()}-${String(lastDay.getMonth() + 1).padStart(2, "0")}-${String(lastDay.getDate()).padStart(2, "0")}`;
  return { startsAt: `${m[1]}-${m[2]}-${m[3]}`, expiresAt, expired: now.getTime() > lastDay.getTime(), notStarted };
}

// ───────────────────────────── الاختبارات + باني الأسئلة ─────────────────────────────
router.get("/curriculum/assessments", async (req, res) => {
  try {
    const { grade, term, student, student_id, curriculum } = req.query as { grade?: string; term?: string; student?: string; student_id?: string; curriculum?: string };
    let endpoint = "assessments?order=available_date.asc&limit=200";
    if (grade) endpoint += `&grade=eq.${enc(grade)}`;
    if (term) endpoint += `&term=eq.${enc(term)}`;
    const { data } = await supabaseQuery<any[]>(endpoint);
    // أسماء الدروس المرتبطة لعرضها في البطاقات
    const lessonIds = [...new Set((data || []).map((a) => a.lesson_id).filter(Boolean))];
    let lessonTitles: Record<string, string> = {};
    if (lessonIds.length) {
      try {
        const { data: lessons } = await supabaseQuery<any[]>(
          `lessons?id=in.(${lessonIds.map(enc).join(",")})&select=id,title&limit=200`,
        );
        for (const l of lessons || []) lessonTitles[l.id] = l.title;
      } catch { /* تجاهل */ }
    }
    // العدد الحقيقي من صفوف الأسئلة الفعلية (لا من الرقم المخزن — يمنع أي mismatch)
    let realCounts: Record<string, number> = {};
    try {
      const { data: allQ } = await supabaseQuery<any[]>("assessment_questions?select=assessment_id&limit=5000");
      for (const q of allQ || []) realCounts[q.assessment_id] = (realCounts[q.assessment_id] || 0) + 1;
    } catch { /* تجاهل */ }
    let list = (data || []).map((a) => {
      const rich = unpackAssessmentRow(a);
      const win = examWindow(a.available_date, rich.visibleDays);
      return {
        id: a.id,
        courseId: a.course_id || null,
        lessonId: a.lesson_id || null,
        lessonTitle: (a.lesson_id && lessonTitles[a.lesson_id]) || "",
        title: a.title,
        description: rich.description,
        unitTitle: a.unit_title || "",
        questions: realCounts[a.id] ?? a.questions_count ?? 0,
        duration: a.duration || "20 دقيقة",
        date: a.available_date || "",
        visibleDays: rich.visibleDays,
        startsAt: win.startsAt,
        expiresAt: win.expiresAt,
        expired: win.expired,
        grade: a.grade || "الصف العاشر",
        term: a.term || "الفصل الأول",
        published: a.published !== false,
        isVisible: a.is_visible !== false,
        section: a.section || "الجميع",
        school: String(a.school || "").trim(),
        htmlContent: rich.htmlContent,
        htmlFileUrl: rich.htmlFileUrl,
        documentUrl: rich.documentUrl,
        documentName: rich.documentName,
        examKind: rich.examKind,
        allowRetake: rich.allowRetake,
        curriculum: rich.curriculum,
        attempted: false,
        attemptsCount: 0,
        myScore: null as number | null,
        myStatus: "" as string,
        lockedByAttempt: false,
      };
    });
    if (curriculum && curriculum !== "الجميع") {
      const targetC = normalizeCurriculumName(curriculum);
      list = list.filter((a) => a.curriculum === targetC || a.curriculum === "الجميع");
    }
    if (student === "1") list = list.filter((a) => a.published && a.isVisible && !a.expired);
    // طالب بلا ملف تعريف لا يرى إلا بنود صفه ومدرسته — بلا ملف، لا شيء يُكشف.
    // المعرّف من الجلسة عند غياب ما ترسله الواجهة: التحميل قد يسبق جاهزية اللوحة،
    // وقد تُجمّد كروم أندرويد التبويب فتنتهي الجلسة — فلا تختفي الاختبارات.
    const sid = await resolveStudentIdFromRequest(req, res, student_id);
    if (student === "1") {
      if (!sid) {
        res.json([]);
        return;
      }
      const [profile, splitMap] = await Promise.all([getStudentProfile(sid), getSplitMap()]);
      if (!profile) {
        res.json([]);
        return;
      }
      if (!isStaffRole(profile.role)) {
        list = list.filter((a) =>
          !a.expired
          && itemVisible(a.grade, a.section, profile.grade, profile.gender, splitMap, a.school, profile.school)
          && curriculumMatches(a.curriculum, profile.branch),
        );
      }
    } else if (sid) {
      const [profile, splitMap] = await Promise.all([getStudentProfile(sid), getSplitMap()]);
      if (profile && !isStaffRole(profile.role)) {
        list = list.filter((a) =>
          !a.expired
          && itemVisible(a.grade, a.section, profile.grade, profile.gender, splitMap, a.school, profile.school)
          && curriculumMatches(a.curriculum, profile.branch),
        );
      }
    }
    if (sid && list.length) {
      try {
        const { data: attempts } = await supabaseQuery<any[]>(
          `assessment_attempts?user_id=eq.${enc(sid)}&select=assessment_id,score,status,completed_at&order=completed_at.desc&limit=1000`,
        );
        const byAss: Record<string, any[]> = {};
        for (const att of attempts || []) {
          if (!byAss[att.assessment_id]) byAss[att.assessment_id] = [];
          byAss[att.assessment_id].push(att);
        }
        list = list.map((a) => {
          const arr = byAss[a.id] || [];
          if (!arr.length) return a;
          const completed = arr.filter((x) => x.status === "مكتمل" || Number(x.score) > 0);
          const bestScore = completed.length
            ? Math.max(...completed.map((x) => Number(x.score) || 0))
            : Number(arr[0]?.score) || 0;
          const latestStatus = arr[0]?.status || "مكتمل";
          const hasCompleted = completed.length > 0;
          return {
            ...a,
            attempted: hasCompleted,
            attemptsCount: arr.length,
            myScore: bestScore,
            myStatus: latestStatus,
            lockedByAttempt: hasCompleted && !a.allowRetake,
          };
        });
      } catch { /* تجاهل */ }
    }
    res.json(list);
  } catch (err: any) {
    logger.error({ err }, "GET /curriculum/assessments failed");
    res.status(500).json({ error: "تعذر جلب الاختبارات" });
  }
});

/** جلب اختبار واحد بكامل تفاصيله وملفاته وأسئلته للفتح في رابط مستقل */
router.get("/curriculum/assessments/:id", async (req, res) => {
  try {
    const assessmentId = String(req.params.id || "").trim();
    if (!assessmentId) {
      res.status(400).json({ error: "معرف الاختبار مطلوب" });
      return;
    }
    const { data: assRows } = await supabaseQuery<any[]>(`assessments?id=eq.${enc(assessmentId)}&limit=1`);
    const a = assRows?.[0];
    if (!a) {
      res.status(404).json({ error: "الاختبار غير موجود" });
      return;
    }
    const rich = unpackAssessmentRow(a);
    const win = examWindow(a.available_date, rich.visibleDays);
    let lessonTitle = "";
    if (a.lesson_id) {
      try {
        const { data: ls } = await supabaseQuery<any[]>(`lessons?id=eq.${enc(a.lesson_id)}&select=title&limit=1`);
        lessonTitle = ls?.[0]?.title || "";
      } catch { /* تجاهل */ }
    }
    let questionsList: any[] = [];
    try {
      const { data: qs } = await supabaseQuery<any[]>(
        `assessment_questions?assessment_id=eq.${enc(assessmentId)}&order=position.asc&limit=500`,
      );
      questionsList = (qs || []).map((q) => ({
        id: q.id,
        question: q.question,
        options: Array.isArray(q.options) ? q.options : [],
        correctAnswer: Number(q.correct_answer ?? 0),
        explanation: q.explanation || "",
        position: q.position || 0,
      }));
    } catch { /* تجاهل */ }

    const sid = await resolveStudentIdFromRequest(req, res, req.query?.student_id as string);
    // انتهت مدة الظهور: لا يفتح الطالب الاختبار بعد انتهائها
    if (win.expired && sid) {
      const profile = await getStudentProfile(sid);
      if (!isStaffRole(profile?.role)) {
        res.status(403).json({
          error: "انتهت مدة ظهور هذا الاختبار — لم يعد متاحاً. راجع أستاذك إن كان ثم خطأ.",
          code: "EXAM_EXPIRED",
          expiresAt: win.expiresAt,
        });
        return;
      }
    }
    let attempted = false;
    let attemptsCount = 0;
    let myScore: number | null = null;
    let myStatus = "";
    let lockedByAttempt = false;
    let activeAttemptId: string | null = null;
    if (sid) {
      try {
        const { data: attempts } = await supabaseQuery<any[]>(
          `assessment_attempts?assessment_id=eq.${enc(assessmentId)}&user_id=eq.${enc(sid)}&order=completed_at.desc&limit=10`,
        );
        if (attempts?.length) {
          attemptsCount = attempts.length;
          const completed = attempts.filter((x) => x.status === "مكتمل" || Number(x.score) > 0);
          attempted = completed.length > 0;
          myScore = completed.length
            ? Math.max(...completed.map((x) => Number(x.score) || 0))
            : Number(attempts[0]?.score) || 0;
          myStatus = attempts[0]?.status || "مكتمل";
          lockedByAttempt = attempted && !rich.allowRetake;
          const openAttempt = attempts.find((x) => x.status === "مفتوح" || x.status === "قيد الحل");
          if (openAttempt) activeAttemptId = openAttempt.id;
        }
      } catch { /* تجاهل */ }
    }

    res.json({
      id: a.id,
      courseId: a.course_id || null,
      lessonId: a.lesson_id || null,
      lessonTitle,
      title: a.title,
      description: rich.description,
      unitTitle: a.unit_title || "",
      questions: questionsList.length || a.questions_count || 0,
      questionsList,
      duration: a.duration || "20 دقيقة",
      date: a.available_date || "",
      visibleDays: rich.visibleDays,
      startsAt: win.startsAt,
      expiresAt: win.expiresAt,
      expired: win.expired,
      grade: a.grade || "الصف العاشر",
      term: a.term || "الفصل الأول",
      published: a.published !== false,
      isVisible: a.is_visible !== false,
      section: a.section || "الجميع",
      school: String(a.school || "").trim(),
      htmlContent: rich.htmlContent,
      htmlFileUrl: rich.htmlFileUrl,
      documentUrl: rich.documentUrl,
      documentName: rich.documentName,
      examKind: rich.examKind,
      allowRetake: rich.allowRetake,
      curriculum: rich.curriculum,
      attempted,
      attemptsCount,
      myScore,
      myStatus,
      lockedByAttempt,
      activeAttemptId,
    });
  } catch (err: any) {
    logger.error({ err }, "GET /curriculum/assessments/:id failed");
    res.status(500).json({ error: "تعذر جلب تفاصيل الاختبار" });
  }
});

/** توليد أسئلة اختبار بالذكاء الاصطناعي من وصف المعلم */
router.post("/teacher/curriculum/assessments/generate", requireAdmin, async (req, res) => {
  try {
    const { prompt, count, level, grade, unitTitle, lessonTitle } = req.body || {};
    if (!prompt || !String(prompt).trim()) {
      res.status(400).json({ error: "اكتب وصفاً للاختبار أولاً (مثال: اختبار عن الحال وأنواعها)" });
      return;
    }
    const { generateQuestions, suggestExamMeta, PRESET_DURATIONS } = await import("../lib/ai");
    const { questions, provider, description, durationMinutes } = await generateQuestions({
      prompt: String(prompt).slice(0, 1000),
      count: count ? Number(count) : undefined,
      level: level || "متوسط",
      grade,
      unitTitle,
      lessonTitle,
    });
    const { suggestedTitle, suggestedDuration } = suggestExamMeta({
      prompt: String(prompt),
      lessonTitle,
      unitTitle,
      questionsCount: questions.length,
    });
    // مدة الذكاء نفسه (يحددها هو) — تُقرَّب لأقرب مدة جاهزة، وإلا التقدير التلقائي
    let finalDuration = suggestedDuration;
    if (durationMinutes && durationMinutes > 0) {
      const presets = [10, 15, 20, 30, 45, 60];
      const nearest = presets.reduce((a, b) => (Math.abs(b - durationMinutes) < Math.abs(a - durationMinutes) ? b : a));
      finalDuration = PRESET_DURATIONS[presets.indexOf(nearest)] || suggestedDuration;
    }
    const clean = (s?: string) => (s || "").replace(/^(المطالعة|الشعر|القواعد|البلاغة|العروض|الإملاء|التعبير|التقويم)\s*:\s*/, "").trim();
    const about = clean(lessonTitle) || clean(unitTitle) || String(prompt).slice(0, 60);
    const suggestedDescription =
      description ||
      `اختبار تفاعلي بمستوى ${level || "متوسط"} من ${questions.length} أسئلة حول ${about} — أجب عن الأسئلة وراجع الشروحات فور التسليم.`;
    res.json({ success: true, questions, provider, suggestedTitle, suggestedDuration: finalDuration, suggestedDescription, durations: PRESET_DURATIONS });
  } catch (err: any) {
    logger.error({ err }, "POST curriculum assessments/generate failed");
    res.status(500).json({ error: err?.message || "تعذر توليد الأسئلة" });
  }
});

/** تحليل ملف HTML بالذكاء الاصطناعي والمحلل الحتمي لاستخراج العنوان والوصف والأسئلة والإجابات */
router.post("/teacher/curriculum/assessments/parse-html", requireAdmin, async (req, res) => {
  try {
    const html = String(req.body?.html || "");
    const fileName = String(req.body?.fileName || "");
    if (!html.trim()) {
      res.status(400).json({ error: "محتوى HTML مطلوب للتحليل" });
      return;
    }
    const { parseHtmlExam } = await import("../lib/ai");
    const parsed = await parseHtmlExam(html, fileName);
    res.json({ success: true, ...parsed });
  } catch (err: any) {
    logger.error({ err }, "POST curriculum assessments/parse-html failed");
    res.status(500).json({ error: err?.message || "تعذر تحليل ملف HTML" });
  }
});

/** إنشاء اختبار مع أسئلته دفعة واحدة */
router.post("/teacher/curriculum/assessments", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.title) {
      res.status(400).json({ error: "عنوان الاختبار مطلوب" });
      return;
    }
    const richMeta: RichExamMeta = {
      htmlContent: String(b.htmlContent ?? b.html_content ?? ""),
      htmlFileUrl: String(b.htmlFileUrl ?? b.html_file_url ?? ""),
      documentUrl: String(b.documentUrl ?? b.document_url ?? ""),
      documentName: String(b.documentName ?? b.document_name ?? ""),
      examKind: String(b.examKind ?? b.exam_kind ?? ""),
      allowRetake: Boolean(b.allowRetake ?? b.allow_retake ?? false),
      curriculum: b.curriculum ? normalizeCurriculumName(b.curriculum) : undefined,
      visibleDays: Number(b.visibleDays ?? b.visible_days ?? 0) || 0,
    };
    const packedDesc = packAssessmentDescription(b.description || "", richMeta);
    const full = {
      course_id: firstUuid(b.courseId, b.course_id),
      lesson_id: firstUuid(b.lessonId, b.lesson_id),
      title: b.title,
      description: packedDesc,
      unit_title: b.unitTitle || b.unit_title || "",
      questions_count: Array.isArray(b.questions) ? b.questions.length : Number(b.questions) || 0,
      duration: b.duration || "20 دقيقة",
      available_date: dateOrNull(b.date ?? b.available_date, new Date().toISOString().split("T")[0]),
      published: b.published !== false,
      grade: b.grade || "الصف العاشر",
      term: b.term || "الفصل الأول",
      is_visible: b.isVisible !== false,
      section: b.section || "الجميع",
      school: String(b.school || "").trim(),
    };
    const created = await tolerantWrite("assessments", "POST", "assessments?select=id", full, ASSESSMENT_BASE);
    if (created.error) throw new Error(String(created.error));
    let newId: string | null = null;
    if (Array.isArray(created.data) && created.data[0]?.id) newId = created.data[0].id;
    else {
      const { data } = await supabaseQuery<any[]>(
        `assessments?title=eq.${enc(full.title)}&order=created_at.desc&limit=1`,
      );
      newId = data?.[0]?.id || null;
    }
    const cleanQuestions = Array.isArray(b.questions)
      ? b.questions.filter((q: any) => q?.question?.trim() && Array.isArray(q.options) && q.options.filter((o: string) => String(o || "").trim()).length >= 2)
      : [];
    if (newId && cleanQuestions.length) {
      const rows = cleanQuestions.map((q: any, i: number) => ({
        assessment_id: newId,
        question: q.question,
        options: q.options || [],
        correct_answer: Number(q.correctAnswer ?? q.correct_answer ?? 0),
        explanation: q.explanation || "",
        position: Number(q.position) || i + 1,
      }));
      const qr = await supabaseQuery("assessment_questions", { method: "POST", body: rows });
      if (qr.error) throw new Error(String(qr.error));
      await supabaseQuery(`assessments?id=eq.${enc(newId)}`, { method: "PATCH", body: { questions_count: rows.length } });
    }
    res.json({ success: true, message: "تم إنشاء الاختبار وأسئلته بنجاح!", id: newId });
  } catch (err: any) {
    logger.error({ err }, "POST curriculum assessment failed");
    res.status(500).json({ error: "تعذر إنشاء الاختبار" });
  }
});

router.patch("/teacher/curriculum/assessments/:id", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const full: Record<string, any> = { updated_at: new Date().toISOString() };
    if (b.title !== undefined) full.title = b.title;
    if (b.description !== undefined) full.description = b.description;
    if (b.unitTitle !== undefined || b.unit_title !== undefined) full.unit_title = b.unitTitle ?? b.unit_title ?? "";
    if (b.courseId !== undefined || b.course_id !== undefined) full.course_id = firstUuid(b.courseId, b.course_id);
    if (b.lessonId !== undefined || b.lesson_id !== undefined) full.lesson_id = firstUuid(b.lessonId, b.lesson_id);
    if (b.duration !== undefined) full.duration = b.duration;
    if (b.date !== undefined || b.available_date !== undefined) full.available_date = dateOrNull(b.date ?? b.available_date, new Date().toISOString().split("T")[0]);
    if (b.published !== undefined) full.published = !!b.published;
    if (b.grade !== undefined) full.grade = b.grade;
    if (b.term !== undefined) full.term = b.term;
    if (b.isVisible !== undefined || b.is_visible !== undefined) full.is_visible = (b.isVisible ?? b.is_visible) !== false;
    if (b.section !== undefined) full.section = b.section || "الجميع";
    if (b.school !== undefined) full.school = String(b.school || "").trim();
    const hasRichPatch =
      b.htmlContent !== undefined ||
      b.html_content !== undefined ||
      b.htmlFileUrl !== undefined ||
      b.html_file_url !== undefined ||
      b.documentUrl !== undefined ||
      b.document_url !== undefined ||
      b.documentName !== undefined ||
      b.document_name !== undefined ||
      b.examKind !== undefined ||
      b.exam_kind !== undefined ||
      b.allowRetake !== undefined ||
      b.allow_retake !== undefined ||
      b.curriculum !== undefined ||
      b.visibleDays !== undefined ||
      b.visible_days !== undefined ||
      b.description !== undefined;
    if (hasRichPatch) {
      const { data: curRows } = await supabaseQuery<any[]>(`assessments?id=eq.${enc(req.params.id)}&limit=1`);
      const curUnpacked = unpackAssessmentRow(curRows?.[0] || {});
      const nextMeta: RichExamMeta = {
        htmlContent: String(b.htmlContent ?? b.html_content ?? curUnpacked.htmlContent),
        htmlFileUrl: String(b.htmlFileUrl ?? b.html_file_url ?? curUnpacked.htmlFileUrl),
        documentUrl: String(b.documentUrl ?? b.document_url ?? curUnpacked.documentUrl),
        documentName: String(b.documentName ?? b.document_name ?? curUnpacked.documentName),
        examKind: String(b.examKind ?? b.exam_kind ?? curUnpacked.examKind),
        allowRetake:
          b.allowRetake !== undefined
            ? Boolean(b.allowRetake)
            : b.allow_retake !== undefined
              ? Boolean(b.allow_retake)
              : curUnpacked.allowRetake,
        curriculum: b.curriculum !== undefined ? normalizeCurriculumName(b.curriculum) : curUnpacked.curriculum,
        visibleDays:
          b.visibleDays !== undefined
            ? Number(b.visibleDays) || 0
            : b.visible_days !== undefined
              ? Number(b.visible_days) || 0
              : curUnpacked.visibleDays,
      };
      const baseDesc = b.description !== undefined ? String(b.description || "") : curUnpacked.description;
      full.description = packAssessmentDescription(baseDesc, nextMeta);
    }
    const r = await tolerantWrite("assessments", "PATCH", `assessments?id=eq.${enc(req.params.id)}`, full, [...ASSESSMENT_BASE]);
    if (r.error) throw new Error(String(r.error));

    const cleanQuestions = Array.isArray(b.questions)
      ? b.questions.filter((q: any) => q?.question?.trim() && Array.isArray(q.options) && q.options.filter((o: string) => String(o || "").trim()).length >= 2)
      : [];
    if (cleanQuestions.length) {
      await supabaseQuery(`assessment_questions?assessment_id=eq.${enc(req.params.id)}`, { method: "DELETE" });
      const rows = cleanQuestions.map((q: any, i: number) => ({
        assessment_id: req.params.id,
        question: q.question,
        options: q.options || [],
        correct_answer: Number(q.correctAnswer ?? q.correct_answer ?? 0),
        explanation: q.explanation || "",
        position: Number(q.position) || i + 1,
      }));
      const qr = await supabaseQuery("assessment_questions", { method: "POST", body: rows });
      if (!qr.error) {
        await supabaseQuery(`assessments?id=eq.${enc(req.params.id)}`, { method: "PATCH", body: { questions_count: rows.length } });
      }
    }

    res.json({ success: true, message: "تم حفظ الاختبار!" });
  } catch (err: any) {
    logger.error({ err }, "PATCH curriculum assessment failed");
    res.status(500).json({ error: saveError(err, "تعذر حفظ الاختبار") });
  }
});

router.delete("/teacher/curriculum/assessments/:id", requireAdmin, async (req, res) => {
  try {
    const r = await supabaseQuery(`assessments?id=eq.${enc(req.params.id)}`, { method: "DELETE" });
    if (r.error) throw new Error(String(r.error));
    res.json({ success: true, message: "تم حذف الاختبار!" });
  } catch (err: any) {
    logger.error({ err }, "DELETE curriculum assessment failed");
    res.status(500).json({ error: "تعذر حذف الاختبار" });
  }
});

router.get("/curriculum/assessments/:id/questions", async (req, res) => {
  try {
    const { data } = await supabaseQuery<any[]>(
      `assessment_questions?assessment_id=eq.${enc(req.params.id)}&order=position.asc&limit=200`,
    );
    res.json(
      (data || []).map((q) => ({
        id: q.id,
        question: q.question,
        options: q.options || [],
        correctAnswer: q.correct_answer,
        explanation: q.explanation || "",
        position: q.position ?? 1,
      })),
    );
  } catch (err: any) {
    logger.error({ err }, "GET curriculum questions failed");
    res.status(500).json({ error: "تعذر جلب الأسئلة" });
  }
});

/** محاولات الطلاب في اختبار — من تقدّم ومن لم يتقدم (تُحسب القائمة في الواجهة).
 *  تُرجع كل محاولة مع صاحبها: الاسم والصف والمدرسة وأفضل علامة وآخر تقدم. */
router.get("/teacher/curriculum/assessments/:id/attempts", requireAdmin, async (req, res) => {
  try {
    const { data, error } = await supabaseQuery<any[]>(
      `assessment_attempts?assessment_id=eq.${enc(req.params.id)}&order=completed_at.desc&limit=2000`,
    );
    if (error) throw new Error(String(error));
    const uids = [...new Set((data || []).map((a) => a.user_id).filter(Boolean))];
    let profiles: Record<string, any> = {};
    if (uids.length) {
      try {
        const { data: profs } = await supabaseQuery<any[]>(
          `profiles?id=in.(${uids.map(enc).join(",")})&select=id,full_name,grade,school,section,avatar_url&limit=2000`,
        );
        for (const p of profs || []) profiles[p.id] = p;
      } catch { /* تجاهل */ }
    }
    // أفضل محاولة لكل طالب (قد يعيد الطالب الاختبار)
    const best: Record<string, any> = {};
    for (const a of data || []) {
      const prev = best[a.user_id];
      const aDone = a.status === "مكتمل" ? 1 : 0;
      const pDone = prev?.status === "مكتمل" ? 1 : 0;
      if (!prev || aDone > pDone || (aDone === pDone && Number(a.score) > Number(prev.score))) {
        best[a.user_id] = a;
      }
    }
    res.json(
      Object.values(best).map((a: any) => {
        const meta0 = Array.isArray(a.answers) && a.answers[0] && typeof a.answers[0] === "object" ? a.answers[0] : null;
        const answerDetails = Array.isArray(meta0?.answerDetails)
          ? meta0.answerDetails
          : Array.isArray(a.answers)
            ? a.answers.filter((x: any) => x && typeof x === "object" && (x.question || x.selectedAnswer !== undefined || x.selectedOption !== undefined))
            : [];
        return {
          userId: a.user_id,
          score: Number(a.score) || 0,
          rawScore: meta0?.rawScore ?? null,
          maxScore: meta0?.maxScore ?? null,
          correctCount: meta0?.correctCount ?? null,
          totalQuestions: meta0?.totalQuestions ?? (answerDetails.length || null),
          elapsedSeconds: meta0?.elapsedSeconds ?? null,
          tabSwitches: meta0?.tabSwitches ?? 0,
          source: meta0?.source || "",
          answerDetails,
          status: a.status || "مكتمل",
          completedAt: a.completed_at || "",
          attempts: (data || []).filter((x: any) => x.user_id === a.user_id).length,
          student: {
            id: a.user_id,
            name: profiles[a.user_id]?.full_name || "طالب",
            grade: profiles[a.user_id]?.grade || "",
            school: profiles[a.user_id]?.school || "",
            section: profiles[a.user_id]?.section || "",
            avatarUrl: profiles[a.user_id]?.avatar_url || "",
          },
        };
      }),
    );
  } catch (err: any) {
    logger.error({ err }, "GET assessment attempts failed");
    res.status(500).json({ error: "تعذر جلب محاولات الطلاب" });
  }
});

/** تسجيل يدوي لعلامة واجب لطالب لم يسلّم (أو تحديثها) — ينشئ التسليم إن غاب */
router.post("/teacher/curriculum/assignments/:id/record", requireAdmin, async (req, res) => {
  try {
    const assignmentId = String(req.params.id || "");
    const userId = String(req.body?.userId || "").trim();
    if (!assignmentId || !userId) {
      res.status(400).json({ error: "الواجب والطالب مطلوبان" });
      return;
    }
    const score = req.body?.score === null || req.body?.score === "" || req.body?.score === undefined
      ? null
      : Number(req.body.score);
    const { data: existing } = await supabaseQuery<any[]>(
      `assignment_submissions?assignment_id=eq.${enc(assignmentId)}&user_id=eq.${enc(userId)}&select=id&limit=1`,
    );
    if (existing?.[0]?.id) {
      const { error } = await supabaseQuery(`assignment_submissions?id=eq.${enc(existing[0].id)}`, {
        method: "PATCH",
        body: {
          ...(req.body?.score !== undefined ? { score } : {}),
          ...(typeof req.body?.feedback === "string" ? { feedback: req.body.feedback } : {}),
          status: score !== null ? "تم التقييم" : "مُسلَّم",
          reviewed_at: new Date().toISOString(),
        },
      });
      if (error) throw new Error(String(error));
    } else {
      const { error } = await supabaseQuery("assignment_submissions", {
        method: "POST",
        body: [{
          assignment_id: assignmentId,
          user_id: userId,
          answer: "",
          score,
          feedback: typeof req.body?.feedback === "string" ? req.body.feedback : "",
          status: score !== null ? "تم التقييم" : "مُسلَّم",
          submitted_at: new Date().toISOString(),
          reviewed_at: new Date().toISOString(),
        }],
      });
      if (error) throw new Error(String(error));
    }
    res.json({ success: true, message: "تم تسجيل العلامة!" });
  } catch (err: any) {
    logger.error({ err }, "POST hw manual record failed");
    res.status(500).json({ error: "تعذر تسجيل العلامة" });
  }
});

router.post("/teacher/curriculum/assessments/:id/questions", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.question || !Array.isArray(b.options) || b.options.length < 2) {
      res.status(400).json({ error: "السؤال وخياران على الأقل مطلوبان" });
      return;
    }
    const { data: existing } = await supabaseQuery<any[]>(
      `assessment_questions?assessment_id=eq.${enc(req.params.id)}&select=id`,
    );
    const row = {
      assessment_id: req.params.id,
      question: b.question,
      options: b.options,
      correct_answer: Number(b.correctAnswer ?? b.correct_answer ?? 0),
      explanation: b.explanation || "",
      position: Number(b.position) || (existing || []).length + 1,
    };
    const r = await supabaseQuery("assessment_questions", { method: "POST", body: [row] });
    if (r.error) throw new Error(String(r.error));
    await supabaseQuery(`assessments?id=eq.${enc(req.params.id)}`, {
      method: "PATCH",
      body: { questions_count: (existing || []).length + 1 },
    });
    res.json({ success: true, message: "تمت إضافة السؤال!" });
  } catch (err: any) {
    logger.error({ err }, "POST curriculum question failed");
    res.status(500).json({ error: "تعذر إضافة السؤال" });
  }
});

router.delete("/teacher/curriculum/questions/:id", requireAdmin, async (req, res) => {
  try {
    const { data: qrow } = await supabaseQuery<any[]>(
      `assessment_questions?id=eq.${enc(req.params.id)}&select=assessment_id&limit=1`,
    );
    const aid = qrow?.[0]?.assessment_id;
    const r = await supabaseQuery(`assessment_questions?id=eq.${enc(req.params.id)}`, { method: "DELETE" });
    if (r.error) throw new Error(String(r.error));
    if (aid) {
      const { data: rest } = await supabaseQuery<any[]>(`assessment_questions?assessment_id=eq.${enc(aid)}&select=id`);
      await supabaseQuery(`assessments?id=eq.${enc(aid)}`, { method: "PATCH", body: { questions_count: (rest || []).length } });
    }
    res.json({ success: true, message: "تم حذف السؤال!" });
  } catch (err: any) {
    logger.error({ err }, "DELETE curriculum question failed");
    res.status(500).json({ error: "تعذر حذف السؤال" });
  }
});

// ───────────────────────────── الإعلانات (موجهة حسب الصف) ─────────────────────────────
function announcementToJson(a: any) {
  const unpacked = unpackCurriculumTag(a.body || "");
  return {
    id: a.id,
    title: a.title,
    body: unpacked.text,
    curriculum: unpacked.curriculum,
    date: new Date(a.published_at || a.created_at || Date.now()).toLocaleDateString("ar-EG", { month: "short", day: "numeric" }),
    type: a.announcement_type || "إرشاد",
    audience: a.audience || "الجميع",
    grade: a.grade || "الجميع",
    section: a.section || "الجميع",
    school: String(a.school || "").trim(),
    published: a.published !== false,
  };
}

// إعدادات عامة خام للواجهات (الفصل + مفتاح التقسيم) — بدون Zod صارم
router.get("/curriculum/settings", async (_req, res) => {
  try {
    const { data } = await supabaseQuery<any[]>("platform_settings?select=semester,gender_split&limit=1");
    res.json({
      semester: data?.[0]?.semester || "الفصل الأول",
      genderSplit: data?.[0]?.gender_split === true,
    });
  } catch (err: any) {
    logger.error({ err }, "GET /curriculum/settings failed");
    res.json({ semester: "الفصل الأول", genderSplit: false });
  }
});

/* ═══════════════════════════════════════════════════════════════════════
   إعلانات المنصة — قراءة الطالب والمعلم.
   القاعدة: الطالب يرى ما يخص صفّه ومدرسته فقط، والمعلم/الإدارة يرى الكل.
   يُحلّ الطالب من الجلسة تلقائياً فلا يعتمد على الواجهة تمرير student_id
   (كان هذا سبب ظهور قائمة فارغة: استدعاء بلا معرّف ⇒ صفر إعلانات).
   ═══════════════════════════════════════════════════════════════════════ */
router.get("/curriculum/announcements", requireAuth, async (req, res) => {
  try {
    const { grade, curriculum } = req.query as { grade?: string; curriculum?: string };
    const auth = (req as any).auth || null;
    const { data } = await supabaseQuery<any[]>("announcements?order=published_at.desc&limit=100");
    // published=null تُعامل كمنشور (سلوك قديم) — أما false فمسودة صريحة
    const rows = (data || []).map(announcementToJson);

    // المعلم/الإدارة: يرى المنشور **والمسودة** — بلا ذلك لا يرى إعلانه
    // المسودة إطلاقاً فيظنّ أنه ضاع، ولا يستطيع إعادة نشره.
    if (!auth || auth.role === "admin") {
      let list = rows;
      if (curriculum && curriculum !== "الجميع") {
        const targetC = normalizeCurriculumName(curriculum);
        if (targetC === "التأسيس") {
          list = list.filter((a) => a.curriculum === "التأسيس" || a.grade === "التأسيس");
        } else {
          list = list.filter((a) => a.curriculum === targetC || a.curriculum === "الجميع");
        }
      }
      res.json(grade ? list.filter((a) => a.grade === "الجميع" || a.grade === grade) : list);
      return;
    }

    // الطالب: المنشور فقط، ومفلتراً بصفّه ومدرسته ومنهجه
    const all = rows.filter((a) => a.published !== false);

    // الطالب: نحدّد هويته من الجلسة لا من معطيات الطلب
    const profile = await getStudentProfile(auth.userId);
    if (!profile) {
      res.json([]);
      return;
    }
    const splitMap = await getSplitMap();
    const isFndStudent = String(profile.branch || "").includes("تأسيس") || profile.grade === "التأسيس";
    let list = all.filter((a) => {
      if (isFndStudent) {
        return a.curriculum === "التأسيس" || a.grade === "التأسيس";
      }
      return itemVisible(a.grade, a.section, profile.grade, profile.gender, splitMap, a.school, profile.school)
        && curriculumMatches(a.curriculum, profile.branch);
    });
    // grade من الطلب لا يُستخدم كمرشّح إضافي — itemVisible هو المرجع،
    // لأن تمرير صف من الواجهة قد يخالف صف الطالب الحقيقي.
    res.json(list);
  } catch (err: any) {
    logger.error({ err }, "GET /curriculum/announcements failed");
    res.status(500).json({ error: "تعذر جلب الإعلانات" });
  }
});

router.post("/teacher/curriculum/announcements", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.title || !b.body) {
      res.status(400).json({ error: "عنوان الإعلان ونصه مطلوبان" });
      return;
    }
    const full = {
      title: b.title,
      body: packCurriculumTag(b.body, b.curriculum),
      announcement_type: b.type || "إرشاد",
      audience: b.audience || "الجميع",
      grade: b.grade || "الجميع",
      section: b.section || "الجميع",
      school: String(b.school || "").trim(),
      published: b.published !== false,
      published_at: new Date().toISOString(),
    };
    const r = await tolerantWrite("announcements", "POST", "announcements", full, ["title", "body", "announcement_type", "audience", "published", "published_at"]);
    if (r.error) throw new Error(String(r.error));
    // إن سقط عمود school/grade في الترحيلFallbackPublication فصار الإعلان للجميع
    // بصمت — نقيس الفرق ونُبلغ الأستاذ بدل أن نُسقط الاستهداف دون خبر.
    if (r.warned) {
      res.json({
        success: true,
        partial: true,
        message: "نُشر الإعلان، لكن حقلا الصف والمدرسة غير موجودين في قاعدة البيانات — ظهر للجميع بدل الصف والمدرسة المحددين. نفّذ sql_announcements_scope.sql في Supabase.",
      });
      return;
    }
    res.json({ success: true, message: "تم نشر الإعلان بنجاح!" });
  } catch (err: any) {
    logger.error({ err }, "POST curriculum announcement failed");
    res.status(500).json({ error: saveError(err, "تعذر نشر الإعلان") });
  }
});

router.patch("/teacher/curriculum/announcements/:id", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const full: Record<string, any> = {};
    if (b.title !== undefined) full.title = b.title;
    if (b.body !== undefined || b.curriculum !== undefined) {
      let curCurr = b.curriculum;
      let curBody = b.body;
      if (curBody === undefined || curCurr === undefined) {
        const { data: existing } = await supabaseQuery<any[]>(`announcements?id=eq.${enc(req.params.id)}&select=body&limit=1`);
        const unpacked = unpackCurriculumTag(existing?.[0]?.body || "");
        if (curBody === undefined) curBody = unpacked.text;
        if (curCurr === undefined) curCurr = unpacked.curriculum;
      }
      full.body = packCurriculumTag(curBody || "", curCurr);
    }
    if (b.type !== undefined) full.announcement_type = b.type;
    if (b.audience !== undefined) full.audience = b.audience;
    if (b.grade !== undefined) full.grade = b.grade;
    if (b.section !== undefined) full.section = b.section || "الجميع";
  if (b.school !== undefined) full.school = String(b.school || "").trim();
    if (b.published !== undefined) full.published = !!b.published;
    const r = await tolerantWrite("announcements", "PATCH", `announcements?id=eq.${enc(req.params.id)}`, full, ["title", "body", "announcement_type", "audience", "published"]);
    if (r.error) throw new Error(String(r.error));
    if (r.warned) {
      res.json({ success: true, partial: true, message: "حُفظ التعديل، لكن حقلا الصف والمدرسة غير موجودين — نفّذ sql_announcements_scope.sql في Supabase." });
      return;
    }
    res.json({ success: true, message: "تم حفظ الإعلان!" });
  } catch (err: any) {
    logger.error({ err }, "PATCH curriculum announcement failed");
    res.status(500).json({ error: "تعذر حفظ الإعلان" });
  }
});

router.delete("/teacher/curriculum/announcements/:id", requireAdmin, async (req, res) => {
  try {
    const r = await supabaseQuery(`announcements?id=eq.${enc(req.params.id)}`, { method: "DELETE" });
    if (r.error) throw new Error(String(r.error));
    res.json({ success: true, message: "تم حذف الإعلان!" });
  } catch (err: any) {
    logger.error({ err }, "DELETE curriculum announcement failed");
    res.status(500).json({ error: "تعذر حذف الإعلان" });
  }
});

// ───────────────────────────── الواجبات (إدارة خام للمعلم) ─────────────────────────────
function assignmentToJson(a: any) {
  let images: string[] = [];
  try {
    images = Array.isArray(a.images) ? a.images : JSON.parse(a.images || "[]");
  } catch { images = []; }
  const unpacked = unpackCurriculumTag(a.description || "");
  return {
    id: a.id,
    title: a.title,
    description: unpacked.text,
    curriculum: unpacked.curriculum,
    unit: a.unit || "",
    courseId: a.course_id || null,
    lessonId: a.lesson_id || null,
    images: images.filter((u) => String(u || "").trim()),
    dueDate: a.due_date || "",
    points: a.points ?? 0,
    published: a.published !== false,
    grade: a.grade || "الجميع",
    section: a.section || "الجميع",
    school: String(a.school || "").trim(),
  };
}

router.get("/teacher/curriculum/assignments", requireAdmin, async (req, res) => {
  try {
    const { grade, curriculum } = req.query as { grade?: string; curriculum?: string };
    let endpoint = "assignments?order=due_date.asc&limit=200";
    if (grade) endpoint += `&grade=eq.${enc(grade)}`;
    const { data, error } = await supabaseQuery<any[]>(endpoint);
    if (error) throw new Error(String(error));
    let list = (data || []).map(assignmentToJson);
    if (curriculum && curriculum !== "الجميع") {
      const targetC = normalizeCurriculumName(curriculum);
      list = list.filter((a) => a.curriculum === targetC || a.curriculum === "الجميع");
    }
    // عدد التسليمات لكل واجب (لشارة المراجعة عند المعلم)
    let counts: Record<string, number> = {};
    try {
      const ids = list.map((a) => a.id);
      if (ids.length) {
        const { data: subs } = await supabaseQuery<any[]>(
          `assignment_submissions?assignment_id=in.(${ids.map(enc).join(",")})&select=assignment_id&limit=2000`,
        );
        for (const s of subs || []) counts[s.assignment_id] = (counts[s.assignment_id] || 0) + 1;
      }
    } catch { /* تجاهل */ }
    res.json(list.map((a) => ({ ...a, submissionsCount: counts[a.id] || 0 })));
  } catch (err: any) {
    logger.error({ err }, "GET teacher curriculum assignments failed");
    res.status(500).json({ error: "تعذر جلب الواجبات" });
  }
});

router.patch("/teacher/curriculum/assignments/:id", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const full: Record<string, any> = { updated_at: new Date().toISOString() };
    if (b.title !== undefined) full.title = b.title;
    if (b.description !== undefined || b.curriculum !== undefined) {
      let curCurr = b.curriculum;
      let curDesc = b.description;
      if (curDesc === undefined || curCurr === undefined) {
        const { data: existing } = await supabaseQuery<any[]>(`assignments?id=eq.${enc(req.params.id)}&select=description&limit=1`);
        const unpacked = unpackCurriculumTag(existing?.[0]?.description || "");
        if (curDesc === undefined) curDesc = unpacked.text;
        if (curCurr === undefined) curCurr = unpacked.curriculum;
      }
      full.description = packCurriculumTag(curDesc || "", curCurr);
    }
    if (b.unit !== undefined) full.unit = b.unit;
    if (b.courseId !== undefined || b.course_id !== undefined) full.course_id = firstUuid(b.courseId, b.course_id);
    if (b.lessonId !== undefined || b.lesson_id !== undefined) full.lesson_id = firstUuid(b.lessonId, b.lesson_id);
    if (b.images !== undefined) full.images = Array.isArray(b.images) ? b.images.filter((u: unknown) => String(u || "").trim()) : [];
    if (b.dueDate !== undefined || b.due_date !== undefined) full.due_date = dateOrNull(b.dueDate ?? b.due_date);
    if (b.points !== undefined) full.points = Number(b.points) || 0;
    if (b.published !== undefined) full.published = !!b.published;
    if (b.grade !== undefined) full.grade = b.grade || "الجميع";
    if (b.section !== undefined) full.section = b.section || "الجميع";
  if (b.school !== undefined) full.school = String(b.school || "").trim();
    const base = ["title", "description", "unit", "due_date", "points", "published"];
    const r = await tolerantWrite("assignments", "PATCH", `assignments?id=eq.${enc(req.params.id)}`, full, base);
    if (r.error) throw new Error(String(r.error));
    res.json({ success: true, message: "تم حفظ الواجب!" });
  } catch (err: any) {
    logger.error({ err }, "PATCH curriculum assignment failed");
    res.status(500).json({ error: saveError(err, "تعذر حفظ الواجب") });
  }
});

router.delete("/teacher/curriculum/assignments/:id", requireAdmin, async (req, res) => {
  try {
    const r = await supabaseQuery(`assignments?id=eq.${enc(req.params.id)}`, { method: "DELETE" });
    if (r.error) throw new Error(String(r.error));
    res.json({ success: true, message: "تم حذف الواجب!" });
  } catch (err: any) {
    logger.error({ err }, "DELETE curriculum assignment failed");
    res.status(500).json({ error: "تعذر حذف الواجب" });
  }
});

// ───────────────────────────── تسليمات الواجبات (مراجعة المعلم) ─────────────────────────────
function hwPhotosOf(s: any): string[] {
  try {
    if (Array.isArray(s.photos)) return s.photos.filter((u: unknown) => String(u || "").trim());
    if (typeof s.photos === "string" && s.photos.trim()) {
      const p = JSON.parse(s.photos);
      if (Array.isArray(p)) return p.filter((u: unknown) => String(u || "").trim());
    }
    if (s.attachment_url && String(s.attachment_url).trim().startsWith("[")) {
      const p = JSON.parse(s.attachment_url);
      if (Array.isArray(p)) return p.filter((u: unknown) => String(u || "").trim());
    }
    if (s.attachment_url && String(s.attachment_url).trim()) return [String(s.attachment_url)];
  } catch { /* تجاهل */ }
  return [];
}

router.get("/teacher/curriculum/assignments/:id/submissions", requireAdmin, async (req, res) => {
  try {
    const { data, error } = await supabaseQuery<any[]>(
      `assignment_submissions?assignment_id=eq.${enc(req.params.id)}&order=submitted_at.desc&limit=200`,
    );
    if (error) throw new Error(String(error));
    const uids = [...new Set((data || []).map((s) => s.user_id).filter(Boolean))];
    let profiles: Record<string, any> = {};
    if (uids.length) {
      try {
        const { data: profs } = await supabaseQuery<any[]>(
          `profiles?id=in.(${uids.map(enc).join(",")})&select=id,full_name,grade,school,avatar_url&limit=200`,
        );
        for (const p of profs || []) profiles[p.id] = p;
      } catch { /* تجاهل */ }
    }
    res.json(
      (data || []).map((s) => ({
        id: s.id,
        answer: s.answer || "",
        photos: hwPhotosOf(s),
        score: s.score ?? null,
        feedback: s.feedback || "",
        status: s.status || "تم التسليم",
        submittedAt: s.submitted_at || null,
        student: {
          id: s.user_id,
          name: profiles[s.user_id]?.full_name || "طالب",
          grade: profiles[s.user_id]?.grade || "",
          school: profiles[s.user_id]?.school || "",
          avatarUrl: profiles[s.user_id]?.avatar_url || "",
        },
      })),
    );
  } catch (err: any) {
    logger.error({ err }, "GET hw submissions failed");
    res.status(500).json({ error: "تعذر جلب التسليمات" });
  }
});

router.patch("/teacher/curriculum/assignment-submissions/:id", requireAdmin, async (req, res) => {
  try {
    const { score, feedback, status } = req.body || {};
    const full: Record<string, any> = { reviewed_at: new Date().toISOString() };
    if (score !== undefined) full.score = score === null || score === "" ? null : Number(score);
    if (feedback !== undefined) full.feedback = feedback;
    if (status !== undefined) full.status = status;
    else if (full.score !== undefined && full.score !== null) full.status = "تم التقييم";
    const { error } = await supabaseQuery(`assignment_submissions?id=eq.${enc(req.params.id)}`, {
      method: "PATCH",
      body: full,
    });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تم حفظ التقييم!" });
  } catch (err: any) {
    logger.error({ err }, "PATCH hw submission failed");
    res.status(500).json({ error: "تعذر حفظ التقييم" });
  }
});

/* ═══════════════════════════════════════════════════════════════════════════════
   الخصم الجماعي — خصم نقاط من كل طلاب بند واحد دفعة واحدة.
   يطبَّق على من سلّم فقط (Bulkمن لم يسلّم غير مُقيَّمين أصلاً)،
   والعلامة لا تصبح سالبة أبداً افتراضياً.
   ═══════════════════════════════════════════════════════════════════════════════ */
router.post("/teacher/curriculum/:kind/:id/deduct", requireAdmin, async (req, res) => {
  try {
    const kind = String(req.params.kind || "");
    const id = enc(String(req.params.id));
    const { points, studentIds, percent, floorAtZero = true } = req.body || {};

    const pts = Number(points);
    if (!Number.isFinite(pts) || pts === 0) {
      res.status(400).json({ error: "حدد عدد نقاط الخصم" });
      return;
    }

    // جداول التسليم حسب نوع البند
    const table =
      kind === "assignments" ? "assignment_submissions"
      : kind === "notebooks" ? "notebook_submissions"
      : kind === "assessments" ? "assessment_attempts"
      : null;
    if (!table) {
      res.status(400).json({ error: "نوع البند غير معروف" });
      return;
    }

    // اعرف عمود العلامة والصف والمدرسة في هذا الجدول
    const itemTable =
      kind === "assignments" ? "assignments"
      : kind === "notebooks" ? "notebook_tasks"
      : "assessments";
    const itemIdCol =
      kind === "assignments" ? "assignment_id"
      : kind === "notebooks" ? "task_id"
      : "assessment_id";

    const { data: itemRows } = await supabaseQuery<any[]>(
      `${itemTable}?id=eq.${id}&select=id,title,grade,school&limit=1`,
    );
    const item = itemRows?.[0];
    if (!item) {
      res.status(404).json({ error: "البند غير موجود" });
      return;
    }

    // قائمة التسليمات المشمولة
    const rows: any[] = [];
    try {
      const { data } = await supabaseQuery<any[]>(
        `${table}?${itemIdCol}=eq.${id}&select=*&limit=5000`,
      );
      rows.push(...(data || []));
    } catch {
      res.status(500).json({ error: "تعذر جلب تسليمات هذا البند" });
      return;
    }

    // فلترة اختيارية على طلاب محددين
    const wanted = Array.isArray(studentIds) && studentIds.length ? new Set(studentIds.map(String)) : null;

    // ── خصم نسبة مئوية ──
    if (percent !== undefined && percent !== null && percent !== "") {
      const pct = Math.max(-100, Math.min(100, Number(percent)));
      if (!Number.isFinite(pct) || pct === 0) {
        res.status(400).json({ error: "حدد نسبة الخصم" });
        return;
      }
      const updates = rows
        .filter((r) => (wanted ? wanted.has(String(r.user_id)) : true))
        .filter((r) => r.score !== null && r.score !== undefined)
        .map((r) => {
          const cur = Number(r.score) || 0;
          const next = floorAtZero === false ? Math.round(cur * (1 - pct / 100)) : Math.max(0, Math.round(cur * (1 - pct / 100)));
          return { id: r.id, score: next };
        })
        .filter((u) => Number.isFinite(u.score));
      if (!updates.length) {
        res.json({ success: true, updated: 0, message: "لا توجد علامات بعد للخصم منها" });
        return;
      }
      // Supabase لا يPATCH كل صف بقيمة مختلفة في نداء واحد — نحدّث صفاً صفاً
      let ok = 0;
      for (const u of updates) {
        await supabaseQuery(`${table}?id=eq.${enc(u.id)}`, { method: "PATCH", body: { score: u.score } });
        ok++;
      }
      res.json({ success: true, updated: ok, message: `تم خصم ${pct}% من ${ok} علامة` });
      return;
    }

    // ── خصم نقاط ثابتة ──
    const updates = rows
      .filter((r) => (wanted ? wanted.has(String(r.user_id)) : true))
      .map((r) => {
        const cur = Number(r.score) || 0;
        const next = floorAtZero ? Math.max(0, cur - Math.abs(pts)) : cur - Math.abs(pts);
        return { id: r.id, score: next };
      });
    if (!updates.length) {
      res.json({ success: true, updated: 0, message: "لا توجد علامات بعد للخصم منها" });
      return;
    }
    let ok = 0;
    for (const u of updates) {
      await supabaseQuery(`${table}?id=eq.${enc(u.id)}`, { method: "PATCH", body: { score: u.score } });
      ok++;
    }
    res.json({ success: true, updated: ok, message: `تم خصم ${Math.abs(pts)} نقطة من ${ok} طالب` });
  } catch (err: any) {
    logger.error({ err }, "POST deduct failed");
    res.status(500).json({ error: "تعذر تنفيذ الخصم الجماعي" });
  }
});

/* ═══════════════════════════════════════════════════════════════════════════════
   العلامة الموحّدة — منح كل من سلّم الواجب علامة واحدة دفعة واحدة،
   بلا الحاجة لتقييم كل طالب على حدة. تُطبَّق على المسلِّمين فعلاً
   (من لديهم إجابة أو صورة) فقط، ما لم يُحدَّد طلاب بعينهم.
   ═══════════════════════════════════════════════════════════════════════════════ */
router.post("/teacher/curriculum/assignments/:id/bulk-score", requireAdmin, async (req, res) => {
  try {
    const assignmentId = enc(String(req.params.id || ""));
    const { score, feedback, studentIds } = req.body || {};
    if (score === null || score === undefined || score === "") {
      res.status(400).json({ error: "حدد العلامة" });
      return;
    }
    const pts = Number(score);
    if (!Number.isFinite(pts)) {
      res.status(400).json({ error: "العلامة يجب أن تكون رقماً" });
      return;
    }
    const { data: subs, error } = await supabaseQuery<any[]>(
      `assignment_submissions?assignment_id=eq.${assignmentId}&select=id,user_id,answer&limit=2000`,
    );
    if (error) throw new Error(String(error));
    const wanted = Array.isArray(studentIds) && studentIds.length
      ? new Set(studentIds.map((x: unknown) => String(x || "").trim().toLowerCase()))
      : null;
    const hasSolution = (s: any) =>
      !!s && ((s.answer && String(s.answer).trim()) || (Array.isArray(s.photos) && s.photos.filter(Boolean).length));
    const targets = (subs || []).filter((s) => {
      const uid = String(s.user_id || "").trim().toLowerCase();
      if (wanted && !wanted.has(uid)) return false;
      return hasSolution(s);
    });
    if (!targets.length) {
      res.json({ success: true, updated: 0, message: "لا تسليمات مطابقة لمنحها العلامة" });
      return;
    }
    const fb = typeof feedback === "string" && feedback.trim() ? feedback : null;
    const nowIso = new Date().toISOString();
    let ok = 0;
    for (const t of targets) {
      const body: Record<string, any> = { score: pts, status: "تم التقييم", reviewed_at: nowIso };
      if (fb !== null) body.feedback = fb;
      const { error: e2 } = await supabaseQuery(`assignment_submissions?id=eq.${enc(t.id)}`, { method: "PATCH", body });
      if (!e2) ok++;
    }
    res.json({ success: true, updated: ok, message: `تم منح ${ok} طالباً العلامة ${pts} ✓` });
  } catch (err: any) {
    logger.error({ err }, "POST hw bulk-score failed");
    res.status(500).json({ error: "تعذر تطبيق العلامة الموحدة" });
  }
});

/* ═══════════════════════════════════════════════════════════════════════════════
   تسجيل يدوي لاختبار — من لم يجرّبه: يُنشأ له سجل بنتيجة يضعها الأستاذ.
   ═══════════════════════════════════════════════════════════════════════════════ */
router.post("/teacher/curriculum/assessments/:id/record", requireAdmin, async (req, res) => {
  try {
    const { userId, score } = req.body || {};
    if (!userId) {
      res.status(400).json({ error: "حدد الطالب" });
      return;
    }
    const s = score === null || score === undefined || score === "" ? null : Math.max(0, Math.min(100, Number(score)));
    if (s !== null && !Number.isFinite(s)) {
      res.status(400).json({ error: "العلامة يجب أن تكون رقماً بين 0 و100" });
      return;
    }
    const assessmentId = enc(String(req.params.id));

    // لا يُنشأ سجل مكرر: إن وُجد محاولة نحدّثها
    const { data: prev } = await supabaseQuery<any[]>(
      `assessment_attempts?assessment_id=eq.${assessmentId}&user_id=eq.${enc(String(userId))}&limit=1`,
    );

    if (prev?.[0]) {
      await supabaseQuery(`assessment_attempts?id=eq.${enc(prev[0].id)}`, {
        method: "PATCH",
        body: { score: s, status: s === null ? "لم يجرّبه" : "مكتمل" },
      });
    } else {
      await supabaseQuery("assessment_attempts", {
        method: "POST",
        body: [{
          assessment_id: String(req.params.id),
          user_id: String(userId),
          status: s === null ? "لم يجرّبه" : "مكتمل",
          score: s,
          answers: [],
          completed_at: new Date().toISOString(),
        }],
      });
    }
    res.json({ success: true, message: "تم تسجيل النتيجة" });
  } catch (err: any) {
    logger.error({ err }, "POST assessment record failed");
    res.status(500).json({ error: "تعذر تسجيل النتيجة" });
  }
});

/** فتح اختبار (HTML / TAR / مستند) — يمنع الفتح مرتين إلا إذا سمح الأستاذ بإعادة المحاولة */
router.post("/curriculum/assessments/:id/open", requireAuth, async (req, res) => {
  try {
    const assessmentId = String(req.params.id || "").trim();
    const sid = await resolveStudentIdFromRequest(req, res, req.body?.studentId || req.body?.userId);
    if (!sid) {
      res.status(401).json({ error: "يرجى تسجيل الدخول أولاً" });
      return;
    }
    const { data: assRows } = await supabaseQuery<any[]>(`assessments?id=eq.${enc(assessmentId)}&limit=1`);
    const ass = assRows?.[0];
    if (!ass) {
      res.status(404).json({ error: "الاختبار غير موجود" });
      return;
    }
    const rich = unpackAssessmentRow(ass);
    const win = examWindow(ass.available_date, rich.visibleDays);
    if (win.expired) {
      res.status(403).json({
        error: "انتهت مدة ظهور هذا الاختبار — لم يعد متاحاً. راجع أستاذك إن كان ثم خطأ.",
        code: "EXAM_EXPIRED",
        expiresAt: win.expiresAt,
      });
      return;
    }
    const { data: existing } = await supabaseQuery<any[]>(
      `assessment_attempts?assessment_id=eq.${enc(assessmentId)}&user_id=eq.${enc(sid)}&order=completed_at.desc&limit=5`,
    );
    const completedExisting = (existing || []).filter((x) => x.status === "مكتمل" || Number(x.score) > 0);
    if (completedExisting.length && !rich.allowRetake) {
      res.status(403).json({
        error: "تم أداء هذا الاختبار مسبقاً — ممنوع فتح الاختبار أكثر من مرة إلا بإذن الأستاذ.",
        code: "ALREADY_ATTEMPTED",
        score: Number(completedExisting[0]?.score) || 0,
      });
      return;
    }
    const openExisting = (existing || []).find((x) => x.status === "مفتوح" || x.status === "قيد الحل");
    if (openExisting?.id) {
      res.json({ ok: true, attemptId: openExisting.id, allowRetake: rich.allowRetake, resumed: true });
      return;
    }
    const created = await supabaseQuery<any[]>("assessment_attempts?select=id", {
      method: "POST",
      body: [{
        assessment_id: assessmentId,
        user_id: sid,
        status: "مفتوح",
        score: 0,
        answers: [],
        completed_at: new Date().toISOString(),
      }],
    });
    const attemptId = Array.isArray(created.data) ? created.data[0]?.id : null;
    res.json({ ok: true, attemptId, allowRetake: rich.allowRetake });
  } catch (err: any) {
    logger.error({ err }, "POST /curriculum/assessments/:id/open failed");
    res.status(500).json({ error: "تعذر فتح الاختبار" });
  }
});

/** تسجيل علامة الاختبار (مستند / HTML / موقع TAR) تلقائياً عبر الجسر الذكي أو عند التسليم */
router.post("/curriculum/assessments/:id/submit-rich", requireAuth, async (req, res) => {
  try {
    const assessmentId = String(req.params.id || "").trim();
    const b = req.body || {};
    const sid = await resolveStudentIdFromRequest(req, res, b.studentId || b.userId);
    if (!sid) {
      res.status(401).json({ error: "يرجى تسجيل الدخول أولاً" });
      return;
    }
    const { data: assRows } = await supabaseQuery<any[]>(`assessments?id=eq.${enc(assessmentId)}&limit=1`);
    const ass = assRows?.[0];
    if (!ass) {
      res.status(404).json({ error: "الاختبار غير موجود" });
      return;
    }
    const rich = unpackAssessmentRow(ass);
    const incomingDetails = Array.isArray(b.answerDetails)
      ? b.answerDetails.slice(0, 120).map((d: any, idx: number) => ({
          questionIndex: Number(d?.questionIndex ?? idx + 1),
          question: String(d?.question || "").slice(0, 400),
          selectedAnswer: String(d?.selectedAnswer ?? d?.selectedText ?? "").slice(0, 300),
          selectedOption: d?.selectedOption ?? null,
          correctAnswer: d?.correctAnswer != null ? String(d.correctAnswer).slice(0, 300) : null,
          isCorrect: typeof d?.isCorrect === "boolean" ? d.isCorrect : null,
          answeredAt: d?.answeredAt || new Date().toISOString(),
        }))
      : [];
    let rawScore = Number(b.score);
    let computedCorrect = b.correctCount != null ? Number(b.correctCount) : null;
    let computedTotal = b.totalQuestions != null ? Number(b.totalQuestions) : (incomingDetails.length || null);
    if (incomingDetails.length) {
      const graded = incomingDetails.filter((d: any) => typeof d.isCorrect === "boolean");
      if (graded.length) {
        const correctCnt = graded.filter((d: any) => d.isCorrect === true).length;
        computedCorrect = correctCnt;
        const denom = Math.max(computedTotal || 0, graded.length);
        if (!Number.isFinite(rawScore) || rawScore === 0) {
          rawScore = Math.round((correctCnt / denom) * 100);
        }
      }
    }
    const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, Math.round(rawScore))) : 0;
    const attemptId = b.attemptId ? String(b.attemptId) : null;
    const answerMeta = [{
      source: String(b.source || "smart-bridge"),
      rawScore: b.rawScore ?? computedCorrect ?? null,
      maxScore: b.maxScore ?? computedTotal ?? null,
      correctCount: computedCorrect,
      totalQuestions: computedTotal,
      elapsedSeconds: b.elapsedSeconds != null ? Math.max(0, Math.round(Number(b.elapsedSeconds))) : null,
      tabSwitches: b.tabSwitches != null ? Math.max(0, Math.round(Number(b.tabSwitches))) : 0,
      matchedText: b.matchedText ? String(b.matchedText).slice(0, 200) : "",
      answerDetails: incomingDetails,
      submittedAt: new Date().toISOString(),
    }];

    if (attemptId) {
      await supabaseQuery(`assessment_attempts?id=eq.${enc(attemptId)}&user_id=eq.${enc(sid)}`, {
        method: "PATCH",
        body: {
          score,
          status: b.status || "مكتمل",
          answers: answerMeta,
          completed_at: new Date().toISOString(),
        },
      });
      res.json({ success: true, score, attemptId });
      return;
    }

    const { data: existing } = await supabaseQuery<any[]>(
      `assessment_attempts?assessment_id=eq.${enc(assessmentId)}&user_id=eq.${enc(sid)}&order=completed_at.desc&limit=1`,
    );
    if (existing?.[0]) {
      if (!rich.allowRetake && existing[0].status === "مكتمل" && Number(existing[0].score) >= score) {
        res.json({ success: true, score: Number(existing[0].score) || score, attemptId: existing[0].id });
        return;
      }
      await supabaseQuery(`assessment_attempts?id=eq.${enc(existing[0].id)}`, {
        method: "PATCH",
        body: {
          score,
          status: b.status || "مكتمل",
          answers: answerMeta,
          completed_at: new Date().toISOString(),
        },
      });
      res.json({ success: true, score, attemptId: existing[0].id });
      return;
    }

    const created = await supabaseQuery<any[]>("assessment_attempts?select=id", {
      method: "POST",
      body: [{
        assessment_id: assessmentId,
        user_id: sid,
        status: b.status || "مكتمل",
        score,
        answers: answerMeta,
        completed_at: new Date().toISOString(),
      }],
    });
    res.json({ success: true, score, attemptId: Array.isArray(created.data) ? created.data[0]?.id : null });
  } catch (err: any) {
    logger.error({ err }, "POST /curriculum/assessments/:id/submit-rich failed");
    res.status(500).json({ error: "تعذر حفظ نتيجة الاختبار" });
  }
});

/** إعادة فتح محاولة لطالب محدد من لوحة الأستاذ */
router.delete("/teacher/curriculum/assessments/:id/attempts/:userId", requireAdmin, async (req, res) => {
  try {
    await supabaseQuery(
      `assessment_attempts?assessment_id=eq.${enc(req.params.id)}&user_id=eq.${enc(req.params.userId)}`,
      { method: "DELETE" },
    );
    res.json({ success: true, message: "تمت إعادة فتح الاختبار للطالب بنجاح" });
  } catch (err: any) {
    logger.error({ err }, "DELETE assessment attempt failed");
    res.status(500).json({ error: "تعذر إعادة فتح المحاولة" });
  }
});

export default router;
