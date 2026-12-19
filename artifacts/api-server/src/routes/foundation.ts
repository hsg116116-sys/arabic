import { Router, type IRouter } from "express";
import { supabaseQuery } from "../lib/supabase";
import { requireAuth, requireAdmin, type AuthedRequest } from "../middlewares/auth";
import { cloudinaryDeliveryUrl } from "../lib/cloudinary";
import {
  SHARD_QUOTA_BYTES,
  createFoundationSignedUpload,
  deleteFoundationStoredFile,
  getFoundationShardsStatus,
  getRecentFoundationFiles,
  recordFoundationFileUpload,
  uploadFoundationBufferToShard,
  type FoundationMediaType,
} from "../lib/foundation-storage";
import { logger } from "../lib/logger";

const router: IRouter = Router();

// ============================================================================
// قسم "التأسيس" — قسم خاص لمجموعة يختارها الأستاذ بالاسم.
// لا وحدات ولا واجبات ولا اختبارات هنا: دروس فقط (نص/صورة/فيديو/HTML/مختلط).
//
// قاعدة الحماية: الوصول لا يُشتق من أي مُعامل في الرابط ولا من تمرير student_id.
// مصدر الحقيقة الوحيد = سطر واحد في foundation_members باسم الطالب نفسه.
// أي طالب مرّر id قسماً لا ينتمي إليه يُردّ عليه 404 فوراً (لا نكشف وجود القسم أصلاً).
// ============================================================================

const enc = (v: string | string[] | undefined): string =>
  encodeURIComponent(Array.isArray(v) ? v[0] ?? "" : v ?? "");

const V7_HINT = "نفّذ الملف sql_foundation_v7.sql في Supabase ← SQL Editor أولاً.";
const V10_HINT = "نفّذ الملف sql_foundation_units_v10.sql في Supabase ← SQL Editor لتفعيل الأقسام الفرعية.";

const KINDS = new Set(["text", "image", "video", "html", "mixed", "document"]);
const kindOf = (v: unknown): string => {
  const k = String(v || "text").toLowerCase();
  return KINDS.has(k) ? k : "text";
};

/** قائمة JSONB قد تصل نصاً أو مصفوفة — نطبّعها دائماً */
function jsonList(raw: any): any[] {
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// ────────────────────────────────────────────────────────────────────────────
// ذاكرة صلاحية خفيفة: فحص "هل أنا عضو؟" يتكرر مع كل فتح — نخزّنه 15 ثانية
// حتى يفتح الطالب أقسامه فوراً، ويبطُل فور تعديل الأستاذ للأعضاء.
// ────────────────────────────────────────────────────────────────────────────
type AccessEntry = { ok: boolean; at: number };
const accessCache = new Map<string, AccessEntry>();
const ACCESS_TTL = 15 * 1000;
const ACCESS_MAX = 5000;

function cacheKey(sectionId: string, userId: string) {
  return `${sectionId}::${userId}`;
}

/** يُستدعى بعد أي تعديل على الأعضاء حتى لا ينتظر الطالب fifteen ثانية */
export function invalidateFoundationAccess(sectionId?: string | null, userId?: string | null): void {
  if (!sectionId) {
    accessCache.clear();
    return;
  }
  for (const key of accessCache.keys()) {
    if (key.startsWith(`${sectionId}::`) || (userId && key.endsWith(`::${userId}`))) {
      accessCache.delete(key);
    }
  }
}

export type FoundationIntakeData = {
  requestRef: string;
  age: string;
  country: string;
  city: string;
  phone: string;
  educationLevel: string;
  studiedArabicBefore: string;
  arabicSelfLevel: string;
  learningGoal: string;
  improvementAreas: string[];
  studyMode: string;
  preferredTimes: string[];
  weeklyDays: string;
  notes: string;
  submittedAt: string;
  status: "pending" | "approved" | "rejected";
  reviewedAt: string;
  rejectionReason: string;
};

export function normalizeFoundationIntake(raw: any): FoundationIntakeData | null {
  if (!raw || typeof raw !== "object") return null;
  const str = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);
  const strList = (v: unknown) =>
    Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, 12) : [];
  const refRaw = str(raw.requestRef || raw.id, 40);
  const fallbackRef = `TA-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
  const rawStatus = str(raw.status, 20);
  const status: "pending" | "approved" | "rejected" =
    rawStatus === "approved" || rawStatus === "rejected" ? rawStatus : "pending";
  const intake: FoundationIntakeData = {
    requestRef: refRaw || fallbackRef,
    age: str(raw.age, 12),
    country: str(raw.country, 80),
    city: str(raw.city, 80),
    phone: str(raw.phone, 40),
    educationLevel: str(raw.educationLevel ?? raw.lvl, 80),
    studiedArabicBefore: str(raw.studiedArabicBefore ?? raw.prev, 40),
    arabicSelfLevel: str(raw.arabicSelfLevel ?? raw.self, 60),
    learningGoal: str(raw.learningGoal ?? raw.why, 500),
    improvementAreas: strList(raw.improvementAreas ?? raw.imp),
    studyMode: str(raw.studyMode ?? raw.mode, 60),
    preferredTimes: strList(raw.preferredTimes ?? raw.times),
    weeklyDays: str(raw.weeklyDays ?? raw.days, 12),
    notes: str(raw.notes ?? raw.note, 600),
    submittedAt: str(raw.submittedAt ?? raw.at, 60) || new Date().toISOString(),
    status,
    reviewedAt: str(raw.reviewedAt, 60),
    rejectionReason: str(raw.rejectionReason, 400),
  };
  const hasAny = Boolean(
    intake.age || intake.country || intake.city || intake.educationLevel || intake.learningGoal || intake.studyMode || intake.status,
  );
  return hasAny ? intake : null;
}

export async function saveFoundationIntake(
  userId: string,
  rawIntake: unknown,
): Promise<FoundationIntakeData | null> {
  const intake = normalizeFoundationIntake(rawIntake);
  if (!userId || !intake) return null;
  try {
    const { data: existingRows } = await supabaseQuery<any[]>(
      `student_portal_profiles?student_id=eq.${enc(userId)}&select=student_id,settings,bio&limit=1`,
    );
    const existing = existingRows?.[0] || null;
    const prevSettings =
      existing?.settings && typeof existing.settings === "object" && !Array.isArray(existing.settings)
        ? existing.settings
        : { anim: 1, fs: 16, nt: 1, na: 1, nc: 1, dark: 0 };
    const nextSettings = { ...prevSettings, foundationIntake: intake };
    const nextBio = String(existing?.bio || "").trim() || intake.learningGoal || "";
    const nowIso = new Date().toISOString();

    if (existing) {
      await supabaseQuery(`student_portal_profiles?student_id=eq.${enc(userId)}`, {
        method: "PATCH",
        body: {
          settings: nextSettings,
          bio: nextBio,
          updated_at: nowIso,
        },
      });
    } else {
      await supabaseQuery("student_portal_profiles?on_conflict=student_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates" },
        body: [{
          student_id: userId,
          settings: nextSettings,
          bio: nextBio,
          updated_at: nowIso,
        }],
      });
    }
  } catch (err) {
    logger.warn({ err, userId }, "saveFoundationIntake to student_portal_profiles failed");
  }

  // حفظ إضافي صامت في foundation_applications إن وُجد الجدول في Supabase
  try {
    await supabaseQuery("foundation_applications", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: [{
        user_id: userId,
        request_ref: intake.requestRef,
        age: Number(intake.age) || null,
        country: intake.country,
        city: intake.city,
        phone: intake.phone,
        education_level: intake.educationLevel,
        studied_arabic_before: intake.studiedArabicBefore,
        arabic_self_level: intake.arabicSelfLevel,
        learning_goal: intake.learningGoal,
        improvement_areas: intake.improvementAreas,
        study_mode: intake.studyMode,
        preferred_times: intake.preferredTimes,
        weekly_days: Number(intake.weeklyDays) || null,
        notes: intake.notes,
        submitted_at: intake.submittedAt,
      }],
    });
  } catch { /* اختياري إذا لم يُنشأ جدول مستقل */ }

  return intake;
}

export async function enrollUserInVisibleFoundation(userId: string): Promise<void> {
  if (!userId) return;
  try {
    const { data: sections } = await supabaseQuery<any[]>(
      "foundation_sections?is_visible=eq.true&select=id&limit=200",
    );
    const ids = (sections || []).map((s: any) => s.id).filter(Boolean);
    if (!ids.length) return;
    await supabaseQuery("foundation_members", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates" },
      body: ids.map((section_id: string) => ({ section_id, user_id: userId })),
    });
    invalidateFoundationAccess(null, userId);
  } catch (err) {
    logger.warn({ err, userId }, "enrollUserInVisibleFoundation failed");
  }
}

/** فحص صلاحية الطالب في قسم — استعلام واحد مفهرس (أقل من جزء من الثانية) */
export async function hasAccess(sectionId: string, userId: string): Promise<boolean> {
  if (!sectionId || !userId) return false;
  const key = cacheKey(sectionId, userId);
  const now = Date.now();
  const hit = accessCache.get(key);
  if (hit && now - hit.at < ACCESS_TTL) return hit.ok;

  let ok = false;
  try {
    const { data, error } = await supabaseQuery<any[]>(
      `foundation_members?section_id=eq.${enc(sectionId)}&user_id=eq.${enc(userId)}&select=id&limit=1`,
    );
    if (error) {
      logger.warn({ error, sectionId }, "foundation access check failed");
      return false;
    }
    ok = Array.isArray(data) && data.length > 0;
  } catch (err) {
    logger.warn({ err, sectionId }, "foundation access check threw");
    return false;
  }

  if (accessCache.size >= ACCESS_MAX) accessCache.clear();
  accessCache.set(key, { ok, at: now });
  return ok;
}

/** middleware: الطالب داخل قسم لا يخصّه يُمنع فوراً — نردّ 404 لا 403 حتى لا نكشف أن القسم موجود أصلاً */
async function requireFoundationAccess(req: any, res: any, next: any) {
  try {
    const auth = (req as AuthedRequest).auth;
    if (!auth?.userId) {
      res.status(401).json({ error: "سجل الدخول أولاً للمتابعة." });
      return;
    }
    if (auth.role === "admin") {
      // الأستاذ معاينته لكل أقسامه — بلا استعلام إضافي
      next();
      return;
    }
    const sectionId = String(req.params?.id || req.params?.sectionId || "");
    const ok = await hasAccess(sectionId, auth.userId);
    if (!ok) {
      // لا نكشف وجود القسم أصلاً — 404 أأمن من 403 في قسم خاص
      res.status(404).json({ error: "هذا القسم غير متاح لحسابك." });
      return;
    }
    next();
  } catch (err: any) {
    logger.error({ err }, "requireFoundationAccess failed");
    res.status(500).json({ error: "تعذر التحقق من صلاحية القسم — " + V7_HINT });
  }
}

function sectionToJson(s: any) {
  return {
    id: s.id,
    title: s.title || "قسم بلا اسم",
    subtitle: s.subtitle || "",
    description: s.description || "",
    coverUrl: s.cover_url || "",
    color: s.color || "#17413f",
    icon: s.icon || "sparkles",
    sortOrder: s.sort_order ?? 1,
    isLocked: !!s.is_locked,
    isVisible: s.is_visible !== false,
    isPublished: s.is_published !== false,
    createdAt: s.created_at || null,
    updatedAt: s.updated_at || null,
  };
}

function unitToJson(u: any) {
  return {
    id: u.id,
    sectionId: u.section_id,
    title: u.title || "قسم فرعي بلا اسم",
    description: u.description || "",
    coverUrl: u.cover_url || "",
    color: u.color || "",
    icon: u.icon || "book-open",
    sortOrder: u.sort_order ?? 1,
    isLocked: !!u.is_locked,
    isVisible: u.is_visible !== false,
    isVirtual: false,
  };
}

/** قسم فرعي وهمي يحوي دروس المستوى كلّها — يُستخدم قبل تنفيذ ملف V10 فقط */
function virtualUnit(sectionId: string): any {
  return {
    id: `__flat__${sectionId}`,
    section_id: sectionId,
    title: "دروس المستوى",
    description: "",
    cover_url: "",
    color: "",
    icon: "book-open",
    sort_order: 1,
    is_locked: false,
    is_visible: true,
  };
}

// ---------------------------------------------------------------------------
// بنية التأسيس ثلاثية المستويات: القسم ← القسم الفرعي ← الدرس.
// جدول foundation_units أُضيف في ملف V10. قبل تنفيذه نعمل مسطّحاً: قسم
// فرعي واحد وهمي لكل مستوى يحمل دروسه — فالموقع لا ينكسر أبداً، ويصحّ
// وحده تلقائياً بعد تنفيذ الملف.
// ---------------------------------------------------------------------------
let unitsTableCheckAt = 0;
let unitsTableReady = false;
const UNITS_TABLE_TTL = 60 * 1000;

export async function hasUnitsTable(): Promise<boolean> {
  if (Date.now() - unitsTableCheckAt < UNITS_TABLE_TTL) return unitsTableReady;
  unitsTableCheckAt = Date.now();
  const { error } = await supabaseQuery("foundation_units?select=id&limit=1");
  unitsTableReady = !error;
  if (!unitsTableReady) logger.warn({ hint: V10_HINT }, "foundation_units not ready — running flat");
  return unitsTableReady;
}

// ---------------------------------------------------------------------------
// كتل الدرس: الدرس الواحد يحمل عناصر متعددة مرتبة (نص، صور، فيديو، HTML).
// تُخزَّن كمغلف JSON في body_text نفسه — بلا أعمدة جديدة وبلا ترحيل:
//   {"v":1,"blocks":[{"id":"b1","type":"text","text":"..."}, ...]}
// الدرس القديم (نص عادي) يُقرأ كما كان تماماً — التوافق الكامل مضمون.
// ---------------------------------------------------------------------------

/** يستخرج الكتل من الدرس، أو null إن كان درساً قديماً أحادي المحتوى */
function lessonBlocksOf(l: any): Array<{ id?: string; type: string; [k: string]: any }> | null {
  try {
    const raw = l?.body_text;
    if (!raw || typeof raw !== "string" || raw[0] !== "{") return null;
    const o = JSON.parse(raw);
    if (!o || o.v !== 1 || !Array.isArray(o.blocks)) return null;
    return o.blocks.filter((b: any) => b && typeof b.type === "string");
  } catch {
    return null;
  }
}

/** معاينة نصية للقوائم: أول كتلة نصية، وإلا النص القديم كما كان */
function lessonTextPreview(l: any): string {
  const raw = String(l?.body_text || "");
  if (raw.startsWith("{")) {
    const blocks = lessonBlocksOf(l) || [];
    const first = blocks.find((b) => b.type === "text" && String(b.text || "").trim());
    return String(first?.text || l?.description || "").slice(0, 140);
  }
  return raw.slice(0, 140);
}

function lessonToJson(l: any, opts: { full?: boolean; done?: boolean } = {}) {
  const images = jsonList(l.images);
  const blocks = lessonBlocksOf(l) || [];
  const blockImagesCount = blocks.reduce(
    (sum, b) => sum + (b.type === "images" && Array.isArray(b.images) ? b.images.filter(Boolean).length : 0),
    0,
  );
  const blockVideosCount = blocks.filter((b) => b.type === "video" && String(b.url || "").trim()).length;
  const blockDocsCount = blocks.filter((b) => b.type === "document" && String(b.docUrl || "").trim()).length;
  const blockHtmlCount = blocks.filter(
    (b) => b.type === "html" && (String(b.html || "").trim() || String(b.fileUrl || "").trim()),
  ).length;
  const exercisesCount = blocks.reduce(
    (sum, b) => sum + (b.type === "exercises" && Array.isArray(b.items) ? b.items.length : 0),
    0,
  );
  const totalImages = images.length > 0 ? Math.max(images.length, blockImagesCount) : blockImagesCount;
  const hasVideo = !!l.video_url || blockVideosCount > 0;
  const hasHtml = !!l.html_content || !!l.html_file_url || blockHtmlCount > 0;
  const base = {
    id: l.id,
    sectionId: l.section_id,
    unitId: l.unit_id || `__flat__${l.section_id}`,
    title: l.title || "درس بلا اسم",
    description: l.description || "",
    kind: kindOf(l.kind),
    position: l.position ?? 1,
    isLocked: !!l.is_locked,
    isVisible: l.is_visible !== false,
    done: !!opts.done,
    // عدد العناصر داخل الدرس (0 = درس قديم أحادي) — لشارة "N عناصر" بلوحة المعلم
    blockCount: blocks.length,
    imageCount: totalImages,
    videoCount: Math.max(l.video_url ? 1 : 0, blockVideosCount),
    docCount: blockDocsCount,
    exercisesCount,
    hasVideo,
    hasHtml,
  };
  if (!opts.full) {
    // بطاقة مختصرة للقائمة — بدون المحتوى الثقيل
    return {
      ...base,
      coverUrl: l.cover_url || "",
      textPreview: lessonTextPreview(l),
    };
  }
  return {
    ...base,
    coverUrl: l.cover_url || "",
    bodyText: l.body_text || "",
    images,
    videoUrl: l.video_url || "",
    videoCaption: l.video_caption || "",
    htmlContent: l.html_content || "",
    htmlFileUrl: l.html_file_url || "",
  };
}

// ============================================================================
// واجهة الطالب
// ============================================================================

/** يبني شجرة القسم ← الأقسام الفرعية ← الدروس مع عدّاداتها.
 *  بدون جدول الأقسام الفرعية يبني شجرة مسطّحة: قسم فرعي واحد لكل مستوى. */
function buildSectionTree(
  sections: any[],
  lessons: any[],
  done: Set<string>,
  opts: { units: any[] | null; memberCount?: Record<string, number> },
) {
  const lessonsByUnit: Record<string, any[]> = {};
  const unitIds = new Set((opts.units || []).map((u: any) => u.id));
  for (const l of lessons) {
    // درس بلا قسم فرعي (أُنشئ قبل V10 أو حُذف قسمه) ينزل في القسم الفرعي الأول
    const key = unitIds.has(l.unit_id) ? l.unit_id : `__first__${l.section_id}`;
    (lessonsByUnit[key] ||= []).push(l);
  }

  return sections.map((s: any) => {
    const sectionUnits = opts.units
      ? (opts.units || []).filter((u: any) => u.section_id === s.id)
      : [];

    let units = sectionUnits
      .map((u: any) => {
        const list = [...(lessonsByUnit[u.id] || [])];
        // دروس بلا قسم فرعي تُلحق بأول قسم فرعي ظاهر في المستوى
        const orphans = lessonsByUnit[`__first__${s.id}`] || [];
        if (u === sectionUnits[0]) list.push(...orphans);
        const doneCount = list.filter((l: any) => done.has(l.id)).length;
        return {
          ...unitToJson(u),
          lessonsCount: list.length,
          doneCount,
          totalCount: list.length,
          lessons: list.map((l: any) => lessonToJson(l, { full: true, done: done.has(l.id) })),
        };
      })
      .sort((a: any, b: any) => (a.sortOrder ?? 1) - (b.sortOrder ?? 1));

    // مستوى بلا أقسام فرعية بعد (فارغ أو جدول غير منفّذ) → قسم وهمي واحد
    if (!units.length) {
      const list = lessons.filter((l: any) => l.section_id === s.id);
      const doneCount = list.filter((l: any) => done.has(l.id)).length;
      units = [
        {
          ...unitToJson(virtualUnit(s.id)),
          isVirtual: true,
          lessonsCount: list.length,
          doneCount,
          totalCount: list.length,
          lessons: list.map((l: any) => lessonToJson(l, { full: true, done: done.has(l.id) })),
        },
      ];
    }

    const totalCount = units.reduce((a: number, u: any) => a + u.totalCount, 0);
    const doneCount = units.reduce((a: number, u: any) => a + u.doneCount, 0);
    return {
      ...sectionToJson(s),
      memberCount: opts.memberCount?.[s.id] || 0,
      lessonsCount: totalCount,
      doneCount,
      totalCount,
      unitsCount: units.length,
      units,
    };
  });
}

/** أقسام التأسيس المسموحة لهذا الطالب فقط — فحص واحد مفهرس ثم قراءة القسم */
router.get("/foundation/sections", requireAuth, async (req, res) => {
  try {
    const auth = (req as AuthedRequest).auth!;

    // الأستاذ معاين: يرى كل أقسامه غير المخفية
    if (auth.role === "admin") {
      const { data } = await supabaseQuery<any[]>(
        "foundation_sections?is_visible=eq.true&order=sort_order.asc&limit=200",
      );
      res.json((data || []).map((s) => ({ ...sectionToJson(s), memberCount: 0, lessonsCount: 0, doneCount: 0, totalCount: 0 })));
      return;
    }

    // الطالب: صفوف العضوية وحدها (لاexists-check مكلف)
    const { data: memberships, error: memErr } = await supabaseQuery<any[]>(
      `foundation_members?user_id=eq.${enc(auth.userId)}&select=section_id&limit=200`,
    );
    if (memErr) throw new Error(String(memErr));
    const ids = [...new Set((memberships || []).map((m: any) => m.section_id).filter(Boolean))];
    if (!ids.length) {
      res.json([]);
      return;
    }

    const [{ data: sections }, { data: counts }, { data: lessons }, { data: progress }] = await Promise.all([
      supabaseQuery<any[]>(
        `foundation_sections?id=in.(${ids.map(enc).join(",")})&is_visible=eq.true&order=sort_order.asc&limit=200`,
      ),
      supabaseQuery<any[]>(`foundation_members?section_id=in.(${ids.map(enc).join(",")})&select=section_id&limit=3000`),
      supabaseQuery<any[]>(
        `foundation_lessons?section_id=in.(${ids.map(enc).join(",")})&is_visible=eq.true&select=id,section_id&limit=3000`,
      ),
      supabaseQuery<any[]>(
        `foundation_progress?user_id=eq.${enc(auth.userId)}&select=lesson_id&limit=1000`,
      ),
    ]);

    const memberCount: Record<string, number> = {};
    for (const m of counts || []) memberCount[m.section_id] = (memberCount[m.section_id] || 0) + 1;

    const lessonsBySection: Record<string, string[]> = {};
    for (const l of lessons || []) (lessonsBySection[l.section_id] ||= []).push(l.id);

    const doneSet = new Set<string>((progress || []).map((p: any) => p.lesson_id));
    const doneBySection: Record<string, number> = {};
    for (const [sid, lids] of Object.entries(lessonsBySection)) {
      doneBySection[sid] = lids.filter((id) => doneSet.has(id)).length;
    }

    res.json(
      (sections || []).map((s: any) => {
        const total = (lessonsBySection[s.id] || []).length;
        return {
          ...sectionToJson(s),
          memberCount: memberCount[s.id] || 0,
          lessonsCount: total,
          doneCount: doneBySection[s.id] || 0,
          totalCount: total,
        };
      }),
    );
  } catch (err: any) {
    logger.error({ err }, "GET /foundation/sections failed");
    res.status(500).json({ error: "تعذر تحميل أقسام التأسيس — " + V7_HINT });
  }
});

/**
 * الـ STREAM — كل دروس التأسيس دفعة واحدة وبترتيبها.
 * الطالب لا "يدخل" كل قسم ولا كل درس: يفتح التأسيس مرة واحدة ويقرأ متصلاً
 * (نص تحت نص، صورة تحت صورة) — لهذا نجمع كل شيء في طلب واحد لا عدة.
 * الإرجاع: { sections: [{...section, lessons:[درس كامل…]}], stats }
 */
router.get("/foundation/stream", requireAuth, async (req, res) => {
  try {
    const auth = (req as AuthedRequest).auth!;

    // الأستاذ معاين: كل أقسامه
    let ids: string[] | null = null;
    if (auth.role !== "admin") {
      const { data: memberships, error } = await supabaseQuery<any[]>(
        `foundation_members?user_id=eq.${enc(auth.userId)}&select=section_id&limit=200`,
      );
      if (error) throw new Error(String(error));
      ids = [...new Set((memberships || []).map((m: any) => m.section_id).filter(Boolean))];
      if (!ids.length) {
        res.json({ sections: [], stats: { sections: 0, lessons: 0, done: 0, percent: 0 } });
        return;
      }
    }

    // الأقسام تُرشَّح بـ id، والدروس تُرشَّح بـ section_id — الخلط بينهما يجعل
// الطالب يرى أقساماً فارغة دائماً لأن id للدرس لا يساوي id للقسم أبداً.
    const sectionFilter = ids ? `&id=in.(${ids.map(enc).join(",")})` : "";
    const lessonFilter = ids ? `&section_id=in.(${ids.map(enc).join(",")})` : "";
    const unitFilter = ids ? `&section_id=in.(${ids.map(enc).join(",")})` : "";
    const unitsReady = await hasUnitsTable();
    const [{ data: sections }, { data: lessons }, { data: progress }, { data: units }] = await Promise.all([
      supabaseQuery<any[]>(`foundation_sections?is_visible=eq.true&order=sort_order.asc${sectionFilter}&limit=200`),
      supabaseQuery<any[]>(`foundation_lessons?is_visible=eq.true&order=position.asc${lessonFilter}&limit=1000`),
      supabaseQuery<any[]>(`foundation_progress?user_id=eq.${enc(auth.userId)}&select=lesson_id&limit=2000`),
      unitsReady
        ? supabaseQuery<any[]>(`foundation_units?is_visible=eq.true&order=sort_order.asc${unitFilter}&limit=500`)
        : Promise.resolve({ data: null, error: null, count: null }),
    ]);

    const done = new Set<string>((progress || []).map((p: any) => p.lesson_id));
    const out = buildSectionTree(sections || [], lessons || [], done, { units: units || null });

    const totalLessons = out.reduce((a, s) => a + s.totalCount, 0);
    const totalDone = out.reduce((a, s) => a + s.doneCount, 0);
    res.json({
      sections: out,
      stats: {
        sections: out.length,
        units: out.reduce((a, s) => a + s.unitsCount, 0),
        lessons: totalLessons,
        done: totalDone,
        percent: totalLessons > 0 ? Math.round((totalDone / totalLessons) * 100) : 0,
      },
    });
  } catch (err: any) {
    logger.error({ err }, "GET /foundation/stream failed");
    res.status(500).json({ error: "تعذر تحميل محتوى التأسيس — " + V7_HINT });
  }
});

/** فحص صلاحية فوري لـقسم واحد — أخف نقطة في النظام (استعلام واحد مفهرس) */
router.get("/foundation/sections/:id/access", requireAuth, async (req, res) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const ok = await hasAccess(String(req.params.id), auth.userId);
    res.json({ allowed: ok, role: auth.role });
  } catch (err: any) {
    logger.error({ err }, "GET foundation access failed");
    res.status(500).json({ error: "تعذر التحقق" });
  }
});

/** قسم واحد + دروسه — محمي بالكامل (لا وجود للعضو = 404) */
router.get("/foundation/sections/:id", requireAuth, requireFoundationAccess, async (req, res) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const sectionId = String(req.params.id);

    const { data: sRows } = await supabaseQuery<any[]>(
      `foundation_sections?id=eq.${enc(sectionId)}&is_visible=eq.true&limit=1`,
    );
    const section = sRows?.[0];
    if (!section) {
      res.status(404).json({ error: "القسم غير موجود أو مخفي." });
      return;
    }

    const { data: lessons } = await supabaseQuery<any[]>(
      `foundation_lessons?section_id=eq.${enc(sectionId)}&is_visible=eq.true&order=position.asc&limit=300`,
    );
    const { data: progress } = await supabaseQuery<any[]>(
      `foundation_progress?user_id=eq.${enc(auth.userId)}&select=lesson_id&limit=1000`,
    );
    const done = new Set<string>((progress || []).map((p: any) => p.lesson_id));
    const { count: memberCount } = await supabaseQuery(
      `foundation_members?section_id=eq.${enc(sectionId)}&select=id`,
      { headers: { Prefer: "count=exact" } },
    );

    res.json({
      ...sectionToJson(section),
      memberCount: memberCount ?? 0,
      lessonsCount: (lessons || []).length,
      doneCount: (lessons || []).filter((l: any) => done.has(l.id)).length,
      totalCount: (lessons || []).length,
      lessons: (lessons || []).map((l: any) => lessonToJson(l, { done: done.has(l.id) })),
    });
  } catch (err: any) {
    logger.error({ err }, "GET /foundation/sections/:id failed");
    res.status(500).json({ error: "تعذر تحميل القسم — " + V7_HINT });
  }
});

/** هل القسم ظاهر؟ — حارس السرية: الدرس المخفي قسمُه لا يُفتح برابط مباشر
 *  ولو كان الطالب عضواً فيه ولو كان الدرس نفسه ظاهراً. القسم المخفي = ميت
 *  تماماً عند كل طالب: لا قائمة ولا صفحة ولا رابط ولا إنجاز. */
async function sectionIsVisible(sectionId: string): Promise<boolean> {
  if (!sectionId) return false;
  try {
    const { data } = await supabaseQuery<any[]>(
      `foundation_sections?id=eq.${enc(sectionId)}&select=is_visible&limit=1`,
    );
    const row = data?.[0];
    return !!row && row.is_visible !== false;
  } catch {
    // عند الشك نمنع — الأستاذ يرى كل شيء على أي حال
    return false;
  }
}

/** درس واحد بمحتواه الكامل — محمي بنفس القاعدة */
router.get("/foundation/lessons/:id", requireAuth, async (req, res) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const lessonId = String(req.params.id);

    const { data: rows } = await supabaseQuery<any[]>(
      `foundation_lessons?id=eq.${enc(lessonId)}&is_visible=eq.true&limit=1`,
    );
    const lesson = rows?.[0];
    if (!lesson) {
      res.status(404).json({ error: "الدرس غير موجود." });
      return;
    }
    if (auth.role !== "admin") {
      if (!(await hasAccess(lesson.section_id, auth.userId))) {
        res.status(404).json({ error: "هذا الدرس غير متاح لحسابك." });
        return;
      }
      if (!(await sectionIsVisible(lesson.section_id))) {
        res.status(404).json({ error: "هذا الدرس غير متاح لحسابك." });
        return;
      }
    }

    const { data: progress } = await supabaseQuery<any[]>(
      `foundation_progress?user_id=eq.${enc(auth.userId)}&lesson_id=eq.${enc(lessonId)}&select=id&limit=1`,
    );
    res.json(lessonToJson(lesson, { full: true, done: (progress || []).length > 0 }));
  } catch (err: any) {
    logger.error({ err }, "GET /foundation/lessons/:id failed");
    res.status(500).json({ error: "تعذر تحميل الدرس — " + V7_HINT });
  }
});

/** تسجيل إنجاز الدرس — يُنشئ السجل إن لم يوجد */
router.post("/foundation/lessons/:id/complete", requireAuth, async (req, res) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const lessonId = String(req.params.id);
    const { data: rows } = await supabaseQuery<any[]>(`foundation_lessons?id=eq.${enc(lessonId)}&select=id,section_id&limit=1`);
    const lesson = rows?.[0];
    if (!lesson) {
      res.status(404).json({ error: "الدرس غير موجود." });
      return;
    }
    if (auth.role !== "admin") {
      if (!(await hasAccess(lesson.section_id, auth.userId))) {
        res.status(404).json({ error: "هذا الدرس غير متاح لحسابك." });
        return;
      }
      if (!(await sectionIsVisible(lesson.section_id))) {
        res.status(404).json({ error: "هذا الدرس غير متاح لحسابك." });
        return;
      }
    }

    const { data: existing } = await supabaseQuery<any[]>(
      `foundation_progress?user_id=eq.${enc(auth.userId)}&lesson_id=eq.${enc(lessonId)}&select=id&limit=1`,
    );
    if (existing?.length) {
      res.json({ success: true, alreadyDone: true });
      return;
    }
    const { error } = await supabaseQuery("foundation_progress", {
      method: "POST",
      body: [{ user_id: auth.userId, lesson_id: lessonId }],
    });
    if (error) throw new Error(String(error));
    res.json({ success: true });
  } catch (err: any) {
    logger.error({ err }, "POST foundation complete failed");
    res.status(500).json({ error: "تعذر حفظ الإنجاز" });
  }
});

/** فتح الدرس في تبويب جديد — يعيد رابطاً موقّعاً يُتحقق منه في <1ث */
router.get("/foundation/lessons/:id/open", requireAuth, async (req, res) => {
  try {
    const auth = (req as AuthedRequest).auth!;
    const { data: rows } = await supabaseQuery<any[]>(`foundation_lessons?id=eq.${enc(req.params.id)}&select=id,section_id&limit=1`);
    const lesson = rows?.[0];
    if (!lesson) {
      res.status(404).json({ error: "الدرس غير موجود." });
      return;
    }
    if (auth.role !== "admin") {
      if (!(await hasAccess(lesson.section_id, auth.userId))) {
        res.status(404).json({ error: "هذا الدرس غير متاح لحسابك." });
        return;
      }
      if (!(await sectionIsVisible(lesson.section_id))) {
        res.status(404).json({ error: "هذا الدرس غير متاح لحسابك." });
        return;
      }
    }
    res.json({ success: true, lessonId: lesson.id });
  } catch (err: any) {
    logger.error({ err }, "GET foundation open failed");
    res.status(500).json({ error: "تعذر فتح الدرس" });
  }
});

// ============================================================================
// واجهة الأستاذ
// ============================================================================

/** كل الأقسام + إحصاءاتها (أعضاء/دروس) — لقائمة لوحة التحكم */
router.get("/teacher/foundation/sections", requireAdmin, async (_req, res) => {
  try {
    const { data: sections, error } = await supabaseQuery<any[]>(
      "foundation_sections?order=sort_order.asc&limit=200",
    );
    if (error) throw new Error(String(error));
    const ids = (sections || []).map((s: any) => s.id);
    if (!ids.length) {
      res.json([]);
      return;
    }

    const [{ data: members }, { data: lessons }] = await Promise.all([
      supabaseQuery<any[]>(`foundation_members?section_id=in.(${ids.map(enc).join(",")})&select=section_id&limit=5000`),
      supabaseQuery<any[]>(`foundation_lessons?section_id=in.(${ids.map(enc).join(",")})&select=id,section_id&limit=5000`),
    ]);

    const memberCount: Record<string, number> = {};
    for (const m of members || []) memberCount[m.section_id] = (memberCount[m.section_id] || 0) + 1;
    const lessonCount: Record<string, number> = {};
    for (const l of lessons || []) lessonCount[l.section_id] = (lessonCount[l.section_id] || 0) + 1;

    res.json(
      (sections || []).map((s: any) => ({
        ...sectionToJson(s),
        memberCount: memberCount[s.id] || 0,
        lessonsCount: lessonCount[s.id] || 0,
      })),
    );
  } catch (err: any) {
    logger.error({ err }, "GET teacher foundation sections failed");
    res.status(500).json({ error: "تعذر تحميل أقسام التأسيس — " + V7_HINT });
  }
});

/**
 * الـ STREAM للأستاذ — كل الأقسام وكل الدروس دفعة واحدة وبالترتيب،
 * ليعرضها في قائمة واحدة متصلة بدل التنقّل بين الأقسام.
 */
router.get("/teacher/foundation/stream", requireAdmin, async (_req, res) => {
  try {
    const unitsReady = await hasUnitsTable();
    const [{ data: sections, error }, { data: lessons }, { data: members }, { data: units }] = await Promise.all([
      supabaseQuery<any[]>("foundation_sections?order=sort_order.asc&limit=200"),
      supabaseQuery<any[]>("foundation_lessons?order=position.asc&limit=2000"),
      supabaseQuery<any[]>("foundation_members?select=section_id&limit=5000"),
      unitsReady
        ? supabaseQuery<any[]>("foundation_units?order=sort_order.asc&limit=500")
        : Promise.resolve({ data: null, error: null, count: null }),
    ]);
    if (error) throw new Error(String(error));

    const memberCount: Record<string, number> = {};
    for (const m of members || []) memberCount[m.section_id] = (memberCount[m.section_id] || 0) + 1;

    res.json(buildSectionTree(sections || [], lessons || [], new Set(), {
      units: units || null,
      memberCount,
    }));
  } catch (err: any) {
    logger.error({ err }, "GET teacher foundation stream failed");
    res.status(500).json({ error: "تعذر تحميل محتوى التأسيس — " + V7_HINT });
  }
});

router.post("/teacher/foundation/sections", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    if (!String(b.title || "").trim()) {
      res.status(400).json({ error: "عنوان القسم مطلوب" });
      return;
    }
    const { data: existing } = await supabaseQuery<any[]>("foundation_sections?select=sort_order&limit=1");
    const nextOrder = (existing || []).reduce((max: number, s: any) => Math.max(max, s.sort_order ?? 0), 0) + 1;

    const { data, error } = await supabaseQuery<any[]>("foundation_sections", {
      method: "POST",
      // بدون هذا-headيرجع PostgREST 201 بجسم فارغ، فلا نعرف id للقسم الجديد
      // ولا يستطيع الأستاذ إضافة دروس داخله مباشرة.
      headers: { Prefer: "return=representation" },
      body: [
        {
          title: String(b.title).slice(0, 200),
          subtitle: String(b.subtitle || "").slice(0, 200),
          description: String(b.description || "").slice(0, 2000),
          cover_url: String(b.coverUrl || ""),
          color: String(b.color || "#17413f"),
          icon: String(b.icon || "sparkles"),
          sort_order: Number(b.sortOrder) || nextOrder,
          is_locked: !!b.isLocked,
          // القاعدة الذهبية: القسم الجديد سرّي — مخفي عن الكل حتى يفتحه
          // الأستاذ صراحة. لا يُرى في أي مسار طالب قبل ذلك، ولو كانوا أعضاء.
          is_visible: b.isVisible === true,
          is_published: b.isPublished !== false,
        },
      ],
    });
    if (error) throw new Error(String(error));
    const created = (data || [])[0];
    if (!created?.id) throw new Error("لم يُرجع الخادم معرّف القسم — تحقّق من صلاحيات الجدول foundation_sections");
    res.json({ success: true, section: sectionToJson(created), message: "تم إنشاء فاصل التأسيس!" });
  } catch (err: any) {
    logger.error({ err }, "POST teacher foundation section failed");
    res.status(500).json({ error: "تعذر إنشاء القسم — " + V7_HINT });
  }
});

router.patch("/teacher/foundation/sections/:id", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const full: Record<string, any> = { updated_at: new Date().toISOString() };
    if (b.title !== undefined) full.title = String(b.title).slice(0, 200);
    if (b.subtitle !== undefined) full.subtitle = String(b.subtitle || "").slice(0, 200);
    if (b.description !== undefined) full.description = String(b.description || "").slice(0, 2000);
    if (b.coverUrl !== undefined) full.cover_url = String(b.coverUrl || "");
    if (b.color !== undefined) full.color = String(b.color || "#17413f");
    if (b.icon !== undefined) full.icon = String(b.icon || "sparkles");
    if (b.sortOrder !== undefined) full.sort_order = Number(b.sortOrder) || 1;
    if (b.isLocked !== undefined) full.is_locked = !!b.isLocked;
    if (b.isVisible !== undefined) full.is_visible = b.isVisible !== false;
    if (b.isPublished !== undefined) full.is_published = b.isPublished !== false;

    const { error } = await supabaseQuery(`foundation_sections?id=eq.${enc(req.params.id)}`, {
      method: "PATCH",
      body: full,
    });
    if (error) throw new Error(String(error));
    invalidateFoundationAccess(String(req.params.id));
    res.json({ success: true, message: "تم حفظ القسم!" });
  } catch (err: any) {
    logger.error({ err }, "PATCH teacher foundation section failed");
    res.status(500).json({ error: "تعذر حفظ القسم — " + V7_HINT });
  }
});

router.delete("/teacher/foundation/sections/:id", requireAdmin, async (req, res) => {
  try {
    const { error } = await supabaseQuery(`foundation_sections?id=eq.${enc(req.params.id)}`, {
      method: "DELETE",
    });
    if (error) throw new Error(String(error));
    invalidateFoundationAccess(String(req.params.id));
    res.json({ success: true, message: "تم حذف القسم وكل دروسه." });
  } catch (err: any) {
    logger.error({ err }, "DELETE teacher foundation section failed");
    res.status(500).json({ error: "تعذر حذف القسم — " + V7_HINT });
  }
});

/** تبديل موضع قسمين متتاليين — السهمان في لوحة الأستاذ */
router.post("/teacher/foundation/sections/reorder", requireAdmin, async (req, res) => {
  try {
    const id = String(req.body?.id || "");
    const dir = req.body?.dir === "up" ? -1 : 1;
    if (!id) {
      res.status(400).json({ error: "القسم مطلوب" });
      return;
    }
    const { data: rows } = await supabaseQuery<any[]>("foundation_sections?select=id,sort_order&order=sort_order.asc&limit=200");
    const list = rows || [];
    const index = list.findIndex((s: any) => s.id === id);
    const target = index + dir;
    if (index < 0 || target < 0 || target >= list.length) {
      res.json({ success: true, swapped: false });
      return;
    }
    const a = list[index];
    const b = list[target];
    const pa = a.sort_order ?? index + 1;
    const pb = b.sort_order ?? target + 1;
    const nextA = pa === pb ? target + 1 : pa;
    const nextB = pa === pb ? index + 1 : pb;
    await Promise.all([
      supabaseQuery(`foundation_sections?id=eq.${enc(a.id)}`, { method: "PATCH", body: { sort_order: nextB, updated_at: new Date().toISOString() } }),
      supabaseQuery(`foundation_sections?id=eq.${enc(b.id)}`, { method: "PATCH", body: { sort_order: nextA, updated_at: new Date().toISOString() } }),
    ]);
    res.json({ success: true, swapped: true });
  } catch (err: any) {
    logger.error({ err }, "POST foundation section reorder failed");
    res.status(500).json({ error: "تعذر إعادة ترتيب الأقسام — " + V7_HINT });
  }
});

// ── الأقسام الفرعية ─────────────────────────────────────────────────────────

router.get("/teacher/foundation/sections/:id/units", requireAdmin, async (req, res) => {
  try {
    if (!(await hasUnitsTable())) {
      res.json([]);
      return;
    }
    const { data, error } = await supabaseQuery<any[]>(
      `foundation_units?section_id=eq.${enc(req.params.id)}&order=sort_order.asc&limit=300`,
    );
    if (error) throw new Error(String(error));
    const ids = (data || []).map((u: any) => u.id);
    const { data: lessons } = ids.length
      ? await supabaseQuery<any[]>(
          `foundation_lessons?section_id=eq.${enc(req.params.id)}&select=id,unit_id&limit=500`,
        )
      : { data: [] as any[] };
    const counts: Record<string, number> = {};
    for (const l of lessons || []) {
      const key = l.unit_id || "__first__";
      counts[key] = (counts[key] || 0) + 1;
    }
    res.json(
      (data || []).map((u: any) => ({ ...unitToJson(u), lessonsCount: counts[u.id] || 0 })),
    );
  } catch (err: any) {
    logger.error({ err }, "GET teacher foundation units failed");
    res.status(500).json({ error: "تعذر تحميل الأقسام الفرعية — " + V10_HINT });
  }
});

router.post("/teacher/foundation/units", requireAdmin, async (req, res) => {
  try {
    if (!(await hasUnitsTable())) {
      res.status(503).json({ error: "الأقسام الفرعية غير مفعّلة — " + V10_HINT });
      return;
    }
    const b = req.body || {};
    const sectionId = String(b.sectionId || b.section_id || "");
    const title = String(b.title || "").trim();
    if (!sectionId) {
      res.status(400).json({ error: "القسم مطلوب" });
      return;
    }
    if (!title) {
      res.status(400).json({ error: "عنوان القسم الفرعي مطلوب" });
      return;
    }
    const { data: existing } = await supabaseQuery<any[]>(
      `foundation_units?section_id=eq.${enc(sectionId)}&select=sort_order&limit=300`,
    );
    const nextOrder = (existing || []).reduce((max: number, u: any) => Math.max(max, u.sort_order ?? 0), 0) + 1;

    const { data, error } = await supabaseQuery<any[]>("foundation_units", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: [
        {
          section_id: sectionId,
          title: title.slice(0, 200),
          description: String(b.description || "").slice(0, 2000),
          cover_url: String(b.coverUrl || ""),
          color: String(b.color || ""),
          icon: String(b.icon || "book-open"),
          sort_order: Number(b.sortOrder) || nextOrder,
          is_locked: !!b.isLocked,
          is_visible: b.isVisible !== false,
        },
      ],
    });
    if (error) throw new Error(String(error));
    const created = (data || [])[0];
    if (!created?.id) throw new Error("لم يُرجع الخادم معرّف القسم الفرعي");
    res.json({ success: true, unit: unitToJson(created), message: "تم إنشاء القسم الفرعي!" });
  } catch (err: any) {
    logger.error({ err }, "POST foundation unit failed");
    res.status(500).json({ error: "تعذر إنشاء القسم الفرعي — " + V10_HINT });
  }
});

router.patch("/teacher/foundation/units/:id", requireAdmin, async (req, res) => {
  try {
    if (!(await hasUnitsTable())) {
      res.status(503).json({ error: "الأقسام الفرعية غير مفعّلة — " + V10_HINT });
      return;
    }
    const b = req.body || {};
    const full: Record<string, any> = { updated_at: new Date().toISOString() };
    if (b.title !== undefined) full.title = String(b.title).slice(0, 200);
    if (b.description !== undefined) full.description = String(b.description || "").slice(0, 2000);
    if (b.coverUrl !== undefined) full.cover_url = String(b.coverUrl || "");
    if (b.color !== undefined) full.color = String(b.color || "");
    if (b.icon !== undefined) full.icon = String(b.icon || "book-open");
    if (b.sortOrder !== undefined) full.sort_order = Number(b.sortOrder) || 1;
    if (b.isLocked !== undefined) full.is_locked = !!b.isLocked;
    if (b.isVisible !== undefined) full.is_visible = b.isVisible !== false;

    const { error } = await supabaseQuery(`foundation_units?id=eq.${enc(req.params.id)}`, {
      method: "PATCH",
      body: full,
    });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تم حفظ القسم الفرعي!" });
  } catch (err: any) {
    logger.error({ err }, "PATCH foundation unit failed");
    res.status(500).json({ error: "تعذر حفظ القسم الفرعي — " + V10_HINT });
  }
});

/** حذف قسم فرعي — دروسه تبقى موجودة ويظهرها القسم الفرعي الأول (SET NULL في القاعدة) */
router.delete("/teacher/foundation/units/:id", requireAdmin, async (req, res) => {
  try {
    if (!(await hasUnitsTable())) {
      res.status(503).json({ error: "الأقسام الفرعية غير مفعّلة — " + V10_HINT });
      return;
    }
    const { data: rows } = await supabaseQuery<any[]>(`foundation_units?id=eq.${enc(req.params.id)}&select=id&limit=1`);
    if (!rows?.[0]) {
      res.status(404).json({ error: "القسم الفرعي غير موجود" });
      return;
    }
    const { error } = await supabaseQuery(`foundation_units?id=eq.${enc(req.params.id)}`, {
      method: "DELETE",
    });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تم حذف القسم الفرعي — دروسه انتقلت إلى القسم الأول." });
  } catch (err: any) {
    logger.error({ err }, "DELETE foundation unit failed");
    res.status(500).json({ error: "تعذر حذف القسم الفرعي — " + V10_HINT });
  }
});

/** تبديل موضعين بين قسمين فرعيين داخل المستوى نفسه */
router.post("/teacher/foundation/units/reorder", requireAdmin, async (req, res) => {
  try {
    if (!(await hasUnitsTable())) {
      res.status(503).json({ error: "الأقسام الفرعية غير مفعّلة — " + V10_HINT });
      return;
    }
    const id = String(req.body?.id || "");
    const dir = req.body?.dir === "up" ? -1 : 1;
    if (!id) {
      res.status(400).json({ error: "القسم الفرعي مطلوب" });
      return;
    }
    const { data: rows } = await supabaseQuery<any[]>(`foundation_units?id=eq.${enc(id)}&select=id,section_id&limit=1`);
    const unit = rows?.[0];
    if (!unit) {
      res.status(404).json({ error: "القسم الفرعي غير موجود" });
      return;
    }
    const { data: siblings } = await supabaseQuery<any[]>(
      `foundation_units?section_id=eq.${enc(unit.section_id)}&order=sort_order.asc&limit=300`,
    );
    const list = siblings || [];
    const index = list.findIndex((u: any) => u.id === unit.id);
    const target = index + dir;
    if (index < 0 || target < 0 || target >= list.length) {
      res.json({ success: true, swapped: false });
      return;
    }
    const a = list[index];
    const b = list[target];
    const pa = a.sort_order ?? index + 1;
    const pb = b.sort_order ?? target + 1;
    const nextA = pa === pb ? target + 1 : pa;
    const nextB = pa === pb ? index + 1 : pb;
    await Promise.all([
      supabaseQuery(`foundation_units?id=eq.${enc(a.id)}`, { method: "PATCH", body: { sort_order: nextB, updated_at: new Date().toISOString() } }),
      supabaseQuery(`foundation_units?id=eq.${enc(b.id)}`, { method: "PATCH", body: { sort_order: nextA, updated_at: new Date().toISOString() } }),
    ]);
    res.json({ success: true, swapped: true });
  } catch (err: any) {
    logger.error({ err }, "POST foundation unit reorder failed");
    res.status(500).json({ error: "تعذر إعادة ترتيب الأقسام الفرعية — " + V10_HINT });
  }
});

// ── الأعضاء ─────────────────────────────────────────────────────────────────

/** كل الطلاب × كل المستويات في طلب واحد.
 *  لوحة الأستاذ تحتاج أن ترى مصفوفة (طالب × مستوى) كاملة، لا مستوىً واحداً في
 *  كل مرة — وإلا احتاجت خمسة عشر طلباً لتعديل عشرة طلاب. */
// حفظ/تحديث استمارة التحاق طالب مسجّل مسبقاً في مسار التأسيس
router.post("/foundation/intake", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const auth = req.auth;
    if (!auth) {
      res.status(401).json({ error: "يجب تسجيل الدخول أولاً" });
      return;
    }
    const intake = await saveFoundationIntake(auth.userId, req.body?.foundationIntake || req.body);
    if (!intake) {
      res.status(400).json({ error: "بيانات طلب التأسيس غير مكتملة" });
      return;
    }
    const schoolLoc = [intake.country, intake.city].filter(Boolean).join(" - ") || "مسار التأسيس";
    await supabaseQuery(`profiles?id=eq.${enc(auth.userId)}`, {
      method: "PATCH",
      body: {
        branch: "التأسيس",
        grade: "التأسيس",
        school: schoolLoc,
        status: intake.status === "approved" ? "نشط" : intake.status === "rejected" ? "مرفوض" : "قيد المراجعة",
        ...(intake.phone ? { phone: intake.phone } : {}),
        ...(intake.arabicSelfLevel ? { section: intake.arabicSelfLevel } : {}),
      },
    }).catch(() => {});
    if (intake.status === "approved") {
      await enrollUserInVisibleFoundation(auth.userId);
    }
    res.json({ ok: true, intake });
  } catch (err: any) {
    logger.error({ err }, "POST /foundation/intake failed");
    res.status(500).json({ error: "تعذر حفظ طلب التأسيس" });
  }
});

router.get("/teacher/foundation/members", requireAdmin, async (_req, res) => {
  try {
    const [{ data: sections }, { data: students }, { data: members }, { data: portalRows }] = await Promise.all([
      supabaseQuery<any[]>("foundation_sections?order=sort_order.asc&limit=200"),
      supabaseQuery<any[]>("profiles?role=eq.student&order=full_name.asc&limit=5000"),
      supabaseQuery<any[]>("foundation_members?select=section_id,user_id&limit=20000"),
      supabaseQuery<any[]>("student_portal_profiles?select=student_id,settings&limit=5000").catch(() => ({ data: [] })),
    ]);

    const byUser: Record<string, string[]> = {};
    for (const m of members || []) (byUser[m.user_id] ||= []).push(m.section_id);
    const intakeByUser: Record<string, any> = {};
    const portalSectionsByUser: Record<string, string[] | null> = {};
    for (const p of portalRows || []) {
      const fi = p?.settings?.foundationIntake;
      if (fi && p?.student_id) intakeByUser[p.student_id] = fi;
      if (p?.student_id && Array.isArray(p?.settings?.portalSections)) {
        portalSectionsByUser[p.student_id] = p.settings.portalSections;
      }
    }

    res.json({
      sections: (sections || []).map((s: any) => ({
        id: s.id,
        title: s.title || "قسم بلا اسم",
        subtitle: s.subtitle || "",
        color: s.color || "#17413f",
        icon: s.icon || "sparkles",
        sortOrder: s.sort_order ?? 1,
        isLocked: !!s.is_locked,
        isVisible: s.is_visible !== false,
      })),
      students: (students || []).map((s: any) => ({
        id: s.id,
        name: s.full_name || "بلا اسم",
        email: s.email || "",
        phone: s.phone || "",
        branch: s.branch || "",
        curriculum: String(s.branch || "").includes("تأسيس") || String(s.grade || "").trim() === "التأسيس"
          ? "التأسيس"
          : String(s.branch || "").includes("خليجي")
            ? "المنهج الخليجي"
            : "المنهج الفلسطيني",
        grade: s.grade || "",
        section: s.section || "",
        gender: s.gender || "",
        school: s.school || "",
        status: s.status || "",
        avatarUrl: s.avatar_url || "",
        sectionIds: byUser[s.id] || [],
        foundationIntake: intakeByUser[s.id] || null,
        portalSections: portalSectionsByUser[s.id] ?? null,
      })),
    });
  } catch (err: any) {
    logger.error({ err }, "GET foundation members matrix failed");
    res.status(500).json({ error: "تعذر تحميل الطلاب — " + V7_HINT });
  }
});

/** ضبط مستويات طالب واحد — يستبدل عضويته في كل المستويات دفعة واحدة */
router.put("/teacher/foundation/members", requireAdmin, async (req, res) => {
  try {
    const userId = String(req.body?.userId || "").trim();
    const raw = Array.isArray(req.body?.sectionIds) ? req.body.sectionIds : [];
    if (!userId) {
      res.status(400).json({ error: "الطالب مطلوب" });
      return;
    }
    const sectionIds = [...new Set(raw.map((x: any) => String(x || "")).filter(Boolean))].slice(0, 200);

    // 1) احذف ما لم يبقَ
    const { data: current } = await supabaseQuery<any[]>(
      `foundation_members?user_id=eq.${enc(userId)}&select=id,section_id&limit=500`,
    );
    const currentIds = new Set((current || []).map((m: any) => m.section_id));
    const toRemove = (current || []).filter((m: any) => !sectionIds.includes(m.section_id)).map((m: any) => m.id);
    const toAdd = sectionIds.filter((id) => !currentIds.has(id));

    if (toRemove.length) {
      const { error: delErr } = await supabaseQuery(
        `foundation_members?id=in.(${toRemove.map(enc).join(",")})`,
        { method: "DELETE" },
      );
      if (delErr) throw new Error(String(delErr));
    }
    if (toAdd.length) {
      const { error: addErr } = await supabaseQuery("foundation_members", {
        method: "POST",
        // بنسخة واحدة لكل مستوى: لا تكرار، وإلا رفض Postgres الدفعة كلها
        headers: { Prefer: "resolution=ignore-duplicates" },
        body: toAdd.map((section_id: string) => ({ section_id, user_id: userId })),
      });
      if (addErr) throw new Error(String(addErr));
    }

    invalidateFoundationAccess(null, userId);
    res.json({ success: true, userId, sectionIds });
  } catch (err: any) {
    logger.error({ err }, "PUT foundation member levels failed");
    res.status(500).json({ error: "تعذر حفظ مستويات الطالب — " + V7_HINT });
  }
});

/** قائمة الطلاب كاملة للاختيار بالاسم (مع حالة انتمائهم لهذا القسم) */
router.get("/teacher/foundation/sections/:id/members", requireAdmin, async (req, res) => {
  try {
    const sectionId = String(req.params.id);
    const [{ data: students }, { data: members }] = await Promise.all([
      supabaseQuery<any[]>("profiles?role=eq.student&order=full_name.asc&limit=2000"),
      supabaseQuery<any[]>(`foundation_members?section_id=eq.${enc(sectionId)}&select=user_id&limit=5000`),
    ]);
    const memberIds = new Set<string>((members || []).map((m: any) => m.user_id));
    res.json({
      sectionId,
      memberIds: [...memberIds],
      students: (students || []).map((s: any) => ({
        id: s.id,
        name: s.full_name || "بلا اسم",
        grade: s.grade || "",
        section: s.section || "",
        gender: s.gender || "",
        status: s.status || "",
        avatarUrl: s.avatar_url || "",
        isMember: memberIds.has(s.id),
      })),
    });
  } catch (err: any) {
    logger.error({ err }, "GET foundation members failed");
    res.status(500).json({ error: "تعذر تحميل الطلاب — " + V7_HINT });
  }
});

/** حفظ قائمة الأعضاء — يستبدل المجموعة كاملة (ما تختاره هو من يرى) */
router.put("/teacher/foundation/sections/:id/members", requireAdmin, async (req, res) => {
  try {
    const sectionId = String(req.params.id);
    const raw = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];
    const memberIds = [...new Set(raw.map((x: any) => String(x || "")).filter(Boolean))].slice(0, 2000);

    // 1) احذف من لم يبقَ
    const { data: current } = await supabaseQuery<any[]>(
      `foundation_members?section_id=eq.${enc(sectionId)}&select=id,user_id&limit=5000`,
    );
    const currentIds = new Set((current || []).map((m: any) => m.user_id));
    const toAdd = memberIds.filter((id) => !currentIds.has(id));
    const toRemove = (current || []).filter((m: any) => !memberIds.includes(m.user_id)).map((m: any) => m.id);

    if (toRemove.length) {
      const { error: delErr } = await supabaseQuery(
        `foundation_members?id=in.(${toRemove.map(enc).join(",")})`,
        { method: "DELETE" },
      );
      if (delErr) throw new Error(String(delErr));
    }
    if (toAdd.length) {
      const { error: addErr } = await supabaseQuery("foundation_members", {
        method: "POST",
        body: toAdd.map((user_id: string) => ({ section_id: sectionId, user_id })),
      });
      if (addErr) throw new Error(String(addErr));
    }

    invalidateFoundationAccess(sectionId);
    res.json({
      success: true,
      count: memberIds.length,
      message: `تم حفظ ${memberIds.length} طالب في القسم.`,
    });
  } catch (err: any) {
    logger.error({ err }, "PUT foundation members failed");
    res.status(500).json({ error: "تعذر حفظ الأعضاء — " + V7_HINT });
  }
});

// ── الدروس ──────────────────────────────────────────────────────────────────

router.get("/teacher/foundation/sections/:id/lessons", requireAdmin, async (req, res) => {
  try {
    const { data, error } = await supabaseQuery<any[]>(
      `foundation_lessons?section_id=eq.${enc(req.params.id)}&order=position.asc&limit=300`,
    );
    if (error) throw new Error(String(error));
    res.json((data || []).map((l: any) => lessonToJson(l)));
  } catch (err: any) {
    logger.error({ err }, "GET teacher foundation lessons failed");
    res.status(500).json({ error: "تعذر تحميل الدروس — " + V7_HINT });
  }
});

/** درس واحد كامل للمعلم — بلا فلتر رؤية (يحرر المخفي أيضاً) */
router.get("/teacher/foundation/lessons/:id", requireAdmin, async (req, res) => {
  try {
    const { data: rows } = await supabaseQuery<any[]>(
      `foundation_lessons?id=eq.${enc(req.params.id)}&limit=1`,
    );
    const lesson = rows?.[0];
    if (!lesson) {
      res.status(404).json({ error: "الدرس غير موجود." });
      return;
    }
    res.json(lessonToJson(lesson, { full: true }));
  } catch (err: any) {
    logger.error({ err }, "GET teacher foundation lesson failed");
    res.status(500).json({ error: "تعذر تحميل الدرس — " + V7_HINT });
  }
});

router.post("/teacher/foundation/lessons", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const sectionId = String(b.sectionId || b.section_id || "");
    const unitId = String(b.unitId || b.unit_id || "").trim();
    if (!sectionId) {
      res.status(400).json({ error: "القسم مطلوب" });
      return;
    }
    if (!String(b.title || "").trim()) {
      res.status(400).json({ error: "عنوان الدرس مطلوب" });
      return;
    }
    const unitsReady = await hasUnitsTable();
    // الموضع يُحسب داخل القسم الفرعي — فالترتيب يتبع التسلسل الذي يراه الطالب
    const { data: existing } = unitsReady && unitId
      ? await supabaseQuery<any[]>(
          `foundation_lessons?unit_id=eq.${enc(unitId)}&select=position&limit=500`,
        )
      : await supabaseQuery<any[]>(
          `foundation_lessons?section_id=eq.${enc(sectionId)}&select=position&limit=500`,
        );
    const nextPos = (existing || []).reduce((max: number, l: any) => Math.max(max, l.position ?? 0), 0) + 1;

    const row: Record<string, any> = {
      section_id: sectionId,
      title: String(b.title).slice(0, 200),
      description: String(b.description || "").slice(0, 1000),
      kind: kindOf(b.kind),
      body_text: String(b.bodyText ?? b.body_text ?? ""),
      cover_url: String(b.coverUrl || ""),
      images: Array.isArray(b.images) ? b.images.filter(Boolean).slice(0, 40) : [],
      video_url: cloudinaryDeliveryUrl(String(b.videoUrl || "")),
      video_caption: String(b.videoCaption || "").slice(0, 300),
      html_content: String(b.htmlContent || ""),
      html_file_url: String(b.htmlFileUrl || ""),
      position: Number(b.position) || nextPos,
      is_locked: !!b.isLocked,
      is_visible: b.isVisible !== false,
    };
    // العمود موجود فقط بعد ملف V10 — بلاه يفشل الإدراج كله
    if (unitsReady && unitId) row.unit_id = unitId;

    const { data, error } = await supabaseQuery<any[]>("foundation_lessons", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: [row],
    });
    if (error) throw new Error(String(error));
    const created = (data || [])[0];
    if (!created?.id) throw new Error("لم يُرجع الخادم معرّف الدرس — تحقّق من صلاحيات الجدول foundation_lessons");
    res.json({ success: true, lesson: lessonToJson(created), message: "تمت إضافة الدرس!" });
  } catch (err: any) {
    logger.error({ err }, "POST foundation lesson failed");
    res.status(500).json({ error: "تعذر إضافة الدرس — " + V7_HINT });
  }
});

router.patch("/teacher/foundation/lessons/:id", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const full: Record<string, any> = { updated_at: new Date().toISOString() };
    if (b.title !== undefined) full.title = String(b.title).slice(0, 200);
    if (b.description !== undefined) full.description = String(b.description || "").slice(0, 1000);
    if (b.kind !== undefined) full.kind = kindOf(b.kind);
    if (b.bodyText !== undefined || b.body_text !== undefined) full.body_text = String(b.bodyText ?? b.body_text ?? "");
    if (b.coverUrl !== undefined) full.cover_url = String(b.coverUrl || "");
    if (b.images !== undefined) full.images = Array.isArray(b.images) ? b.images.filter(Boolean).slice(0, 40) : [];
    if (b.videoUrl !== undefined) full.video_url = cloudinaryDeliveryUrl(String(b.videoUrl || ""));
    if (b.videoCaption !== undefined) full.video_caption = String(b.videoCaption || "").slice(0, 300);
    if (b.htmlContent !== undefined) full.html_content = String(b.htmlContent || "");
    if (b.htmlFileUrl !== undefined) full.html_file_url = String(b.htmlFileUrl || "");
    if (b.position !== undefined) full.position = Number(b.position) || 1;
    if (b.isLocked !== undefined) full.is_locked = !!b.isLocked;
    if (b.isVisible !== undefined) full.is_visible = b.isVisible !== false;
    // نقل الدرس إلى قسم فرعي آخر — والعمود يُكتب فقط بعد تنفيذ ملف V10
    if ((b.unitId !== undefined || b.unit_id !== undefined) && (await hasUnitsTable())) {
      full.unit_id = String(b.unitId ?? b.unit_id ?? "").trim() || null;
    }

    const { error } = await supabaseQuery(`foundation_lessons?id=eq.${enc(req.params.id)}`, {
      method: "PATCH",
      body: full,
    });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تم حفظ الدرس!" });
  } catch (err: any) {
    logger.error({ err }, "PATCH foundation lesson failed");
    res.status(500).json({ error: "تعذر حفظ الدرس — " + V7_HINT });
  }
});

router.delete("/teacher/foundation/lessons/:id", requireAdmin, async (req, res) => {
  try {
    const { error } = await supabaseQuery(`foundation_lessons?id=eq.${enc(req.params.id)}`, {
      method: "DELETE",
    });
    if (error) throw new Error(String(error));
    res.json({ success: true, message: "تم حذف الدرس." });
  } catch (err: any) {
    logger.error({ err }, "DELETE foundation lesson failed");
    res.status(500).json({ error: "تعذر حذف الدرس — " + V7_HINT });
  }
});

/** إعادة ترتيب الدروس — تبدّل موضعين داخل نفس القسم الفرعي (أو داخل القسم كلّه) */
router.post("/teacher/foundation/lessons/reorder", requireAdmin, async (req, res) => {
  try {
    const id = String(req.body?.id || "");
    const dir = req.body?.dir === "up" ? -1 : 1;
    if (!id) {
      res.status(400).json({ error: "الدرس مطلوب" });
      return;
    }
    const { data: rows } = await supabaseQuery<any[]>(`foundation_lessons?id=eq.${enc(id)}&select=id,section_id,unit_id,position&limit=1`);
    const lesson = rows?.[0];
    if (!lesson) {
      res.status(404).json({ error: "الدرس غير موجود" });
      return;
    }
    // نرتب داخل القسم الفرعي إن وُجد، وإلا نرتب على مستوى القسم كامل
    const scoped = (await hasUnitsTable()) && lesson.unit_id
      ? { key: "unit_id", value: lesson.unit_id }
      : { key: "section_id", value: lesson.section_id };
    const { data: siblings } = await supabaseQuery<any[]>(
      `foundation_lessons?${scoped.key}=eq.${enc(scoped.value)}&order=position.asc&limit=500`,
    );
    const list = siblings || [];
    const index = list.findIndex((l: any) => l.id === lesson.id);
    const target = index + dir;
    if (index < 0 || target < 0 || target >= list.length) {
      res.json({ success: true, swapped: false });
      return;
    }
    const a = list[index];
    const b = list[target];
    const pa = a.position ?? index + 1;
    const pb = b.position ?? target + 1;
    // لو كانا متساويين نستعمل الفهارس — يبقى الترتيب مستقراً بلا تشابه
    const nextA = pa === pb ? target + 1 : pa;
    const nextB = pa === pb ? index + 1 : pb;

    await Promise.all([
      supabaseQuery(`foundation_lessons?id=eq.${enc(a.id)}`, { method: "PATCH", body: { position: nextB, updated_at: new Date().toISOString() } }),
      supabaseQuery(`foundation_lessons?id=eq.${enc(b.id)}`, { method: "PATCH", body: { position: nextA, updated_at: new Date().toISOString() } }),
    ]);
    res.json({ success: true, swapped: true });
  } catch (err: any) {
    logger.error({ err }, "POST foundation reorder failed");
    res.status(500).json({ error: "تعذر إعادة الترتيب — " + V7_HINT });
  }
});

// ============================================================================
// قبول / رفض طلبات الالتحاق بالتأسيس + الخطط الشهرية وإعدادات الدعم الفني
// ============================================================================

const PLANS_STORE_ID = "__platform_plans_v1__";

export type MonthlyPlanItem = {
  id: string;
  name: string;
  badge: string;
  subtitle: string;
  priceMonthly: number;
  oldPriceMonthly?: number | null;
  currency: string;
  durationLabel: string;
  featured: boolean;
  isActive: boolean;
  features: string[];
  ctaLabel: string;
};

export type PlansAndSupportConfig = {
  directSubscriptionEnabled: boolean;
  unavailableNotice: string;
  supportTitle: string;
  supportIntro: string;
  supportWhatsapp: string;
  supportEmail: string;
  supportHours: string;
  supportButtonLabel: string;
  plans: MonthlyPlanItem[];
  updatedAt?: string;
};

export const DEFAULT_PLANS_CONFIG: PlansAndSupportConfig = {
  directSubscriptionEnabled: false,
  unavailableNotice:
    "الاشتراك الإلكتروني المباشر غير متاح حالياً؛ لتفعيل باقتك المناسبة أو الاستفسار عن المواعيد يرجى التحدّث مع الدعم الفني مباشرة.",
  supportTitle: "فريق الدعم الفني والاستشارات",
  supportIntro:
    "يسعدنا مساعدتك في اختيار الخطة الشهرية الأنسب لمستواك وتفعيل اشتراكك في برنامج التأسيس بأسرع وقت.",
  supportWhatsapp: "",
  supportEmail: "",
  supportHours: "يومياً من ٩:٠٠ صباحاً حتى ٩:٠٠ مساءً",
  supportButtonLabel: "تحدّث مع الدعم الفني",
  plans: [
    {
      id: "plan-starter",
      name: "خطة التأسيس الأساسية",
      badge: "بداية متينة",
      subtitle: "مناسبة للمبتدئين لبناء القراءة والكتابة والإملاء خطوة بخطوة",
      priceMonthly: 29,
      oldPriceMonthly: 39,
      currency: "دولار",
      durationLabel: "شهرياً",
      featured: false,
      isActive: true,
      features: [
        "فتح المستويات التأسيسية الأولى بالتدريج",
        "شروحات مبسّطة وأوراق عمل وتدريبات تفاعلية",
        "متابعة تقدّم الطالب وتقييم المستوى الأولي",
        "دعم فني وملاحظات أسبوعية من الفريق",
      ],
      ctaLabel: "اطلب تفعيل الباقة عبر الدعم",
    },
    {
      id: "plan-complete",
      name: "خطة التأسيس الشاملة",
      badge: "الأكثر طلباً",
      subtitle: "المسار الكامل في ١٠ مستويات من الصفر حتى الإتقان والبلاغة",
      priceMonthly: 49,
      oldPriceMonthly: 65,
      currency: "دولار",
      durationLabel: "شهرياً",
      featured: true,
      isActive: true,
      features: [
        "الوصول الكامل لجميع مستويات التأسيس الـ ١٠ (١٢٤ درساً)",
        "فيديوهات شرح + ملفات PDF + تدريبات تفاعلية غير محدودة",
        "اختبارات تقييم مستوى وشهادة إنجاز عند إنهاء المسار",
        "متابعة مباشرة مع المعلم وتعديل الخطة حسب التقدّم",
      ],
      ctaLabel: "تفعيل عبر الدعم الفني",
    },
    {
      id: "plan-vip",
      name: "خطة المتابعة الخاصة VIP",
      badge: "إشراف فردي",
      subtitle: "برنامج مكثّف بمتابعة فردية خاصة وجدول مرن مع المعلم",
      priceMonthly: 85,
      oldPriceMonthly: 110,
      currency: "دولار",
      durationLabel: "شهرياً",
      featured: false,
      isActive: true,
      features: [
        "جميع مزايا الخطة الشاملة بلا قيود",
        "خطة دراسة شخصية وفق عمر الطالب ومستواه",
        "تصحيح فردي وأولوية قصوى في الرد والاستشارات",
        "تقرير تقدّم دوري مفصّل للطالب وولي الأمر",
      ],
      ctaLabel: "تحدّث مع الدعم للباقة الخاصة",
    },
  ],
};

function sanitizePlansConfig(raw: any): PlansAndSupportConfig {
  if (!raw || typeof raw !== "object") return DEFAULT_PLANS_CONFIG;
  const s = (v: unknown, fb: string, max = 500) => {
    const t = String(v ?? "").trim();
    return t ? t.slice(0, max) : fb;
  };
  const rawPlans = Array.isArray(raw.plans) ? raw.plans : DEFAULT_PLANS_CONFIG.plans;
  const plans: MonthlyPlanItem[] = rawPlans.slice(0, 12).map((p: any, i: number) => ({
    id: String(p?.id || `plan-${i + 1}`).trim().slice(0, 50),
    name: s(p?.name, `خطة ${i + 1}`, 80),
    badge: String(p?.badge ?? "").trim().slice(0, 40),
    subtitle: String(p?.subtitle ?? "").trim().slice(0, 220),
    priceMonthly: Math.max(0, Number(p?.priceMonthly ?? 0) || 0),
    oldPriceMonthly: p?.oldPriceMonthly ? Math.max(0, Number(p.oldPriceMonthly) || 0) : null,
    currency: s(p?.currency, "دولار", 24),
    durationLabel: s(p?.durationLabel, "شهرياً", 30),
    featured: Boolean(p?.featured),
    isActive: p?.isActive !== false,
    features: Array.isArray(p?.features)
      ? p.features.map((f: any) => String(f ?? "").trim()).filter(Boolean).slice(0, 15)
      : [],
    ctaLabel: s(p?.ctaLabel, "التحدث مع الدعم للاشتراك", 60),
  }));
  return {
    directSubscriptionEnabled: Boolean(raw.directSubscriptionEnabled),
    unavailableNotice: s(raw.unavailableNotice, DEFAULT_PLANS_CONFIG.unavailableNotice, 400),
    supportTitle: s(raw.supportTitle, DEFAULT_PLANS_CONFIG.supportTitle, 100),
    supportIntro: s(raw.supportIntro, DEFAULT_PLANS_CONFIG.supportIntro, 400),
    supportWhatsapp: String(raw.supportWhatsapp ?? "").trim().slice(0, 40),
    supportEmail: String(raw.supportEmail ?? "").trim().slice(0, 100),
    supportHours: s(raw.supportHours, DEFAULT_PLANS_CONFIG.supportHours, 120),
    supportButtonLabel: s(raw.supportButtonLabel, DEFAULT_PLANS_CONFIG.supportButtonLabel, 60),
    plans: plans.length ? plans : DEFAULT_PLANS_CONFIG.plans,
    updatedAt: String(raw.updatedAt ?? ""),
  };
}

export async function getPlansAndSupportConfig(): Promise<PlansAndSupportConfig> {
  try {
    const { data } = await supabaseQuery<any[]>(
      `student_portal_profiles?student_id=eq.${enc(PLANS_STORE_ID)}&select=settings&limit=1`,
    );
    const saved = data?.[0]?.settings?.plansConfig;
    if (saved && typeof saved === "object") return sanitizePlansConfig(saved);
  } catch (err) {
    logger.warn({ err }, "getPlansAndSupportConfig fallback to default");
  }
  return DEFAULT_PLANS_CONFIG;
}

export async function savePlansAndSupportConfig(raw: any): Promise<PlansAndSupportConfig> {
  const clean = { ...sanitizePlansConfig(raw), updatedAt: new Date().toISOString() };
  const { data: existingRows } = await supabaseQuery<any[]>(
    `student_portal_profiles?student_id=eq.${enc(PLANS_STORE_ID)}&select=student_id,settings&limit=1`,
  );
  const existing = existingRows?.[0] || null;
  const prevSettings =
    existing?.settings && typeof existing.settings === "object" && !Array.isArray(existing.settings)
      ? existing.settings
      : {};
  const nextSettings = { ...prevSettings, plansConfig: clean };
  const nowIso = new Date().toISOString();
  if (existing) {
    await supabaseQuery(`student_portal_profiles?student_id=eq.${enc(PLANS_STORE_ID)}`, {
      method: "PATCH",
      body: { settings: nextSettings, updated_at: nowIso },
    });
  } else {
    await supabaseQuery("student_portal_profiles?on_conflict=student_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: [{ student_id: PLANS_STORE_ID, settings: nextSettings, bio: "إعدادات الخطط والدعم الفني", updated_at: nowIso }],
    });
  }
  return clean;
}

router.get("/plans", async (_req, res) => {
  const cfg = await getPlansAndSupportConfig();
  res.json({
    ...cfg,
    plans: cfg.plans.filter((p) => p.isActive),
  });
});

router.get("/teacher/plans", requireAdmin, async (_req, res) => {
  const cfg = await getPlansAndSupportConfig();
  res.json(cfg);
});

router.put("/teacher/plans", requireAdmin, async (req, res) => {
  try {
    const saved = await savePlansAndSupportConfig(req.body);
    res.json({ ok: true, config: saved });
  } catch (err: any) {
    logger.error({ err }, "PUT /teacher/plans failed");
    res.status(500).json({ error: "تعذر حفظ الخطط الشهرية وإعدادات الدعم" });
  }
});

/** إرسال تذكرة دعم فني — تعمل من شاشة ما بعد التسجيل أو من داخل حساب الطالب */
router.post("/support/ticket", async (req, res) => {
  try {
    const { resolveProfileFromSession } = await import("./platform");
    const sessionProfile = await resolveProfileFromSession(req.cookies?.supabase_access_token);
    const bodyObj = (req.body || {}) as Record<string, any>;
    const subject = String(bodyObj.subject || "استفسار الدعم الفني").trim().slice(0, 80);
    const body = String(bodyObj.body || "").trim().slice(0, 1200);
    if (!body) {
      res.status(400).json({ error: "اكتب رسالتك أو استفسارك أولاً." });
      return;
    }
    const senderName = String(sessionProfile?.full_name || bodyObj.name || "طالب جديد").trim().slice(0, 80);
    const senderEmail = String(sessionProfile?.email || bodyObj.email || "").trim().slice(0, 100);
    const senderPhone = String(sessionProfile?.phone || bodyObj.phone || "").trim().slice(0, 40);
    const planName = String(bodyObj.planName || "").trim().slice(0, 80);
    const extraPrefix = [
      planName ? `[الخطة: ${planName}]` : "",
      senderEmail ? `[البريد: ${senderEmail}]` : "",
      senderPhone ? `[الهاتف: ${senderPhone}]` : "",
    ].filter(Boolean).join(" ");
    const fullBody = extraPrefix ? `${extraPrefix}\n${body}` : body;
    const studentId = String(sessionProfile?.id || senderEmail || `guest-${Date.now()}`);

    const { data, error } = await supabaseQuery<any[]>("student_messages", {
      method: "POST",
      body: {
        student_id: studentId,
        student_name: senderName,
        student_grade: sessionProfile?.grade || "التأسيس",
        subject,
        body: fullBody,
        status: "open",
      },
    });
    if (error) {
      res.status(500).json({ error: "تعذر إرسال التذكرة الآن. حاول مرة أخرى." });
      return;
    }
    res.json({ ok: true, ticket: data?.[0] || null, message: "تم إرسال رسالتك إلى فريق الدعم الفني والأستاذ بنجاح." });
  } catch (err: any) {
    logger.error({ err }, "POST /support/ticket failed");
    res.status(500).json({ error: "تعذر إرسال طلب الدعم الفني" });
  }
});

/** قرار الأستاذ بخصوص طلب التأسيس: قبول (يفتح التأسيس) أو رفض أو إعادة للمراجعة */
router.post("/teacher/foundation/applications/:userId/decision", requireAdmin, async (req, res) => {
  try {
    const userId = String(req.params.userId || "").trim();
    const rawDecision = String(req.body?.decision || "").trim();
    const reason = String(req.body?.reason || "").trim().slice(0, 400);
    if (!userId || !["approved", "rejected", "pending"].includes(rawDecision)) {
      res.status(400).json({ error: "معرّف الطالب أو القرار غير صحيح" });
      return;
    }
    const decision = rawDecision as "approved" | "rejected" | "pending";
    const { data: portalRows } = await supabaseQuery<any[]>(
      `student_portal_profiles?student_id=eq.${enc(userId)}&select=settings&limit=1`,
    );
    const prevSettings = portalRows?.[0]?.settings && typeof portalRows[0].settings === "object" ? portalRows[0].settings : {};
    const existingIntake = prevSettings.foundationIntake || {};
    const updatedIntake = await saveFoundationIntake(userId, {
      ...existingIntake,
      status: decision,
      reviewedAt: new Date().toISOString(),
      rejectionReason: decision === "rejected" ? (reason || "لم يتم قبول الطلب حالياً، تواصل مع الدعم الفني لمزيد من التفاصيل.") : "",
    });

    const curSections: string[] = Array.isArray(prevSettings.portalSections)
      ? prevSettings.portalSections
      : ["home", "foundation", "profile", "plans", "support"];
    const nextSections = decision === "approved"
      ? Array.from(new Set([...curSections, "home", "foundation", "profile"]))
      : curSections.filter((x) => x !== "foundation");
    await supabaseQuery(`student_portal_profiles?student_id=eq.${enc(userId)}`, {
      method: "PATCH",
      body: {
        settings: { ...prevSettings, foundationIntake: updatedIntake, portalSections: nextSections },
        updated_at: new Date().toISOString(),
      },
    }).catch(() => {});

    await supabaseQuery(`profiles?id=eq.${enc(userId)}`, {
      method: "PATCH",
      body: {
        status: decision === "approved" ? "نشط" : decision === "rejected" ? "مرفوض" : "قيد المراجعة",
      },
    }).catch(() => {});

    if (decision === "approved") {
      await enrollUserInVisibleFoundation(userId);
    } else {
      await supabaseQuery(`foundation_members?user_id=eq.${enc(userId)}`, {
        method: "DELETE",
      }).catch(() => {});
      invalidateFoundationAccess(null, userId);
    }

    res.json({
      ok: true,
      decision,
      intake: updatedIntake,
      message:
        decision === "approved"
          ? "تم قبول الطلب وتفعيل التأسيس للطالب بنجاح"
          : decision === "rejected"
            ? "تم رفض الطلب وإبقاء المحتوى مغلقاً"
            : "تمت إعادة الطلب للمراجعة",
    });
  } catch (err: any) {
    logger.error({ err }, "POST foundation application decision failed");
    res.status(500).json({ error: "تعذر تنفيذ قرار الطلب" });
  }
});

/** تحديث صلاحيات ظهور الأقسام لطالب التأسيس (هل يظهر له التأسيس + أي أقسام أخرى تظهر في بوابته) */
router.put("/teacher/foundation/student-visibility", requireAdmin, async (req, res) => {
  try {
    const userId = String(req.body?.userId || "").trim();
    if (!userId) {
      res.status(400).json({ error: "معرّف الطالب مطلوب" });
      return;
    }
    const { data: rows } = await supabaseQuery<any[]>(
      `student_portal_profiles?student_id=eq.${enc(userId)}&select=student_id,settings&limit=1`,
    );
    const prevSettings = rows?.[0]?.settings && typeof rows[0].settings === "object" ? rows[0].settings : {};
    const allowedKeys = new Set([
      "home",
      "foundation",
      "profile",
      "plans",
      "support",
      "courses",
      "summaries",
      "notebook",
      "assessments",
      "assignments",
      "announcements",
    ]);

    let nextSections: string[] = Array.isArray(req.body?.portalSections)
      ? Array.from(new Set(req.body.portalSections.map((x: any) => String(x)).filter((k: string) => allowedKeys.has(k))))
      : Array.isArray(prevSettings.portalSections)
        ? prevSettings.portalSections
        : ["home", "foundation", "profile", "plans", "support"];

    if (!nextSections.includes("home")) nextSections.unshift("home");

    const nextSettings: Record<string, any> = {
      ...prevSettings,
      portalSections: nextSections,
    };

    if (typeof req.body?.showFoundation === "boolean") {
      if (req.body.showFoundation) {
        if (!nextSections.includes("foundation")) nextSections.push("foundation");
        if (prevSettings.foundationIntake) {
          nextSettings.foundationIntake = {
            ...prevSettings.foundationIntake,
            status: "approved",
            reviewedAt: new Date().toISOString(),
            rejectionReason: "",
          };
        }
        await enrollUserInVisibleFoundation(userId);
      } else {
        nextSections = nextSections.filter((k) => k !== "foundation");
        nextSettings.portalSections = nextSections;
      }
    }

    if (rows && rows.length > 0) {
      await supabaseQuery(`student_portal_profiles?student_id=eq.${enc(userId)}`, {
        method: "PATCH",
        body: { settings: nextSettings, updated_at: new Date().toISOString() },
      });
    } else {
      await supabaseQuery("student_portal_profiles", {
        method: "POST",
        body: [{ student_id: userId, settings: nextSettings, updated_at: new Date().toISOString() }],
      });
    }

    res.json({
      ok: true,
      userId,
      portalSections: nextSections,
      foundationIntake: nextSettings.foundationIntake || null,
    });
  } catch (err: any) {
    logger.error({ err }, "PUT foundation student visibility failed");
    res.status(500).json({ error: "تعذر حفظ صلاحيات الظهور للطالب" });
  }
});

// ============================================================================
// نظام التخزين السحابي الموزع للتأسيس (5 وحدات Supabase × 1 جيجابايت)
// ============================================================================

router.get("/teacher/foundation/storage/status", requireAdmin, async (req, res) => {
  try {
    const live = String(req.query.live || "") === "1";
    const [shards, files] = await Promise.all([
      getFoundationShardsStatus(live),
      getRecentFoundationFiles(60),
    ]);
    const totalQuotaBytes = shards.reduce((s, x) => s + x.quotaBytes, 0);
    const totalUsedBytes = shards.reduce((s, x) => s + x.usedBytes, 0);
    const totalRemainingBytes = Math.max(0, totalQuotaBytes - totalUsedBytes);
    const totalSavedBytes = files.reduce((s, x) => s + (x.savedBytes || 0), 0);
    res.json({
      ok: true,
      quotaPerShardBytes: SHARD_QUOTA_BYTES,
      totalQuotaBytes,
      totalUsedBytes,
      totalRemainingBytes,
      totalSavedBytes,
      totalFiles: shards.reduce((s, x) => s + x.filesCount, 0),
      shards,
      files,
    });
  } catch (err: any) {
    logger.error({ err }, "GET foundation storage status failed");
    res.status(500).json({ error: "تعذر جلب حالة وحدات التخزين" });
  }
});

router.post("/teacher/foundation/storage/sign", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const fileName = String(b.fileName || "file");
    const mediaType = (b.mediaType || "document") as FoundationMediaType;
    const storedBytes = Math.max(1, Number(b.storedBytes || 1024));
    const preferredShardId = b.preferredShardId ? Number(b.preferredShardId) : undefined;
    const signed = await createFoundationSignedUpload({
      fileName,
      mediaType,
      storedBytes,
      preferredShardId,
    });
    res.json({ ok: true, ...signed });
  } catch (err: any) {
    logger.error({ err }, "POST foundation storage sign failed");
    res.status(500).json({ error: err?.message || "تعذر تجهيز رابط الرفع" });
  }
});

router.post("/teacher/foundation/storage/confirm", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const shardId = Number(b.shardId);
    const objectPath = String(b.objectPath || "");
    const publicUrl = String(b.publicUrl || "");
    if (!shardId || !objectPath || !publicUrl) {
      res.status(400).json({ error: "بيانات تأكيد التخزين ناقصة" });
      return;
    }
    const result = await recordFoundationFileUpload({
      shardId,
      objectPath,
      publicUrl,
      fileName: String(b.fileName || "file"),
      mediaType: (b.mediaType || "document") as FoundationMediaType,
      mimeType: String(b.mimeType || "application/octet-stream"),
      originalBytes: Math.max(0, Number(b.originalBytes || 0)),
      storedBytes: Math.max(0, Number(b.storedBytes || 0)),
      compressionNote: String(b.compressionNote || ""),
    });
    res.json({ ok: true, ...result });
  } catch (err: any) {
    logger.error({ err }, "POST foundation storage confirm failed");
    res.status(500).json({ error: "تعذر تسجيل الملف في سجل التخزين" });
  }
});

router.post("/teacher/foundation/storage/upload", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const rawFile = String(b.file || "");
    if (!rawFile) {
      res.status(400).json({ error: "ملف غير صالح للرفع" });
      return;
    }
    const comma = rawFile.indexOf(",");
    const base64 = comma >= 0 ? rawFile.slice(comma + 1) : rawFile;
    const buffer = Buffer.from(base64, "base64");
    if (!buffer.length) {
      res.status(400).json({ error: "محتوى الملف فارغ" });
      return;
    }
    const result = await uploadFoundationBufferToShard({
      buffer,
      fileName: String(b.fileName || `file-${Date.now()}`),
      mediaType: (b.mediaType || "document") as FoundationMediaType,
      mimeType: String(b.mimeType || "application/octet-stream"),
      originalBytes: Math.max(buffer.length, Number(b.originalBytes || buffer.length)),
      compressionNote: String(b.compressionNote || ""),
      preferredShardId: b.preferredShardId ? Number(b.preferredShardId) : undefined,
    });
    res.json({ ok: true, ...result });
  } catch (err: any) {
    logger.error({ err }, "POST foundation storage upload failed");
    res.status(500).json({ error: err?.message || "تعذر رفع الملف إلى تخزين التأسيس" });
  }
});

router.delete("/teacher/foundation/storage/file", requireAdmin, async (req, res) => {
  try {
    const id = req.query.id || req.body?.id;
    const publicUrl = req.query.url || req.body?.url || req.body?.publicUrl;
    if (!id && !publicUrl) {
      res.status(400).json({ error: "حدد معرف الملف أو رابطه" });
      return;
    }
    await deleteFoundationStoredFile({
      id: id ? String(id) : undefined,
      publicUrl: publicUrl ? String(publicUrl) : undefined,
    });
    res.json({ ok: true, message: "تم حذف الملف وتحرير مساحته بنجاح" });
  } catch (err: any) {
    logger.error({ err }, "DELETE foundation storage file failed");
    res.status(500).json({ error: "تعذر حذف الملف" });
  }
});

export default router;