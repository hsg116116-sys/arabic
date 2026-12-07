import { logger } from "./logger";
import { loadLocalEnvOnce } from "./imagekit";

loadLocalEnvOnce();

// ============================================================================
// توليد أسئلة الاختبارات بالذكاء الاصطناعي — سلسلة مزودين بالترتيب:
// 1) مفاتيح GROQ (حتى 5: GROQ_API_KEY_1..5) — الأول ثم التالي عند الفشل
// 2) مزود OpenAI-compatible خاص (AI_API_KEY) إن وُجد
// 3) Pollinations المجاني (بدون مفاتيح) — يعمل فوراً
// الناتج دائماً: [{ question, options[4], correctAnswer, explanation }]
// ============================================================================

export type GeneratedQuestion = {
  question: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
};

function buildPrompt(opts: {
  prompt: string;
  count?: number;
  level: string;
  grade?: string;
  unitTitle?: string;
  lessonTitle?: string;
}): string {
  const ctx = [
    opts.grade ? `الصف: ${opts.grade}` : "",
    opts.unitTitle ? `الوحدة: ${opts.unitTitle}` : "",
    opts.lessonTitle ? `الدرس: ${opts.lessonTitle}` : "",
  ]
    .filter(Boolean)
    .join(" — ");
  const countLine = opts.count
    ? `عدد الأسئلة: ${opts.count}`
    : `عدد الأسئلة: اختر أنت العدد المناسب لتغطية الموضوع (بين 5 و 8 أسئلة)`;
  return `أنت خبير في المنهاج الفلسطيني للغة العربية. أنشئ اختبار اختيار من متعدد.
${ctx ? `السياق: ${ctx}.\n` : ""}موضوع الاختبار: ${opts.prompt}
${countLine} — المستوى: ${opts.level}.

شروط صارمة:
- كل سؤال له 4 خيارات بالضبط، خيار واحد صحيح فقط.
- correctAnswer هو رقم الخيار الصحيح (0-3).
- explanation شرح مختصر للإجابة الصحيحة.
- اللغة: عربية فصيحة سليمة، والشواهد من المنهاج الفلسطيني.
- أعد كائن JSON خام فقط (بدون markdown) بهذا الشكل بالضبط:
{"description":"سطر أو سطران يصفان الاختبار للطالب بأسلوب محفز","durationMinutes":20,"questions":[{"question":"...","options":["...","...","...","..."],"correctAnswer":0,"explanation":"..."}]}
- اختر durationMinutes من [10,15,20,30,45,60] بما يناسب عدد الأسئلة ومستواها (نحو دقيقتين للسؤال).`;
}

function tryParseQuestions(json: string): GeneratedQuestion[] | null {
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed) || !parsed.length) return null;
    const valid = parsed.filter(
      (q) =>
        q &&
        typeof q.question === "string" &&
        q.question.trim() &&
        Array.isArray(q.options) &&
        q.options.length >= 2,
    );
    if (!valid.length) return null;
    return valid.map((q) => ({
      question: String(q.question).slice(0, 500),
      options: q.options.slice(0, 4).map((o: any) => String(o).slice(0, 200)),
      correctAnswer: Math.min(Math.max(Number(q.correctAnswer) || 0, 0), 3),
      explanation: String(q.explanation || "").slice(0, 500),
    }));
  } catch {
    return null;
  }
}

export type AiExamPayload = {
  questions: GeneratedQuestion[];
  description: string;
  durationMinutes: number | null;
};

function tryPayload(s: string): AiExamPayload | null {
  try {
    const p = JSON.parse(s);
    if (Array.isArray(p)) {
      const questions = tryParseQuestions(JSON.stringify(p));
      return questions ? { questions, description: "", durationMinutes: null } : null;
    }
    if (p && Array.isArray(p.questions)) {
      const questions = tryParseQuestions(JSON.stringify(p.questions));
      if (!questions) return null;
      return {
        questions,
        description: String(p.description || "").slice(0, 300),
        durationMinutes: Number(p.durationMinutes) || null,
      };
    }
  } catch { /* التالي */ }
  return null;
}

/** يستخرج حمولة الاختبار من رد الموديل مهما خالطه شرح — يجرب كل المرشحات */
function extractQuestions(text: string): AiExamPayload {
  const candidates: string[] = [];
  for (const m of text.matchAll(/```(?:json)?\s*([\s\S]*?)\s*```/g)) {
    candidates.push(m[1]);
  }
  candidates.push(text);
  // أكبر مقاطع {...} و [...] (الحمولة الكاملة غالباً الأطول)
  const spans: string[] = [];
  for (const re of [/\{[\s\S]*\}/g, /\[[\s\S]*\]/g]) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) spans.push(m[0]);
  }
  spans.sort((a, b) => b.length - a.length);
  candidates.push(...spans.slice(0, 6));

  for (const c of candidates) {
    const t = c.trim();
    const direct = tryPayload(t);
    if (direct) return direct;
    const bs = t.indexOf("[");
    const be = t.lastIndexOf("]");
    if (bs >= 0 && be > bs) {
      const arr = tryPayload(t.slice(bs, be + 1));
      if (arr) return arr;
    }
    const os = t.indexOf("{");
    const oe = t.lastIndexOf("}");
    if (os >= 0 && oe > os) {
      const obj = tryPayload(t.slice(os, oe + 1));
      if (obj) return obj;
    }
  }
  throw new Error("bad shape");
}

/** كل مفاتيح GROQ المهيأة بالترتيب (1 ثم 2 ثم 3...) */
function groqKeys(): string[] {
  const list: string[] = [];
  const push = (k?: string) => {
    const t = (k || "").trim();
    if (t && !list.includes(t)) list.push(t);
  };
  push(process.env.GROQ_API_KEY);
  for (let i = 1; i <= 5; i++) push(process.env[`GROQ_API_KEY_${i}`]);
  const csv = process.env.GROQ_API_KEYS;
  if (csv) for (const k of csv.split(",")) push(k);
  return list;
}

async function chatComplete(
  url: string,
  key: string,
  model: string,
  prompt: string,
  timeoutMs = 50000,
): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "أنت مولّد اختبارات عربية. أعد JSON خام فقط." },
          { role: "user", content: prompt },
        ],
        temperature: 0.7,
      }),
      signal: ctrl.signal,
    });
    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new Error(data?.error?.message || `AI error ${res.status}`);
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error("empty AI response");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/** الموديلات المرشحة بالترتيب — الأول من .env ثم بدائل مثبتة (ضد تقاعد الموديلات) */
function groqModels(): string[] {
  const list = [
    process.env.GROQ_MODEL,
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
    "allam-2-7b",
  ].filter(Boolean) as string[];
  return [...new Set(list)];
}

async function viaGroq(prompt: string, key: string): Promise<string> {
  let lastErr: any = null;
  for (const model of groqModels()) {
    try {
      return await chatComplete("https://api.groq.com/openai/v1/chat/completions", key, model, prompt);
    } catch (err: any) {
      const msg = String(err?.message || err);
      // خطأ صلاحية المفتاح → ننتقل للمفتاح التالي فوراً
      if (/401|invalid_api_key|unauthorized/i.test(msg)) throw err;
      logger.warn({ model, err: msg.slice(0, 160) }, "GROQ model failed, trying next model");
      lastErr = err;
    }
  }
  throw lastErr || new Error("GROQ failed");
}

async function viaOpenAICompatible(prompt: string): Promise<string> {
  const key = process.env.AI_API_KEY!;
  const base = (process.env.AI_API_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = process.env.AI_MODEL || "gpt-4o-mini";
  return chatComplete(`${base}/chat/completions`, key, model, prompt);
}

async function viaPollinations(prompt: string): Promise<string> {
  const res = await fetch("https://text.pollinations.ai/openai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "openai",
      messages: [
        { role: "system", content: "أنت مولّد اختبارات عربية. أعد JSON خام فقط." },
        { role: "user", content: prompt },
      ],
    }),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new Error(`Pollinations error ${res.status}`);
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error("empty AI response");
  return text;
}

const PRESET_DURATIONS = ["10 دقائق", "15 دقيقة", "20 دقيقة", "30 دقيقة", "45 دقيقة", "60 دقيقة"];

/** عنوان ومدة مقترحان تلقائياً حسب الدرس/الوحدة وعدد الأسئلة */
export function suggestExamMeta(opts: {
  prompt: string;
  lessonTitle?: string;
  unitTitle?: string;
  questionsCount: number;
}): { suggestedTitle: string; suggestedDuration: string } {
  const clean = (s?: string) => (s || "").replace(/^(المطالعة|الشعر|القواعد|البلاغة|العروض|الإملاء|التعبير|التقويم)\s*:\s*/, "").trim();
  const lesson = clean(opts.lessonTitle);
  const unit = clean(opts.unitTitle);
  const suggestedTitle = lesson
    ? `اختبار درس ${lesson}`
    : unit
      ? `اختبار ${unit}`
      : `اختبار: ${opts.prompt.slice(0, 45)}`;
  const n = opts.questionsCount;
  const suggestedDuration =
    n <= 3 ? PRESET_DURATIONS[0] : n <= 5 ? PRESET_DURATIONS[1] : n <= 8 ? PRESET_DURATIONS[2] : n <= 12 ? PRESET_DURATIONS[3] : n <= 20 ? PRESET_DURATIONS[4] : PRESET_DURATIONS[5];
  return { suggestedTitle, suggestedDuration };
}

export { PRESET_DURATIONS };

const MAX_COUNT = 40;

/** محاولة توليد واحدة عبر سلسلة المزودين (GROQ ثم الخاص ثم المجاني) */
async function runOnce(prompt: string): Promise<{ payload: AiExamPayload; provider: string }> {
  // 1) مفاتيح GROQ بالترتيب: الأول، فإن فشل فالثاني، وهكذا
  const keys = groqKeys();
  for (let i = 0; i < keys.length; i++) {
    try {
      return { payload: extractQuestions(await viaGroq(prompt, keys[i])), provider: `GROQ #${i + 1}` };
    } catch (err: any) {
      logger.warn({ keyIndex: i + 1, err: err?.message }, "GROQ key failed, rotating to next");
    }
  }

  // 2) مزود خاص إن وُجد
  if (process.env.AI_API_KEY) {
    try {
      return { payload: extractQuestions(await viaOpenAICompatible(prompt)), provider: "custom" };
    } catch (err: any) {
      logger.warn({ err }, "custom AI failed, falling back to free provider");
    }
  }

  // 3) المجاني الاحتياطي
  const text = await viaPollinations(prompt);
  return { payload: extractQuestions(text), provider: "free" };
}

export async function generateQuestions(opts: {
  prompt: string;
  count?: number;
  level: string;
  grade?: string;
  unitTitle?: string;
  lessonTitle?: string;
}): Promise<{ questions: GeneratedQuestion[]; description: string; durationMinutes: number | null; provider: string }> {
  const auto = !opts.count || Number(opts.count) <= 0;
  const count = auto ? 10 : Math.min(Math.max(Math.round(Number(opts.count)) || 10, 1), MAX_COUNT);
  const BATCH = 10;
  const batches = Math.ceil(count / BATCH);

  // دفعة واحدة (الأكثر شيوعاً) — نفس المسار السابق تماماً
  if (batches <= 1) {
    const full = buildPrompt({ ...opts, count: auto ? undefined : count });
    const { payload, provider } = await runOnce(full);
    return {
      questions: payload.questions.slice(0, count),
      description: payload.description,
      durationMinutes: payload.durationMinutes,
      provider,
    };
  }

  // أعداد كبيرة (حتى 40): دفعات متوازية بزوايا مختلفة ثم دمج بلا تكرار
  const ANGLES = [
    "أسئلة فهم واستيعاب مباشرة للدرس",
    "أسئلة تطبيقية على أمثلة وشواهد جديدة",
    "أسئلة تمييز دقيق بين المفاهيم المتقاربة",
    "أسئلة تركيبية تقيس الفهم العميق",
  ];
  const jobs = Array.from({ length: batches }, (_, i) => {
    const full =
      buildPrompt({ ...opts, count: BATCH }) +
      `\n- هذه الدفعة رقم ${i + 1} من ${batches}: اجعل أسئلتها بزاوية «${ANGLES[i % ANGLES.length]}» ومختلفة تماماً عن أي أسئلة معتادة حول الموضوع — ممنوع أي تكرار لفظي أو معنوي.`;
    return runOnce(full);
  });
  const settled = await Promise.allSettled(jobs);
  const merged: GeneratedQuestion[] = [];
  const seen = new Set<string>();
  const norm = (s: string) =>
    String(s || "")
      .replace(/[ً-ٰٟ]/g, "")
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/[^\u0621-\u064A\u0660-\u06690-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  let description = "";
  let durationMinutes: number | null = null;
  const providers: string[] = [];
  let firstErr: any = null;
  for (const r of settled) {
    if (r.status !== "fulfilled") {
      if (!firstErr) firstErr = r.reason;
      continue;
    }
    providers.push(r.value.provider);
    if (!description) description = r.value.payload.description;
    if (durationMinutes == null) durationMinutes = r.value.payload.durationMinutes;
    for (const q of r.value.payload.questions) {
      const key = norm(q.question).slice(0, 120);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(q);
      if (merged.length >= count) break;
    }
    if (merged.length >= count) break;
  }
  if (!merged.length) {
    logger.error({ err: firstErr }, "AI batch generation failed on all providers");
    throw new Error("تعذر توليد الأسئلة الآن على كل المزودين — تحقق من الاتصال والمفاتيح وحاول مجدداً (يمكنك دائماً إضافة الأسئلة يدوياً).");
  }
  return {
    questions: merged.slice(0, count),
    description,
    durationMinutes,
    provider: [...new Set(providers)].join("+") || "batch",
  };
}

export type ParsedHtmlExam = {
  title: string;
  description: string;
  duration: string;
  durationMinutes: number;
  questionsCount: number;
  questions: GeneratedQuestion[];
  method: "ai+dom" | "dom" | "ai" | "fallback";
  provider?: string;
};

function stripTags(s: string): string {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function tryRelaxedJsonArray(raw: string): any[] | null {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
  } catch { /* try normalizing JS object literal */ }
  try {
    const normalized = raw
      .replace(/\/\/[^\n]*/g, "")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/([{,]\s*)([a-zA-Z_$][\w$]*)\s*:/g, '$1"$2":')
      .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_, inner) => `"${inner.replace(/"/g, '\\"')}"`)
      .replace(/,\s*([}\]])/g, "$1");
    const parsed = JSON.parse(normalized);
    if (Array.isArray(parsed)) return parsed;
  } catch { /* ignore */ }
  return null;
}

function normalizeExtractedQuestions(items: any[]): GeneratedQuestion[] {
  const out: GeneratedQuestion[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const qText = String(item.question ?? item.q ?? item.text ?? item.title ?? item.prompt ?? "").trim();
    const rawOpts = item.options ?? item.choices ?? item.answers ?? item.opts ?? [];
    if (!qText || !Array.isArray(rawOpts) || rawOpts.length < 2) continue;
    const options = rawOpts.slice(0, 6).map((o: any) => (typeof o === "object" && o !== null ? String(o.text ?? o.label ?? o.value ?? "") : String(o ?? ""))).map((s) => s.trim()).filter(Boolean);
    if (options.length < 2) continue;
    let correctAnswer = 0;
    const rawCorrect = item.correctAnswer ?? item.correct_answer ?? item.correct ?? item.answer ?? item.ans ?? item.right ?? 0;
    if (typeof rawCorrect === "number" && Number.isFinite(rawCorrect)) {
      correctAnswer = Math.max(0, Math.min(options.length - 1, Math.round(rawCorrect)));
    } else if (typeof rawCorrect === "string") {
      const idxNum = Number(rawCorrect);
      if (Number.isFinite(idxNum) && rawCorrect.trim() !== "") {
        correctAnswer = Math.max(0, Math.min(options.length - 1, Math.round(idxNum)));
      } else {
        const matchIdx = options.findIndex((o) => o === rawCorrect.trim() || o.includes(rawCorrect.trim()));
        if (matchIdx >= 0) correctAnswer = matchIdx;
      }
    } else if (typeof rawCorrect === "boolean") {
      correctAnswer = rawCorrect ? 0 : 1;
    }
    out.push({
      question: qText.slice(0, 500),
      options: options.slice(0, 4),
      correctAnswer: Math.min(correctAnswer, Math.max(0, options.slice(0, 4).length - 1)),
      explanation: String(item.explanation ?? item.reason ?? item.hint ?? item.feedback ?? "").trim().slice(0, 500),
    });
  }
  return out;
}

function extractHtmlExamDeterministic(html: string, fileName?: string): {
  title: string;
  description: string;
  durationMinutes: number | null;
  questions: GeneratedQuestion[];
} {
  const src = String(html || "");
  const titleMatch = src.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1Match = src.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const metaDescMatch = src.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i)
    || src.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["'][^>]*>/i);
  const pDescMatch = src.match(/<p[^>]+class=["'][^"']*(?:desc|subtitle|lead|intro|description)[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);

  let title = stripTags(titleMatch?.[1] || "");
  const h1Text = stripTags(h1Match?.[1] || "");
  if (!title || /^(document|index|quiz|exam|test|اختبار|تقييم)$/i.test(title)) {
    if (h1Text) title = h1Text;
  }
  if (!title && fileName) {
    title = fileName.replace(/\.(html?|htm)$/i, "").replace(/[_-]+/g, " ").trim();
  }

  const description = stripTags(metaDescMatch?.[1] || pDescMatch?.[1] || "").slice(0, 300);

  let durationMinutes: number | null = null;
  const durMatch = src.match(/(?:المدة|الوقت|duration|time)\s*[:：\-]?\s*(\d{1,3})\s*(?:دقيقة|دقائق|د|min|minutes)/i);
  if (durMatch?.[1]) {
    const m = Number(durMatch[1]);
    if (m >= 1 && m <= 180) durationMinutes = m;
  }

  // 1) Try extracting JS arrays of questions from <script> tags
  let questions: GeneratedQuestion[] = [];
  const scriptMatches = [...src.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
  for (const sm of scriptMatches) {
    const code = sm[1] || "";
    const arrayMatches = [...code.matchAll(/(?:const|let|var|window\.)?\s*(?:questions|quizData|quiz|examData|testData|items|bank|data)\s*[:=]\s*(\[[\s\S]*?\])\s*(?:;|\n|$)/gi)];
    for (const am of arrayMatches) {
      const arr = tryRelaxedJsonArray(am[1]);
      if (arr) {
        const norm = normalizeExtractedQuestions(arr);
        if (norm.length > questions.length) questions = norm;
      }
    }
  }

  // 2) Fallback: extract DOM-based question blocks (<div class="question"> or <fieldset>)
  if (!questions.length) {
    const blockMatches = [...src.matchAll(/<(?:div|section|li|fieldset)[^>]+(?:class=["'][^"']*\b(?:question|quiz-item|q-card|question-card)\b[^"']*["']|data-question)[^>]*>([\s\S]*?)<\/(?:div|section|li|fieldset)>/gi)];
    const domQs: GeneratedQuestion[] = [];
    for (const bm of blockMatches.slice(0, 50)) {
      const inner = bm[1] || "";
      const qHead = inner.match(/<(?:h2|h3|h4|p|legend|div)[^>]*>([\s\S]*?)<\/(?:h2|h3|h4|p|legend|div)>/i);
      const qText = stripTags(qHead?.[1] || "");
      const labels = [...inner.matchAll(/<label[^>]*>([\s\S]*?)<\/label>/gi)].map((m) => stripTags(m[1])).filter(Boolean);
      const optBtns = labels.length >= 2
        ? labels
        : [...inner.matchAll(/<(?:button|li)[^>]*>([\s\S]*?)<\/(?:button|li)>/gi)].map((m) => stripTags(m[1])).filter(Boolean);
      if (qText && optBtns.length >= 2) {
        let correctIdx = 0;
        const ansAttr = bm[0].match(/data-(?:answer|correct)=["']([^"']+)["']/i);
        if (ansAttr?.[1]) {
          const n = Number(ansAttr[1]);
          if (Number.isFinite(n)) correctIdx = Math.max(0, Math.min(optBtns.length - 1, n));
        }
        domQs.push({
          question: qText.slice(0, 500),
          options: optBtns.slice(0, 4),
          correctAnswer: correctIdx,
          explanation: "",
        });
      }
    }
    if (domQs.length) questions = domQs;
  }

  return { title, description, durationMinutes, questions };
}

async function runRawAiText(prompt: string): Promise<{ text: string; provider: string }> {
  const keys = groqKeys();
  for (let i = 0; i < keys.length; i++) {
    try {
      return { text: await viaGroq(prompt, keys[i]), provider: `GROQ #${i + 1}` };
    } catch (err: any) {
      logger.warn({ keyIndex: i + 1, err: err?.message }, "GROQ key failed during HTML exam parse");
    }
  }
  if (process.env.AI_API_KEY) {
    try {
      return { text: await viaOpenAICompatible(prompt), provider: "custom" };
    } catch (err: any) {
      logger.warn({ err }, "custom AI failed during HTML exam parse");
    }
  }
  return { text: await viaPollinations(prompt), provider: "free" };
}

/**
 * تحليل ملف اختبار HTML بالذكاء الاصطناعي + المحلل الحتمي لاستخراج:
 * العنوان، الوصف، عدد الأسئلة، المدة، كل سؤال وخياراته والإجابة الصحيحة والشرح.
 */
export async function parseHtmlExam(html: string, fileName?: string): Promise<ParsedHtmlExam> {
  const det = extractHtmlExamDeterministic(html, fileName);

  // تجهيز نسخة مضغوطة ونظيفة من HTML لإرسالها للذكاء الاصطناعي
  const compactHtml = String(html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/data:image\/[^"'\s)]+/gi, "[IMG]")
    .replace(/\s+/g, " ")
    .slice(0, 14000);

  let aiTitle = "";
  let aiDesc = "";
  let aiDurMinutes: number | null = null;
  let aiQuestions: GeneratedQuestion[] = [];
  let aiProvider = "";

  try {
    const prompt = `أنت نظام ذكي متخصص في تحليل ملفات الاختبارات التفاعلية بصيغة HTML.
حلّل كود الاختبار التالي واستخرج كل تفاصيله بدقة متناهية:
1. title: عنوان الاختبار الكامل.
2. description: وصف موجز واضح للاختبار (موضوعه وأهدافه).
3. durationMinutes: المدة المناسبة بالدقائق (رقم مثل 15 أو 20 أو 30).
4. questions: مصفوفة تحتوي على كل الأسئلة الموجودة في الاختبار، ولكل سؤال:
   - question: نص السؤال كاملاً
   - options: مصفوفة الخيارات (2 إلى 4 خيارات)
   - correctAnswer: رقم الإجابة الصحيحة (يبدأ من 0)
   - explanation: شرح الإجابة الصحيحة إن وجد في الكود أو شرح موجز مفيد

أعد JSON خام فقط بدون أي نص إضافي أو markdown:
{"title":"...","description":"...","durationMinutes":20,"questions":[{"question":"...","options":["...","..."],"correctAnswer":0,"explanation":"..."}]}

كود HTML:
${compactHtml}`;

    const { text, provider } = await runRawAiText(prompt);
    aiProvider = provider;

    const candidates: string[] = [];
    for (const m of text.matchAll(/```(?:json)?\s*([\s\S]*?)\s*```/g)) candidates.push(m[1]);
    candidates.push(text);
    const objMatch = text.match(/\{[\s\S]*\}/);
    if (objMatch) candidates.push(objMatch[0]);

    for (const c of candidates) {
      try {
        const parsed = JSON.parse(c.trim());
        if (parsed && typeof parsed === "object") {
          if (typeof parsed.title === "string" && parsed.title.trim()) aiTitle = parsed.title.trim().slice(0, 150);
          if (typeof parsed.description === "string" && parsed.description.trim()) aiDesc = parsed.description.trim().slice(0, 350);
          if (Number(parsed.durationMinutes) > 0) aiDurMinutes = Math.round(Number(parsed.durationMinutes));
          if (Array.isArray(parsed.questions)) {
            const norm = normalizeExtractedQuestions(parsed.questions);
            if (norm.length) aiQuestions = norm;
          }
          if (aiTitle || aiQuestions.length) break;
        }
      } catch { /* try next candidate */ }
    }
  } catch (err: any) {
    logger.warn({ err: err?.message }, "AI HTML exam parsing failed, using deterministic fallback");
  }

  const finalQuestions =
    det.questions.length >= aiQuestions.length && det.questions.length > 0
      ? det.questions
      : aiQuestions.length > 0
        ? aiQuestions
        : det.questions;

  const finalTitle = aiTitle || det.title || (fileName ? fileName.replace(/\.(html?|htm)$/i, "") : "اختبار تفاعلي");
  const finalDesc = aiDesc || det.description || (finalQuestions.length ? `اختبار تفاعلي مكوّن من ${finalQuestions.length} سؤالاً.` : "");
  const durMin = det.durationMinutes || aiDurMinutes || Math.max(10, Math.min(60, (finalQuestions.length || 5) * 2));
  const duration = durMin <= 10 ? "10 دقائق" : durMin <= 15 ? "15 دقيقة" : durMin <= 20 ? "20 دقيقة" : durMin <= 30 ? "30 دقيقة" : durMin <= 45 ? "45 دقيقة" : "60 دقيقة";

  const method: ParsedHtmlExam["method"] =
    det.questions.length && aiQuestions.length ? "ai+dom"
      : aiQuestions.length ? "ai"
        : det.questions.length ? "dom"
          : "fallback";

  return {
    title: finalTitle,
    description: finalDesc,
    duration,
    durationMinutes: durMin,
    questionsCount: finalQuestions.length,
    questions: finalQuestions,
    method,
    provider: aiProvider || undefined,
  };
}
