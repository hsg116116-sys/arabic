import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Layers,
} from 'lucide-react';
import '../site-new.css';
import { friendlyAuthError } from '@/lib/auth-errors';

export type ShelfBookItem = {
  id: string;
  grade: string;
  term: string;
  title: string;
  coverUrl: string;
  pdfUrl: string;
};

export type NewHomeProps = {
  initialView?: 'gate' | 'login' | 'register';
  platformName: string;
  teacherName: string;
  tagline?: string;
  semester: string;
  stats?: {
    students?: number;
    units?: number;
    assessments?: number;
    assignments?: number;
    certificates?: number;
  };
  shelfBooks: ShelfBookItem[];
  schoolNames: string[];
  genderSplitGrades: string[];
  onGoogleAuth: () => Promise<void>;
  onLogin: (email: string, password: string) => Promise<void>;
  onForgotPassword: (email: string) => Promise<string>;
  onRegister: (payload: {
    fullName: string;
    email: string;
    password: string;
    school: string;
    grade: string;
    gender: string;
    curriculum?: 'المنهج الفلسطيني' | 'المنهج الخليجي';
  }) => Promise<void>;
  onAuthSuccess: () => void;
};

const arNum = (n: number | string) =>
  String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

const HOME_FAQ = [
  {
    q: 'ما هي منصة أرض اللغة؟',
    a: 'أرض اللغة (Dalilek) منصة عربية لتعليم اللغة العربية والقرآن الكريم أونلاين بإشراف المعلم أحمد يحيى الأسطل، تضم دروساً تفاعلية وكتباً مدرسية PDF وواجبات واختبارات إلكترونية للمنهج الفلسطيني والمنهج الخليجي.',
  },
  {
    q: 'هل أرض اللغة موقع مجاني لتعليم اللغة العربية؟',
    a: 'نعم، يمكنك إنشاء حساب مجاناً بالبريد الإلكتروني أو عبر حساب جوجل، ثم اختيار منهجك وصفّك الدراسي والبدء بالدروس والكتب والاختبارات.',
  },
  {
    q: 'ما الصفوف الدراسية التي يدعمها الموقع؟',
    a: 'يدعم الموقع الصفوف من السابع حتى الحادي عشر (أدبي وعلمي) للمنهج الفلسطيني، إضافة إلى برنامج التأسيس الشامل والمسارات الخليجية لطلاب السعودية والإمارات والكويت وقطر والبحرين وعُمان، ويستفيد منه طلاب الأردن ومصر أيضاً.',
  },
  {
    q: 'هل يمكنني تعلم اللغة العربية عبر الجوال؟',
    a: 'نعم، الموقع متجاوب بالكامل مع الجوال واللوحي والحاسوب، وواجهة اختيار الكتب تعمل باللمس مع تمرير سلس للوصول إلى جميع الكتب.',
  },
  {
    q: 'هل توجد كتب مدرسية PDF على المنصة؟',
    a: 'نعم، تتوفر كتب اللغة العربية للمنهاج الفلسطيني للفصلين الأول والثاني بنسخة رقمية PDF قابلة للقراءة والتحميل من قسم الكتب في الصفحة الرئيسية.',
  },
  {
    q: 'هل الموقع مناسب لطلاب السعودية والخليج والأردن؟',
    a: 'نعم، المهارات اللغوية الأساسية في النحو والبلاغة والإملاء والقراءة مشتركة بين المناهج العربية، ويوفر الموقع تأسيساً قوياً ودروساً تفاعلية ومسارات خليجية، مع إتاحة كتب المنهج الخليجي قريباً.',
  },
  {
    q: 'من يشرف على المحتوى التعليمي؟',
    a: 'يشرف على المحتوى وطريقة الشرح المعلم أحمد يحيى الأسطل، معلم اللغة العربية والتربية الإسلامية والقرآن الكريم، صاحب خبرة في تدريس المناهج العربية.',
  },
  {
    q: 'كيف أبدأ التعلّم على أرض اللغة؟',
    a: 'اضغط على «ابدأ التعلّم»، اختر منهجك (الفلسطيني أو الخليجي) ثم كتابك أو صفّك الدراسي، أنشئ حسابك مجاناً وابدأ الدروس والواجبات والاختبارات مباشرة.',
  },
];

const MAIL_OK = ['gmail.com', 'googlemail.com', 'hotmail.com', 'outlook.com', 'live.com', 'msn.com'];
const RESERVED_EN = ['admin', 'administrator', 'sysadmin', 'superadmin', 'root', 'owner', 'moderator', 'staff', 'support', 'supervisor', 'director', 'manager', 'principal', 'ardallughah'];
const RESERVED_AR = ['ادمن', 'الادمن', 'اداره', 'الاداره', 'مدير', 'المدير', 'مشرف', 'المشرف', 'معلم', 'المعلم', 'استاذ', 'الاستاذ', 'مالك', 'رئيس'];

function isReservedEmail(email: string): boolean {
  const local = (email.split('@')[0] || '').replace(/[^a-z0-9\u0621-\u064A]/gi, '').toLowerCase();
  const letters = local.replace(/[0-9]/g, '');
  return RESERVED_EN.some((w) => local.includes(w) || letters.includes(w));
}

function isReservedName(name: string): boolean {
  const norm = name
    .toLowerCase()
    .replace(/[\u0622\u0623\u0625]/g, '\u0627')
    .replace(/\u0629/g, '\u0647')
    .replace(/[\u064B-\u065F\u0670]/g, '');
  const tokens = norm.split(/[\s._\-]+/).filter(Boolean);
  const compactEn = norm.replace(/[^a-z]/g, '');
  return (
    RESERVED_EN.some((w) => tokens.includes(w) || compactEn === w || compactEn.startsWith(w)) ||
    RESERVED_AR.some((w) => tokens.includes(w))
  );
}
const MAIL_NAME: Record<string, string> = {
  'gmail.com': 'Gmail',
  'googlemail.com': 'Gmail',
  'hotmail.com': 'Hotmail',
  'outlook.com': 'Outlook',
  'live.com': 'Outlook',
  'msn.com': 'Outlook',
};

const GULF_FLAGS: Array<[string, string]> = [
  ['saudi', 'السعودية'],
  ['uae', 'الإمارات'],
  ['kuwait', 'الكويت'],
  ['qatar', 'قطر'],
  ['bahrain', 'البحرين'],
  ['oman', 'عُمان'],
];

function rng(s: number) {
  let seed = s;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function makeSparks(n: number, seed: number) {
  const r = rng(seed);
  return Array.from({ length: n }, (_, idx) => ({
    key: idx,
    x: `${(r() * 100).toFixed(1)}%`,
    y: `${(25 + r() * 75).toFixed(1)}%`,
    s: `${(8 + r() * 14).toFixed(0)}px`,
    d: `${(5 + r() * 5).toFixed(1)}s`,
    l: `-${(r() * 8).toFixed(1)}s`,
  }));
}

function makeStars(n: number, seed: number) {
  const r = rng(seed);
  return Array.from({ length: n }, (_, idx) => ({
    key: idx,
    x: `${(r() * 100).toFixed(1)}%`,
    y: `${(r() * 60).toFixed(1)}%`,
    d: `${(1 + r() * 2.5).toFixed(1)}s`,
    size: `${(1 + r() * 2).toFixed(1)}px`,
  }));
}

function makeSkyline() {
  const r = rng(11);
  const far: Array<{ x: number; y: number; w: number; h: number; d: string }> = [];
  const near: Array<{ x: number; y: number; w: number; h: number; d: string }> = [];
  let x = -10;
  while (x < 1610) {
    const w = Math.round(20 + r() * 34);
    const h = Math.round(80 + r() * 150);
    far.push({ x: Math.round(x), y: 500 - h, w, h, d: `${(0.5 + r() * 1.5).toFixed(2)}s` });
    x += w + r() * 6;
  }
  x = -10;
  while (x < 1610) {
    const w = Math.round(16 + r() * 32);
    const h = Math.round(36 + r() * 90);
    near.push({ x: Math.round(x), y: 500 - h, w, h, d: `${(0.6 + r() * 1.6).toFixed(2)}s` });
    x += w + r() * 8;
  }
  return { far, near };
}

function artFlag(k: string, w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d');
  if (!x) return c;
  x.scale(w / 600, h / 300);
  const R = (col: string, a: number, b: number, cw: number, ch: number) => {
    x.fillStyle = col;
    x.fillRect(a, b, cw, ch);
  };
  if (k === 'pal') {
    R('#000', 0, 0, 600, 100);
    R('#fff', 0, 100, 600, 100);
    R('#007a3d', 0, 200, 600, 100);
    x.fillStyle = '#ce1126';
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(200, 150);
    x.lineTo(0, 300);
    x.fill();
  } else if (k === 'saudi') {
    R('#006c35', 0, 0, 600, 300);
    x.fillStyle = '#fff';
    x.textAlign = 'center';
    x.direction = 'rtl';
    x.font = '900 50px Cairo,"Segoe UI",Tahoma,sans-serif';
    x.fillText('لا إله إلا الله محمد رسول الله', 300, 128, 480);
    x.beginPath();
    x.moveTo(95, 222);
    x.lineTo(450, 208);
    x.lineTo(450, 230);
    x.closePath();
    x.fill();
    R('#fff', 450, 196, 14, 46);
    R('#fff', 464, 212, 56, 14);
    x.beginPath();
    x.arc(528, 219, 10, 0, 7);
    x.fill();
  } else if (k === 'uae') {
    R('#009739', 150, 0, 450, 100);
    R('#fff', 150, 100, 450, 100);
    R('#000', 150, 200, 450, 100);
    R('#ce1126', 0, 0, 150, 300);
  } else if (k === 'kuwait') {
    R('#007a3d', 0, 0, 600, 100);
    R('#fff', 0, 100, 600, 100);
    R('#ce1126', 0, 200, 600, 100);
    x.fillStyle = '#000';
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(175, 100);
    x.lineTo(175, 200);
    x.lineTo(0, 300);
    x.fill();
  } else if (k === 'qatar') {
    R('#fff', 0, 0, 600, 300);
    x.fillStyle = '#8a1538';
    x.beginPath();
    x.moveTo(600, 0);
    x.lineTo(150, 0);
    for (let i = 0; i < 9; i++) {
      x.lineTo(225, ((i + 0.5) * 300) / 9);
      x.lineTo(150, ((i + 1) * 300) / 9);
    }
    x.lineTo(600, 300);
    x.fill();
  } else if (k === 'bahrain') {
    R('#ce1126', 0, 0, 600, 300);
    x.fillStyle = '#fff';
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(150, 0);
    for (let j = 0; j < 5; j++) {
      x.lineTo(235, (j + 0.5) * 60);
      x.lineTo(150, (j + 1) * 60);
    }
    x.lineTo(0, 300);
    x.fill();
  } else if (k === 'oman') {
    R('#fff', 150, 0, 450, 100);
    R('#ce1126', 150, 100, 450, 100);
    R('#009a44', 150, 200, 450, 100);
    R('#ce1126', 0, 0, 150, 300);
    x.strokeStyle = '#fff';
    x.lineWidth = 7;
    x.lineCap = 'round';
    x.beginPath();
    x.moveTo(36, 40);
    x.lineTo(114, 108);
    x.moveTo(114, 40);
    x.lineTo(36, 108);
    x.stroke();
    x.lineWidth = 5;
    x.beginPath();
    x.arc(75, 76, 36, 0, 7);
    x.stroke();
    x.beginPath();
    x.moveTo(52, 92);
    x.quadraticCurveTo(75, 120, 98, 92);
    x.stroke();
  }
  return c;
}

function startWave(
  cv: HTMLCanvasElement,
  kind: string,
  o: { fill?: boolean; m: number; n: number; sp: number; fr: number; sh: number; ramp?: number; pin?: boolean; ph?: number }
) {
  const ctx = cv.getContext('2d');
  if (!ctx) return () => {};
  let raf = 0;
  const minDt = window.matchMedia('(pointer:coarse)').matches ? 32 : 0;
  let last = 0;
  let d = Math.min(window.devicePixelRatio || 1, 1.75);
  if (o.fill) {
    d = Math.max(
      0.5,
      Math.min(
        d,
        Math.sqrt((minDt ? 480000 : 1100000) / Math.max(1, cv.clientWidth * cv.clientHeight))
      )
    );
  }
  const W = Math.round(cv.clientWidth * d);
  const H = Math.round(cv.clientHeight * d);
  if (!W || !H) return () => {};
  cv.width = W;
  cv.height = H;
  const m = Math.round(o.m * d);
  const ah = o.fill ? H + 2 * m : H - 2 * m;
  const oy = o.fill ? -m : m;
  const art = artFlag(kind, W, ah);
  const t0 = performance.now();

  const frame = (ts: number) => {
    if (document.hidden || (minDt && ts - last < minDt)) {
      raf = requestAnimationFrame(frame);
      return;
    }
    last = ts;
    const t = (ts - t0) / 1000;
    let k = o.ramp ? Math.min(1, t / o.ramp) : 1;
    k = k * k * (3 - 2 * k);
    ctx.clearRect(0, 0, W, H);
    const n = o.n;
    const sw = W / n;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const env = o.pin ? 0.12 + 0.88 * u : 1;
      const ph = t * o.sp - u * o.fr * 6.2832 + (o.ph || 0);
      const dy = Math.sin(ph) * m * env * k;
      const sh = Math.cos(ph) * o.sh * env * k;
      const sx = Math.floor(i * sw);
      const dw = Math.min(Math.ceil(sw) + 1, W - sx);
      ctx.drawImage(art, sx, 0, dw, ah, sx, oy + dy, dw, ah);
      if (Math.abs(sh) > 0.04) {
        ctx.fillStyle = sh > 0 ? `rgba(255,255,255,${sh})` : `rgba(0,0,0,${-sh})`;
        ctx.fillRect(sx, oy + dy, dw, ah);
      }
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}

const GoogleSvg = () => (
  <svg viewBox="0 0 48 48" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
);

function BookShelf({ items }: { items: ShelfBookItem[] }) {
  const [sel, setSel] = useState(0);
  const count = items.length;
  const current = items[Math.min(sel, Math.max(0, count - 1))];

  const go = useCallback(
    (dir: number) => {
      if (!count) return;
      setSel((s) => (s + dir + count) % count);
    },
    [count]
  );

  if (!current) return null;

  return (
    <div className="sn-shelf-wrap">
      <div
        className="sn-shelf-stage"
        tabIndex={0}
        role="group"
        aria-roledescription="عرض الكتب"
        aria-label="كتب اللغة العربية المعتمدة"
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            go(1);
          }
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            go(-1);
          }
        }}
        data-testid="shelf-stage"
      >
        {items.map((book, i) => {
          let offset = i - sel;
          if (offset > count / 2) offset -= count;
          if (offset < -count / 2) offset += count;
          const abs = Math.abs(offset);
          const isSel = offset === 0;
          const hidden = abs > 2;
          const tx = -50 - offset * 80;
          return (
            <button
              key={book.id || book.grade}
              type="button"
              onClick={() => setSel(i)}
              aria-current={isSel ? 'true' : undefined}
              title={book.title}
              tabIndex={hidden ? -1 : 0}
              className={`sn-shelf-book ${isSel ? 'sel' : ''} ${hidden ? 'hid' : ''}`}
              style={{
                transform: `translate(${tx}%, calc(-50% + ${abs * 9}px)) rotate(${offset * -6}deg) scale(${1 - abs * 0.07}) translateZ(${-abs * 50}px)`,
                zIndex: 40 - abs,
                opacity: hidden ? 0 : 1 - abs * 0.2,
              }}
              data-testid={`shelf-book-${book.grade}`}
            >
              <div className="sn-shelf-cov">
                <img src={book.coverUrl} alt={book.title} loading="lazy" />
                <div className="sn-shelf-grad" />
                <span className="sn-shelf-grade">{book.grade}</span>
                {isSel && (
                  <span className="sn-shelf-check">
                    <Check size={14} />
                  </span>
                )}
                <div className="sn-shelf-cap">
                  <small>{book.term}</small>
                  <p>{String(book.title).replace(/^كتاب اللغة العربية\s*-?\s*/, '')}</p>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <div className="sn-shelf-nav" dir="rtl">
        <button
          type="button"
          onClick={() => go(-1)}
          aria-label="الكتاب السابق"
          className="sn-shelf-arrow"
          data-testid="shelf-prev"
        >
          <ChevronRight size={18} />
        </button>
        <div className="sn-shelf-dots">
          {items.map((book, i) => (
            <button
              key={book.id || book.grade}
              type="button"
              onClick={() => setSel(i)}
              aria-label={`اختيار ${book.grade}`}
              aria-current={i === sel ? 'true' : undefined}
              className={`sn-shelf-dot ${i === sel ? 'on' : ''}`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => go(1)}
          aria-label="الكتاب التالي"
          className="sn-shelf-arrow"
          data-testid="shelf-next"
        >
          <ChevronLeft size={18} />
        </button>
      </div>

      <div key={current.id || current.grade} aria-live="polite" className="sn-shelf-card">
        <div className="sn-shelf-meta">
          <span className="g">{current.grade}</span>
          <span className="t">{current.term}</span>
          <span className="c">
            {arNum(sel + 1)} من {arNum(count)}
          </span>
        </div>
        <div className="sn-shelf-row">
          <div>
            <h3>{current.title}</h3>
            <p>المقرر الرسمي المعتمد · مفتوح للقراءة والتحميل</p>
          </div>
          <div className="sn-shelf-actions">
            <a
              href={current.pdfUrl}
              target="_blank"
              rel="noreferrer"
              className="btn gold"
              data-testid={`link-open-book-${current.grade}`}
            >
              <BookOpen size={17} /> إظهار الكتاب وقراءته
            </a>
            <a
              href={current.pdfUrl}
              download={`${current.title}.pdf`}
              className="btn out"
              data-testid={`link-dl-book-${current.grade}`}
            >
              <Download size={17} /> تنزيل الكتاب PDF
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCounter({ target, label }: { target: number; label: string }) {
  const [val, setVal] = useState(0);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer: number | undefined;
    const io = new IntersectionObserver((entries) => {
      if (!entries[0]?.isIntersecting) return;
      io.disconnect();
      if (!target) {
        setVal(0);
        return;
      }
      let cur = 0;
      timer = window.setInterval(() => {
        cur += Math.max(1, Math.ceil(target / 40));
        if (cur >= target) {
          cur = target;
          if (timer) clearInterval(timer);
        }
        setVal(cur);
      }, 30);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      if (timer) clearInterval(timer);
    };
  }, [target]);

  return (
    <div ref={ref}>
      <b>{val}</b>
      <span>{label}</span>
    </div>
  );
}

export function NewHome({
  initialView = 'gate',
  platformName,
  teacherName,
  tagline,
  semester,
  stats,
  shelfBooks,
  schoolNames,
  genderSplitGrades,
  onGoogleAuth,
  onLogin,
  onForgotPassword,
  onRegister,
  onAuthSuccess,
}: NewHomeProps) {
  const gateSparks = useMemo(() => makeSparks(38, 5), []);
  const palSparks = useMemo(() => makeSparks(30, 9), []);
  const gulfStars = useMemo(() => makeStars(70, 21), []);
  const skyline = useMemo(() => makeSkyline(), []);

  const [showGate, setShowGate] = useState(initialView === 'gate');
  const [gateLeaving, setGateLeaving] = useState(false);
  const [gatePressed, setGatePressed] = useState<'pal' | 'gulf' | null>(null);

  const [cur, setCur] = useState<'pal' | 'gulf'>('pal');
  const [activeStage, setActiveStage] = useState<'pal' | 'gulf' | null>(initialView === 'register' ? 'pal' : null);
  const [stageOut, setStageOut] = useState(false);
  const [palReady, setPalReady] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialView !== 'register') return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = window.setTimeout(() => setPalReady(true), reduce ? 0 : 2800);
    return () => window.clearTimeout(t);
  }, [initialView]);

  // Palestinian / Gulf stage wizard state
  const [wizCurriculum, setWizCurriculum] = useState<'المنهج الفلسطيني' | 'المنهج الخليجي'>('المنهج الفلسطيني');
  const [pickedGrade, setPickedGrade] = useState<string | null>(null);
  const [pickedGender, setPickedGender] = useState<'طالب' | 'طالبة' | null>(null);
  const [wizStep, setWizStep] = useState<'grade' | 'gender' | 'info' | 'done'>('grade');
  const [wizBusy, setWizBusy] = useState(false);
  const [wizName, setWizName] = useState('');
  const [wizEmail, setWizEmail] = useState('');
  const [wizPass, setWizPass] = useState('');
  const [wizShowPass, setWizShowPass] = useState(false);
  const [wizSchool, setWizSchool] = useState(schoolNames[0] ?? 'مدرسة وايلد');
  const [wizErr, setWizErr] = useState<Record<string, string>>({});

  // Login modal state
  const [loginOpen, setLoginOpen] = useState(initialView === 'login');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginShowPass, setLoginShowPass] = useState(false);
  // رسالة عودة من Google عند فشل الدخول — تُعرض داخل نافذة الدخول نفسها
  const [loginErr, setLoginErr] = useState(() => {
    if (typeof window === 'undefined') return '';
    const failed = new URLSearchParams(window.location.search).get('google_error');
    if (!failed) return '';
    return failed === '1'
      ? 'تعذر إتمام الدخول عبر Google. حاول مرة أخرى.'
      : friendlyAuthError(failed, 'تعذر إتمام الدخول عبر Google. حاول مرة أخرى.');
  });
  const [loginBusy, setLoginBusy] = useState(false);
  const [forgotMsg, setForgotMsg] = useState('');
  const [googleBusy, setGoogleBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const palCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gulfCanvasRefs = useRef<Record<string, HTMLCanvasElement | null>>({});

  // Keep default school synced when catalog loads
  useEffect(() => {
    if (schoolNames.length && (!wizSchool || !schoolNames.includes(wizSchool))) {
      setWizSchool(schoolNames[0]);
    }
  }, [schoolNames, wizSchool]);

  // Lock body scroll while gate/stage/modal is open
  useEffect(() => {
    const locked = showGate || activeStage !== null || loginOpen;
    document.documentElement.classList.toggle('sn-locked', locked);
    return () => {
      document.documentElement.classList.remove('sn-locked');
    };
  }, [showGate, activeStage, loginOpen]);

  // Flag wave animations
  useEffect(() => {
    if (!activeStage) return;
    const cleanups: Array<() => void> = [];
    const raf = requestAnimationFrame(() => {
      const coarse = window.matchMedia('(pointer:coarse)').matches;
      if (activeStage === 'pal' && palCanvasRef.current) {
        cleanups.push(
          startWave(palCanvasRef.current, 'pal', {
            fill: true,
            m: 16,
            n: coarse ? 32 : 64,
            sp: 1.7,
            fr: 1.1,
            sh: 0.22,
            ramp: 1.8,
          })
        );
      } else if (activeStage === 'gulf') {
        GULF_FLAGS.forEach(([key], i) => {
          const cv = gulfCanvasRefs.current[key];
          if (cv) {
            cleanups.push(
              startWave(cv, key, {
                m: 6,
                n: 26,
                sp: 2.6,
                fr: 1.25,
                sh: 0.3,
                pin: true,
                ph: i * 0.9,
              })
            );
          }
        });
      }
    });
    return () => {
      cancelAnimationFrame(raf);
      cleanups.forEach((fn) => fn());
    };
  }, [activeStage]);

  const showToast = useCallback((m: string) => {
    setToastMsg(m);
    window.setTimeout(() => setToastMsg(''), 3000);
  }, []);

  const goBooks = useCallback(() => {
    const el = document.getElementById('books');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const endStage = useCallback(() => {
    if (!activeStage || stageOut) return;
    setStageOut(true);
    window.setTimeout(() => {
      setActiveStage(null);
      setStageOut(false);
      setPalReady(false);
      setShowGate(false);
      setBusy(false);
      window.setTimeout(goBooks, 200);
    }, 950);
  }, [activeStage, stageOut, goBooks]);

  const runStage = useCallback(
    (r: 'pal' | 'gulf') => {
      setBusy(true);
      setCur(r);
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      setStageOut(false);
      setActiveStage(r);
      if (r === 'pal') {
        setPickedGrade(null);
        setPickedGender(null);
        setWizStep('grade');
        setPalReady(false);
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.setTimeout(() => setPalReady(true), reduce ? 0 : 2800);
      } else {
        window.setTimeout(() => {
          endStage();
        }, 6500);
      }
      if (showGate) {
        window.setTimeout(() => setGateLeaving(true), 600);
        window.setTimeout(() => setShowGate(false), 1400);
      }
      setBusy(false);
    },
    [showGate, endStage]
  );

  const handleSkipGate = () => {
    if (busy || !showGate) return;
    setBusy(true);
    setGateLeaving(true);
    window.setTimeout(() => {
      setShowGate(false);
      setBusy(false);
    }, 700);
  };

  const handleGatePick = (r: 'pal' | 'gulf') => {
    if (busy) return;
    setBusy(true);
    setGatePressed(r);
    setWizCurriculum(r === 'gulf' ? 'المنهج الخليجي' : 'المنهج الفلسطيني');
    window.setTimeout(() => runStage(r), 850);
  };

  // Esc key to close modal or stage
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (loginOpen) setLoginOpen(false);
      else if (activeStage) endStage();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loginOpen, activeStage, endStage]);

  // Reveal on scroll
  useEffect(() => {
    const targets = document.querySelectorAll('.sn-root .head, .sn-root .feat, .sn-root .split > *, .sn-root .stats .wrap > div, .sn-root .final .wrap > *');
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) {
            en.target.classList.add('in');
            io.unobserve(en.target);
          }
        });
      },
      { threshold: 0.12 }
    );
    targets.forEach((el, i) => {
      el.classList.add('rv');
      (el as HTMLElement).style.transitionDelay = `${(i % 5) * 90}ms`;
      io.observe(el);
    });
    return () => io.disconnect();
  }, []);

  const needsGender = pickedGrade ? genderSplitGrades.includes(pickedGrade) : false;

  const pickStageBook = (grade: string) => {
    if (!palReady || pickedGrade) return;
    setPickedGrade(grade);
    setWizStep(genderSplitGrades.includes(grade) ? 'gender' : 'info');
  };

  const unpickStageBook = () => {
    setPickedGrade(null);
    setPickedGender(null);
    setWizStep('grade');
    setWizErr({});
  };

  const passwordStrength = useMemo(() => {
    const p = wizPass;
    let s = 0;
    if (p.length >= 6) s++;
    if (p.length >= 10) s++;
    if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
    if (/\d/.test(p)) s++;
    if (/[^A-Za-z0-9]/.test(p)) s++;
    return !p ? 0 : s <= 1 ? 1 : s === 2 ? 2 : s === 3 ? 3 : 4;
  }, [wizPass]);

  const handleGoogleClick = async () => {
    if (googleBusy) return;
    setGoogleBusy(true);
    setLoginErr('');
    try {
      await onGoogleAuth();
    } catch (err: unknown) {
      const msg = friendlyAuthError(err, 'تسجيل الدخول باستخدام Google غير مفعّل حالياً.');
      setLoginErr(msg);
      showToast(msg);
      setGoogleBusy(false);
    }
  };

  const validateWizard = () => {
    const errs: Record<string, string> = {};
    const nm = wizName.trim().replace(/\s+/g, ' ');
    if (!nm || nm.length < 3) errs.name = 'اكتب اسمك الكامل (3 أحرف على الأقل)';
    else if (isReservedName(nm)) errs.name = 'لا يُسمح باستخدام ألقاب الإدارة أو المعلم في اسم الطالب. اكتب اسمك الشخصي الحقيقي.';
    const em = wizEmail.trim().toLowerCase();
    const m = /^[^\s@]{1,64}@([^\s@.]+(?:\.[^\s@.]+)+)$/.exec(em);
    if (!em) errs.mail = 'اكتب بريدك الإلكتروني';
    else if (!m) errs.mail = 'صيغة البريد الإلكتروني غير صحيحة';
    else if (isReservedEmail(em)) errs.mail = 'هذا البريد محجوز لإدارة المنصة ولا يُسمح بالتسجيل به. استخدم بريدك الشخصي.';
    else if (!MAIL_OK.includes(m[1])) errs.mail = 'يُقبل بريد Gmail أو Hotmail أو Outlook فقط';
    if (!wizPass || wizPass.length < 6) errs.pass = 'كلمة المرور يجب ألا تقل عن 6 أحرف';
    if (!wizSchool.trim()) errs.school = 'اختر مدرستك';
    setWizErr(errs);
    return Object.keys(errs).length === 0;
  };

  const submitWizard = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (wizBusy || !pickedGrade) return;
    if (!validateWizard()) return;
    setWizBusy(true);
    try {
      await onRegister({
        fullName: wizName.trim().replace(/\s+/g, ' '),
        email: wizEmail.trim().toLowerCase(),
        password: wizPass,
        school: wizSchool.trim(),
        grade: pickedGrade,
        gender: pickedGender ?? 'طالب',
        curriculum: wizCurriculum,
      });
      setWizStep('done');
    } catch (err: unknown) {
      const msg = friendlyAuthError(err, 'تعذّر إنشاء الحساب الآن، حاول مرة أخرى');
      setWizErr((prev) => ({ ...prev, mail: msg }));
    } finally {
      setWizBusy(false);
    }
  };

  const submitLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (loginBusy) return;
    const em = loginEmail.trim().toLowerCase();
    if (!em || !loginPass) {
      setLoginErr('اكتب البريد الإلكتروني وكلمة المرور');
      return;
    }
    setLoginErr('');
    setLoginBusy(true);
    try {
      await onLogin(em, loginPass);
      setLoginOpen(false);
      onAuthSuccess();
    } catch (err: unknown) {
      setLoginErr(friendlyAuthError(err, 'تعذّر تسجيل الدخول. راجع البيانات وحاول مرة أخرى.'));
    } finally {
      setLoginBusy(false);
    }
  };

  const handleForgot = async () => {
    const em = loginEmail.trim();
    if (!em) {
      setForgotMsg('اكتب بريدك الإلكتروني أولاً.');
      return;
    }
    try {
      const msg = await onForgotPassword(em);
      setForgotMsg(msg);
    } catch {
      setForgotMsg('تعذر إرسال رسالة الاستعادة الآن.');
    }
  };

  const mailDomain = (wizEmail.split('@')[1] || '').toLowerCase();

  return (
    <div className="sn-root">
      {/* ============ GATE: first screen, choose curriculum ============ */}
      {showGate && (
        <div className={`gate ${gateLeaving ? 'leave' : ''}`} id="gate" role="dialog" aria-modal="true" aria-label="اختر المنهج">
          <div className="g-bg" />
          <div className="g-veil" />
          <div className="g-rays" />
          <div className="sparks">
            {gateSparks.map((s) => (
              <i key={s.key} className="sk" style={{ '--x': s.x, '--y': s.y, '--s': s.s, '--d': s.d, '--l': s.l } as React.CSSProperties} />
            ))}
          </div>
          <button className="g-skip" type="button" onClick={handleSkipGate}>
            تخطّي
          </button>
          <div className="g-card">
            <img className="g-logo" src="/images/logo.webp" alt="شعار أرض اللغة" width="120" height="120" />
            <h2 className="g-title">
              <span>أرض</span>
              <span>اللغة</span>
            </h2>
            <p className="g-sub">اضغط على أيقونة منهجك</p>
            <div className={`g-pill ${gatePressed ? 'chosen' : ''}`}>
              <button
                type="button"
                className={`g-half ${gatePressed === 'pal' ? 'pressed' : ''}`}
                onClick={() => handleGatePick('pal')}
                aria-label="المنهج الفلسطيني"
              >
                <span className="g-ring">
                  <img src="/images/ico-palestine.webp" alt="" />
                </span>
                <span className="g-name">المنهج الفلسطيني</span>
              </button>
              <i className="g-mid" />
              <button
                type="button"
                className={`g-half ${gatePressed === 'gulf' ? 'pressed' : ''}`}
                onClick={() => handleGatePick('gulf')}
                aria-label="المنهج الخليجي"
              >
                <span className="g-ring">
                  <img src="/images/ico-gulf.webp" alt="" />
                </span>
                <span className="g-name">المنهج الخليجي</span>
              </button>
            </div>
            <div className="g-acc">
              <span>لديك حساب بالفعل؟</span>
              <button type="button" className="g-login" onClick={() => setLoginOpen(true)} data-testid="button-gate-login">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h10" transform="translate(24 0) scale(-1 1)" />
                </svg>
                تسجيل الدخول
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============ STAGE: Palestinian curriculum ============ */}
      <div
        className={`stage ${activeStage === 'pal' ? 'on' : ''} ${stageOut ? 'out' : ''} ${palReady ? 'ready' : ''} ${pickedGrade ? 'picked' : ''}`}
        id="st-pal"
        aria-hidden={activeStage !== 'pal'}
      >
        <div className="pal-flag">
          <canvas ref={palCanvasRef} />
        </div>
        <div className="st-veil" />
        <div className="keff" />
        <div className="sparks">
          {palSparks.map((s) => (
            <i key={s.key} className="sk" style={{ '--x': s.x, '--y': s.y, '--s': s.s, '--d': s.d, '--l': s.l } as React.CSSProperties} />
          ))}
        </div>
        <div className="st-flash" />
        <div className="st-inner">
          <div className="st-eye">اللغة العربية</div>
          <h2 className="st-h">
            <span>المنهج</span>
            <span>الفلسطيني</span>
          </h2>
          <div className="st-pickhint">
            <b>▼</b>اضغط على كتابك لتبدأ
          </div>
          <div className="st-row">
            <div className="shelf" role="radiogroup" aria-label="اختر كتابك">
              {shelfBooks.map((b, i) => {
                const isSelected = pickedGrade === b.grade;
                const isOther = pickedGrade !== null && !isSelected;
                return (
                  <figure
                    key={b.id || b.grade}
                    className={`bk3d ${isSelected ? 'sel' : ''} ${isOther ? 'out gone' : ''}`}
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={0}
                    style={{ '--i': i } as React.CSSProperties}
                    onClick={() => pickStageBook(b.grade)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        pickStageBook(b.grade);
                      }
                    }}
                  >
                    <div className="cov">
                      <img src={b.coverUrl} alt={`غلاف كتاب اللغة العربية، ${b.grade}`} />
                    </div>
                    <figcaption>{b.grade}</figcaption>
                  </figure>
                );
              })}
            </div>

            <div className={`wp ${wizStep === 'done' ? 'fin' : ''}`} role="group" aria-label="إنشاء حساب">
              <div className="keff" />
              <div className="wz-steps" aria-hidden="true">
                <div className={`wz-g ${pickedGrade ? 'done' : 'act'}`}>
                  <div className="wz-s">
                    <i className="wz-n">1</i>
                    <span>الكتاب</span>
                  </div>
                </div>
                <div className={`wz-g ${!needsGender ? 'off' : wizStep === 'gender' ? 'act' : wizStep === 'info' || wizStep === 'done' ? 'done' : ''}`}>
                  <b className={`wz-ln ${pickedGrade ? 'fill' : ''}`} />
                  <div className="wz-s">
                    <i className="wz-n">2</i>
                    <span>طالب أو طالبة</span>
                  </div>
                </div>
                <div className={`wz-g ${wizStep === 'info' ? 'act' : wizStep === 'done' ? 'done' : ''}`}>
                  <b className={`wz-ln ${wizStep === 'info' || wizStep === 'done' ? 'fill' : ''}`} />
                  <div className="wz-s">
                    <i className="wz-n">{needsGender ? 3 : 2}</i>
                    <span>بياناتك</span>
                  </div>
                </div>
              </div>

              <div className="wz-body">
                {wizStep === 'gender' && (
                  <div className="wz-step show in-f">
                    <div className="wz-t">
                      <h3>
                        هل أنت طالب أم طالبة؟<span className="wz-opt">اختياري</span>
                      </h3>
                      <p>يساعدنا هذا على تخصيص تجربتك، ويمكنك تخطّيه</p>
                    </div>
                    <div className="wz-gend" role="radiogroup" aria-label="طالب أو طالبة">
                      <button
                        type="button"
                        className={`wz-gd ${pickedGender === 'طالب' ? 'sel' : ''}`}
                        role="radio"
                        aria-checked={pickedGender === 'طالب'}
                        style={{ '--i': 0 } as React.CSSProperties}
                        onClick={() => setPickedGender(pickedGender === 'طالب' ? null : 'طالب')}
                      >
                        <i className="wz-ck">✓</i>
                        <svg viewBox="0 0 120 120" aria-hidden="true">
                          <defs>
                            <clipPath id="cpM">
                              <circle cx="60" cy="60" r="58" />
                            </clipPath>
                          </defs>
                          <g clipPath="url(#cpM)">
                            <rect width="120" height="120" fill="#bdeaf3" />
                            <circle cx="96" cy="20" r="26" fill="#e0f7fb" />
                            <path d="M10 124c0-30 20-42 50-42s50 12 50 42z" fill="#0E7490" />
                            <path d="M47 82l13 15 13-15z" fill="#fff" />
                            <rect x="53" y="68" width="14" height="16" rx="5" fill="#e0a877" />
                            <circle cx="38.5" cy="56" r="4.5" fill="#f3c99b" />
                            <circle cx="81.5" cy="56" r="4.5" fill="#f3c99b" />
                            <circle cx="60" cy="54" r="22" fill="#f3c99b" />
                            <path d="M38 53c0-19 10-27 22-27s22 8 22 27c-4-10-12-14-22-14s-18 4-22 14z" fill="#2b1b12" />
                            <g className="eye">
                              <circle cx="51" cy="58" r="2.8" fill="#2b1b12" />
                              <circle cx="69" cy="58" r="2.8" fill="#2b1b12" />
                            </g>
                            <path d="M52 66q8 7 16 0" stroke="#8a4524" strokeWidth="2.6" fill="none" strokeLinecap="round" />
                            <path d="M42 38v10c0 7 36 7 36 0V38l-18 8z" fill="#22303c" />
                            <path d="M20 33l40-17 40 17-40 17z" fill="#16202a" />
                            <path d="M96 35v15" stroke="#EAB308" strokeWidth="2.6" />
                            <circle cx="96" cy="52" r="3.6" fill="#EAB308" />
                          </g>
                        </svg>
                        <span>طالب</span>
                      </button>
                      <button
                        type="button"
                        className={`wz-gd ${pickedGender === 'طالبة' ? 'sel' : ''}`}
                        role="radio"
                        aria-checked={pickedGender === 'طالبة'}
                        style={{ '--i': 1 } as React.CSSProperties}
                        onClick={() => setPickedGender(pickedGender === 'طالبة' ? null : 'طالبة')}
                      >
                        <i className="wz-ck">✓</i>
                        <svg viewBox="0 0 120 120" aria-hidden="true">
                          <defs>
                            <clipPath id="cpF">
                              <circle cx="60" cy="60" r="58" />
                            </clipPath>
                          </defs>
                          <g clipPath="url(#cpF)">
                            <rect width="120" height="120" fill="#fde9b0" />
                            <circle cx="24" cy="20" r="26" fill="#fff4d0" />
                            <path d="M32 56c0-26 12-36 28-36s28 10 28 36c0 22 6 34-2 46H34c-8-12-2-24-2-46z" fill="#4a2a1a" />
                            <path d="M10 124c0-30 20-42 50-42s50 12 50 42z" fill="#d99a0b" />
                            <path d="M47 82l13 15 13-15z" fill="#fff" />
                            <rect x="53" y="68" width="14" height="16" rx="5" fill="#e0a877" />
                            <circle cx="60" cy="54" r="22" fill="#f3c99b" />
                            <path d="M37 52c3-17 13-23 23-23s20 6 23 23c-10-5-16-12-23-12s-13 7-23 12z" fill="#4a2a1a" />
                            <g className="eye">
                              <circle cx="51" cy="58" r="2.8" fill="#2b1b12" />
                              <circle cx="69" cy="58" r="2.8" fill="#2b1b12" />
                              <path d="M47.5 55.5l-2.5-2M72.5 55.5l2.5-2" stroke="#2b1b12" strokeWidth="1.8" strokeLinecap="round" />
                            </g>
                            <circle cx="45" cy="64" r="4" fill="#f08a8a" opacity=".45" />
                            <circle cx="75" cy="64" r="4" fill="#f08a8a" opacity=".45" />
                            <path d="M52 66q8 7 16 0" stroke="#8a4524" strokeWidth="2.6" fill="none" strokeLinecap="round" />
                            <path d="M42 38v10c0 7 36 7 36 0V38l-18 8z" fill="#22303c" />
                            <path d="M20 33l40-17 40 17-40 17z" fill="#16202a" />
                            <path d="M96 35v15" stroke="#EAB308" strokeWidth="2.6" />
                            <circle cx="96" cy="52" r="3.6" fill="#EAB308" />
                          </g>
                        </svg>
                        <span>طالبة</span>
                      </button>
                    </div>
                  </div>
                )}

                {wizStep === 'info' && (
                  <div className="wz-step show in-f">
                    <div className="wz-t">
                      <h3>أنشئ حسابك</h3>
                      <p>خطوة أخيرة وتبدأ رحلتك مع العربية</p>
                    </div>
                    <div className="wz-g0">
                      <button type="button" className={`gbtn ${googleBusy ? 'ld' : ''}`} onClick={handleGoogleClick}>
                        <GoogleSvg />
                        <span>إنشاء حساب من جوجل</span>
                      </button>
                      <div className="or">أو بالبريد الإلكتروني</div>
                    </div>
                    <form className="wz-form" onSubmit={submitWizard} noValidate>
                      <div className={`wz-f ${wizErr.name ? 'bad' : wizName.trim().length >= 3 && !isReservedName(wizName) ? 'ok' : ''}`} style={{ '--i': 0 } as React.CSSProperties}>
                        <label htmlFor="f-name">الاسم الكامل (اسم المستخدم)</label>
                        <div className="wz-w">
                          <span className="ic">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <circle cx="12" cy="8" r="4" />
                              <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" />
                            </svg>
                          </span>
                          <input
                            id="f-name"
                            type="text"
                            placeholder="مثال: أحمد محمد الأسطل"
                            value={wizName}
                            onChange={(e) => {
                              const v = e.target.value;
                              setWizName(v);
                              setWizErr((p) => ({
                                ...p,
                                name: isReservedName(v) ? 'لا يُسمح باستخدام ألقاب الإدارة أو المعلم في اسم الطالب.' : '',
                              }));
                            }}
                          />
                          <span className="st" aria-hidden="true" />
                        </div>
                        <span className="wz-e" role="alert">
                          {wizErr.name}
                        </span>
                      </div>

                      <div className={`wz-f ${wizErr.mail ? 'bad' : MAIL_OK.includes(mailDomain) && !isReservedEmail(wizEmail) ? 'ok' : ''}`} style={{ '--i': 1 } as React.CSSProperties}>
                        <label htmlFor="f-mail">البريد الإلكتروني</label>
                        <div className="wz-w">
                          <span className="ic">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <rect x="3" y="5" width="18" height="14" rx="3" />
                              <path d="M3.5 7.5l8.5 6 8.5-6" />
                            </svg>
                          </span>
                          <input
                            id="f-mail"
                            type="email"
                            dir="ltr"
                            style={{ textAlign: 'right' }}
                            placeholder="name@gmail.com"
                            value={wizEmail}
                            onChange={(e) => {
                              const v = e.target.value;
                              setWizEmail(v);
                              setWizErr((p) => ({
                                ...p,
                                mail: isReservedEmail(v) ? 'هذا البريد محجوز لإدارة المنصة ولا يُسمح بالتسجيل به.' : '',
                              }));
                            }}
                          />
                          <span className="st" aria-hidden="true" />
                        </div>
                        <span className="wz-e" role="alert">
                          {wizErr.mail}
                        </span>
                        <div className="wz-m">
                          {MAIL_NAME[mailDomain] ? `✓ بريد ${MAIL_NAME[mailDomain]} مقبول` : 'بريد Gmail أو Hotmail أو Outlook فقط'}
                        </div>
                        <div className="wz-dom">
                          {['gmail.com', 'hotmail.com', 'outlook.com'].map((d) => (
                            <button
                              key={d}
                              type="button"
                              className={mailDomain === d ? 'on' : ''}
                              onClick={() => {
                                const local = wizEmail.split('@')[0];
                                setWizEmail(`${local}@${d}`);
                                setWizErr((p) => ({ ...p, mail: '' }));
                              }}
                            >
                              @{d}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className={`wz-f ${wizErr.pass ? 'bad' : wizPass.length >= 6 ? 'ok' : ''}`} style={{ '--i': 2 } as React.CSSProperties}>
                        <label htmlFor="f-pass">كلمة المرور</label>
                        <div className="wz-w">
                          <span className="ic">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <rect x="4" y="10" width="16" height="11" rx="3" />
                              <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                            </svg>
                          </span>
                          <input
                            id="f-pass"
                            type={wizShowPass ? 'text' : 'password'}
                            dir="ltr"
                            style={{ textAlign: 'right' }}
                            placeholder="6 أحرف على الأقل"
                            value={wizPass}
                            onChange={(e) => {
                              setWizPass(e.target.value);
                              setWizErr((p) => ({ ...p, pass: '' }));
                            }}
                          />
                          <button
                            className={`tg ${wizShowPass ? 'show' : ''}`}
                            type="button"
                            aria-label="إظهار كلمة المرور"
                            onClick={() => setWizShowPass((s) => !s)}
                          >
                            {wizShowPass ? '🙈' : '👁'}
                          </button>
                        </div>
                        <span className="wz-e" role="alert">
                          {wizErr.pass}
                        </span>
                        <div className="wz-pw" data-l={passwordStrength}>
                          <i />
                          <i />
                          <i />
                          <i />
                        </div>
                        <div className="wz-pwl">{['', 'ضعيفة', 'متوسطة', 'جيدة', 'قوية'][passwordStrength]}</div>
                      </div>

                      <div className="wz-f ok" style={{ '--i': 3 } as React.CSSProperties}>
                        <label>المنهج الدراسي</label>
                        <div className="wz-dom" style={{ marginTop: 4 }}>
                          {(['المنهج الفلسطيني', 'المنهج الخليجي'] as const).map((c) => (
                            <button
                              key={c}
                              type="button"
                              className={wizCurriculum === c ? 'on' : ''}
                              onClick={() => setWizCurriculum(c)}
                            >
                              {c === 'المنهج الخليجي' ? '🌴 المنهج الخليجي' : '🇵🇸 المنهج الفلسطيني'}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className={`wz-f ${wizErr.school ? 'bad' : wizSchool ? 'ok' : ''}`} style={{ '--i': 4 } as React.CSSProperties}>
                        <label htmlFor="f-school">المدرسة</label>
                        <div className="wz-w">
                          <span className="ic">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M3 10l9-6 9 6" />
                              <path d="M5 10v9M19 10v9M9 19v-5h6v5M3 19h18" />
                            </svg>
                          </span>
                          <select
                            id="f-school"
                            value={wizSchool}
                            onChange={(e) => {
                              setWizSchool(e.target.value);
                              setWizErr((p) => ({ ...p, school: '' }));
                            }}
                          >
                            {schoolNames.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                        <span className="wz-e" role="alert">
                          {wizErr.school}
                        </span>
                      </div>
                      <button type="submit" hidden />
                    </form>
                  </div>
                )}

                {wizStep === 'done' && (
                  <div className="wz-step show in-f">
                    <div className="wz-done">
                      <svg className="wz-ok" viewBox="0 0 120 120" aria-hidden="true">
                        <circle cx="60" cy="60" r="54" />
                        <path d="M36 62l16 16 32-34" />
                      </svg>
                      <div className="wz-t">
                        <h3>أهلاً بك يا {wizName.trim().split(' ')[0]}!</h3>
                        <p>تم إنشاء حسابك بنجاح، رحلتك مع العربية تبدأ الآن</p>
                      </div>
                      <div className="wz-sum">
                        {pickedGrade && <i>{pickedGrade}</i>}
                        {pickedGender && <i>{pickedGender}</i>}
                        {wizSchool && <i>{wizSchool}</i>}
                      </div>
                      <button type="button" className="wz-b nx wz-go" onClick={onAuthSuccess}>
                        <span>ابدأ التعلّم</span>
                        <b className="ar">←</b>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="wz-foot">
                <button
                  type="button"
                  className={`wz-b bk ${wizStep === 'done' ? 'hid' : ''}`}
                  onClick={() => {
                    if (wizStep === 'info' && needsGender) setWizStep('gender');
                    else unpickStageBook();
                  }}
                >
                  <b className="ar">→</b>
                  <span>{wizStep === 'info' && needsGender ? 'رجوع' : 'تغيير الكتاب'}</span>
                </button>
                <button
                  type="button"
                  className={`wz-b sk ${wizStep !== 'gender' ? 'hid' : ''}`}
                  onClick={() => {
                    setPickedGender(null);
                    setWizStep('info');
                  }}
                >
                  تخطّي
                </button>
                <button
                  type="button"
                  className={`wz-b nx ${wizBusy ? 'load' : ''}`}
                  onClick={() => {
                    if (wizStep === 'gender') setWizStep('info');
                    else if (wizStep === 'info') void submitWizard();
                  }}
                >
                  <span>{wizStep === 'info' ? 'إنشاء الحساب' : 'التالي'}</span>
                  <b className="ar">←</b>
                  <i className="sp" />
                </button>
              </div>
            </div>
          </div>
        </div>
        <div className="tat" />
        <button className="skip" type="button" onClick={endStage}>
          تخطّي
        </button>
      </div>

      {/* ============ STAGE: Gulf curriculum ============ */}
      <div className={`stage ${activeStage === 'gulf' ? 'on' : ''} ${stageOut ? 'out' : ''}`} id="st-gulf" aria-hidden={activeStage !== 'gulf'}>
        <div className="gulf-sky" />
        <div className="gulf-stars">
          {gulfStars.map((st) => (
            <i key={st.key} className="star" style={{ '--x': st.x, '--y': st.y, '--d': st.d, width: st.size, height: st.size } as React.CSSProperties} />
          ))}
        </div>
        <div className="sun" />
        <svg className="city" viewBox="0 0 1600 500" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
          <defs>
            <pattern id="win" width="11" height="15" patternUnits="userSpaceOnUse">
              <rect x="3" y="4" width="3" height="5" fill="#ffd36a" />
            </pattern>
          </defs>
          <g fill="#6a4a93" opacity=".55">
            {skyline.far.map((b, i) => (
              <g key={i} className="b" style={{ '--d': b.d } as React.CSSProperties}>
                <rect x={b.x} y={b.y} width={b.w} height={b.h} />
              </g>
            ))}
          </g>
          <g fill="#0c1536">
            {skyline.near.map((b, i) => (
              <g key={i} className="b" style={{ '--d': b.d } as React.CSSProperties}>
                <rect x={b.x} y={b.y} width={b.w} height={b.h} />
                <rect className="wn" x={b.x} y={b.y} width={b.w} height={b.h} fill="url(#win)" />
              </g>
            ))}
          </g>
          <rect x="0" y="494" width="1600" height="6" fill="#0a1230" />
        </svg>
        <div className="gulf-ground" />
        <div className="gulf-top">
          <img className="st-ico" src="/images/ico-gulf.webp" alt="" />
          <div className="st-eye">اللغة العربية</div>
          <h2 className="st-h">
            <span>المنهج</span>
            <span>الخليجي</span>
          </h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center', marginTop: 14 }}>
            <button
              type="button"
              onClick={() => {
                setWizCurriculum('المنهج الخليجي');
                runStage('pal');
              }}
              style={{
                padding: '12px 24px',
                borderRadius: 16,
                border: '1px solid rgba(255,211,106,.55)',
                background: 'linear-gradient(135deg, #d7b65e, #f4c323)',
                color: '#1b1b1b',
                fontWeight: 800,
                fontSize: 15,
                cursor: 'pointer',
                boxShadow: '0 10px 26px rgba(0,0,0,.35)',
              }}
              data-testid="button-gulf-register"
            >
              ✦ ابدأ التسجيل في المنهج الخليجي ✦
            </button>
          </div>
        </div>
        <div className="poles">
          {GULF_FLAGS.map(([key, name], i) => (
            <div key={key} className="pole" style={{ '--i': i } as React.CSSProperties}>
              <i className="rod" />
              <canvas
                ref={(el) => {
                  gulfCanvasRefs.current[key] = el;
                }}
              />
              <span className="pname">{name}</span>
            </div>
          ))}
        </div>
        <button className="skip" type="button" onClick={endStage}>
          تخطّي
        </button>
      </div>

      {/* ============ HEADER ============ */}
      <header className="top">
        <div className="wrap bar">
          <a className="brand" href="#top">
            <img src="/images/logo.webp" alt="شعار أرض اللغة" width="44" height="44" />
            {platformName}
          </a>
          <nav>
            <a href="#books">الكتب التعليمية</a>
            <a href="#curricula">المناهج</a>
            <a href="#feats">المميزات</a>
            <a href="#faq">الأسئلة الشائعة</a>
            <a href="#about">عن المنصة</a>
          </nav>
          <div className="auth">
            <button type="button" className="btn soft" onClick={() => setLoginOpen(true)} data-testid="button-header-login">
              تسجيل الدخول
            </button>
            <button type="button" className="btn pri" onClick={() => runStage('pal')} data-testid="button-header-register">
              ابدأ التعلّم
            </button>
          </div>
        </div>
      </header>

      {/* ============ MAIN ============ */}
      <main id="top">
        {/* HERO */}
        <div className="hero">
          <div className="scene" role="img" aria-label="المعلم والطلاب في الصف">
            <div className="bg" />
            <div className="rays" />
            <div className="lg" style={{ left: '16.6%', top: '20%' }} />
            <div className="lg r" style={{ left: '83.4%', top: '20%' }} />
            <div className="floor" />
            <div className="sheen" />
            <i className="fl" style={{ left: '8%', top: '58%', '--d': '7s', '--l': '-1s' } as React.CSSProperties} />
            <i className="fl" style={{ left: '27%', top: '40%', '--d': '8s', '--l': '-3s' } as React.CSSProperties} />
            <i className="fl" style={{ left: '40%', top: '60%', '--d': '6.5s', '--l': '-5s' } as React.CSSProperties} />
            <i className="fl" style={{ left: '61%', top: '55%', '--d': '7.5s', '--l': '-2s' } as React.CSSProperties} />
            <i className="fl" style={{ left: '72%', top: '30%', '--d': '6s', '--l': '-4s' } as React.CSSProperties} />
            <i className="fl" style={{ left: '91%', top: '52%', '--d': '8s', '--l': '-6s' } as React.CSSProperties} />
          </div>
          <div className="arch">
            <span className="tag">منصة عربية للتعلّم من قلب فلسطين</span>
            <h1>
              {platformName}
              <span>تقرّبك من العربية</span>
            </h1>
            <p>{tagline || `تعلّم النحو والبلاغة والقراءة مع المعلم ${teacherName}، بدروس واضحة وواجبات واختبارات تفاعلية.`}</p>
            <div className="hpick" role="group" aria-label="اختر منهجك">
              <button
                type="button"
                className={`hp-b ${cur === 'pal' ? 'on' : ''}`}
                aria-pressed={cur === 'pal'}
                onClick={() => {
                  if (cur === 'pal') goBooks();
                  else runStage('pal');
                }}
              >
                <img src="/images/ico-palestine.webp" alt="" />
                <span>المنهج الفلسطيني</span>
              </button>
              <button
                type="button"
                className={`hp-b ${cur === 'gulf' ? 'on' : ''}`}
                aria-pressed={cur === 'gulf'}
                onClick={() => {
                  if (cur === 'gulf') goBooks();
                  else runStage('gulf');
                }}
              >
                <img src="/images/ico-gulf.webp" alt="" />
                <span>المنهج الخليجي</span>
              </button>
            </div>
            <div className="cta">
              <button type="button" className="btn gold" onClick={() => runStage('pal')} data-testid="button-hero-register">
                ابدأ رحلتك
              </button>
              <a className="btn out" href="#books" data-testid="link-hero-books">
                تصفّح الكتب
              </a>
            </div>
          </div>
        </div>

        {/* BOOKS ("كتب ترافقك في كل خطوة") */}
        <section id="books" className="lat">
          <div className="wrap">
            {cur === 'pal' ? (
              <div className="sn-books-split">
                <div className="sn-books-info">
                  <div className="sn-eyebrow">كتب ترافقك في كل خطوة</div>
                  <h2>
                    كتب واضحة،
                    <br />
                    تستحق أن تُفتح كل يوم.
                  </h2>
                  <p className="sn-desc">
                    سلسلة اللغة العربية للصفوف من السابع إلى الحادي عشر (أدبي وعلمي) في {semester}، مرتبة لتقرأ وتفهم وتطبّق بثقة — ويمكنك تحميل كل كتاب بنسخته الرقمية.
                  </p>
                  <div className="sn-books-badge" data-testid="badge-books-semester">
                    <BookOpen size={15} /> كتب {semester} المعتمدة
                  </div>
                  <div>
                    <button
                      type="button"
                      className="sn-books-cta"
                      style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0 }}
                      onClick={() => runStage('pal')}
                      data-testid="link-books-register"
                    >
                      ابدأ مع كتبك <ArrowLeft size={17} />
                    </button>
                  </div>
                  <div className="sn-books-stats">
                    <div className="sn-stat-card">
                      <BookOpen size={18} />
                      <strong>{arNum(shelfBooks.length)}</strong>
                      <span>كتب معتمدة</span>
                    </div>
                    <div className="sn-stat-card">
                      <Layers size={18} />
                      <strong>{arNum(2)}</strong>
                      <span>فصلان دراسيان</span>
                    </div>
                    <div className="sn-stat-card">
                      <Download size={18} />
                      <strong>PDF</strong>
                      <span>نسخة رقمية</span>
                    </div>
                  </div>
                </div>
                <BookShelf items={shelfBooks} />
              </div>
            ) : (
              <div className="books">
                <div className="soon">
                  <img src="/images/ico-gulf.webp" alt="" />
                  <h3>كتب المنهج الخليجي قريباً</h3>
                  <p>نجهّز كتب المنهج الخليجي بنفس الجودة، وسنعلن عنها هنا فور جاهزيتها.</p>
                  <button className="btn gold" type="button" onClick={() => setCur('pal')}>
                    تصفّح المنهج الفلسطيني
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* FEATURES */}
        <section id="feats" style={{ background: 'var(--surface)' }}>
          <div className="wrap">
            <div className="head">
              <h2>كل درس يقرّبك من صوتك العربي</h2>
            </div>
            <div className="feats">
              <div className="feat">
                <i>📚</i>
                <h3>تعلّم على مهل</h3>
                <p>وحدات قصيرة ومركّزة تناسب يومك، وتحافظ على فضولك.</p>
              </div>
              <div className="feat">
                <i>🎯</i>
                <h3>اعرف تقدّمك</h3>
                <p>شاهد ما أنجزته وما ينتظرك، فتتحول الخطوات الصغيرة إلى إنجاز ملموس.</p>
              </div>
              <div className="feat">
                <i>🏅</i>
                <h3>احتفل بالنمو</h3>
                <p>تقييمات هادئة وشهادات تعكس رحلة حقيقية، لا مجرد أرقام عابرة.</p>
              </div>
            </div>
          </div>
        </section>

        {/* ABOUT / RICH SEO CONTENT */}
        <section id="about-site" className="lat sn-rich">
          <div className="wrap">
            <div className="head">
              <span className="sn-eyebrow2">منصة أرض اللغة | Dalilek</span>
              <h2>موقع لتعليم اللغة العربية أونلاين لجميع المراحل</h2>
            </div>
            <div className="sn-about-grid">
              <div className="sn-about-text">
                <p>
                  <strong>أرض اللغة</strong> منصة عربية متكاملة لتعليم اللغة العربية والقرآن الكريم عن بُعد،
                  بإشراف المعلم <strong>{teacherName}</strong>. انطلقت من فلسطين لتصل إلى كل طالب عربي
                  في السعودية والأردن والإمارات والكويت وقطر والبحرين وسلطنة عُمان ومصر والعالم.
                </p>
                <p>
                  تجمع المنصة بين المنهج المدرسي الرسمي والشرح التفاعلي المبسّط: كتب اللغة العربية للمنهاج
                  الفلسطيني للصفوف من السابع حتى الحادي عشر بنسخة PDF، ووحدات تعليمية في النحو والصرف
                  والبلاغة والإملاء والأدب والنصوص، وواجبات واختبارات إلكترونية تُصحَّح فوراً، وشهادة إنجاز
                  تحفّز الطالب على الاستمرار.
                </p>
                <p>
                  سواء كنت تبحث عن <strong>موقع لتعليم اللغة العربية</strong> لابنك في المرحلة الإعدادية،
                  أو طالب ثانوية يراجع قواعد الإعراب والبلاغة قبل الامتحان، أو ولي أمر في الخليج يريد
                  تأسيساً قوياً باللغة العربية، ستجد في أرض اللغة مساراً واضحاً يبدأ من مستواك.
                </p>
              </div>
              <ul className="sn-about-list">
                <li>دروس قصيرة ومرتّبة تناسب الوقت المحدود</li>
                <li>شرح النحو والبلاغة بأمثلة من القرآن والشعر</li>
                <li>كتب مدرسية رقمية قابلة للقراءة والتحميل</li>
                <li>اختبارات وواجبات بتصحيح فوري ومتابعة تقدّم</li>
                <li>واجهة عربية أنيقة تعمل على الجوال واللمس</li>
              </ul>
            </div>
          </div>
        </section>

        {/* CURRICULA & GUIDES */}
        <section id="curricula" className="sn-rich alt">
          <div className="wrap">
            <div className="head">
              <h2>مناهج ومسارات تعليم العربية في فلسطين والسعودية والأردن والخليج</h2>
            </div>
            <p className="sn-section-lead">
              اختر المسار الذي يناسبك: منهج فلسطيني بكتبه المعتمدة، أو مسارات خليجية وتأسيسية لطلاب
              السعودية والإمارات والكويت وقطر والبحرين وعُمان، إضافة إلى أدلة تعليمية متخصصة في النحو
              والبلاغة والإملاء.
            </p>
            <div className="sn-region-grid">
              <a className="sn-region-card" href="/learn-arabic.html">
                <span className="sn-r-ico" aria-hidden="true">🌍</span>
                <h3>موقع لتعليم اللغة العربية أونلاين</h3>
                <p>دليل شامل للمنصة: الدروس التفاعلية، الكتب، الاختبارات، ونصائح للتعلّم عن بُعد بفعالية.</p>
                <span className="sn-r-more">اقرأ الدليل ←</span>
              </a>
              <a className="sn-region-card" href="/arabic-palestine.html">
                <span className="sn-r-ico" aria-hidden="true">🕌</span>
                <h3>المنهج الفلسطيني</h3>
                <p>اللغة العربية والقرآن الكريم للصفوف السابع حتى الحادي عشر (أدبي وعلمي) بكتب PDF واختبارات.</p>
                <span className="sn-r-more">تفاصيل المنهج ←</span>
              </a>
              <a className="sn-region-card" href="/arabic-saudi.html">
                <span className="sn-r-ico" aria-hidden="true">🕋</span>
                <h3>تعليم العربية في السعودية</h3>
                <p>دروس لغة عربية أونلاين لطلاب السعودية: نحو وبلاغة وإملاء وقراءة وتعبير للمتوسط والثانوي.</p>
                <span className="sn-r-more">تفاصيل المسار ←</span>
              </a>
              <a className="sn-region-card" href="/arabic-jordan.html">
                <span className="sn-r-ico" aria-hidden="true">🏛️</span>
                <h3>تعليم العربية في الأردن</h3>
                <p>تأسيس قوي ومراجعة للنحو والبلاغة والنصوص والإملاء لطلاب الأردن في المرحلة المدرسية.</p>
                <span className="sn-r-more">تفاصيل المسار ←</span>
              </a>
              <a className="sn-region-card" href="/arabic-gulf.html">
                <span className="sn-r-ico" aria-hidden="true">🕌</span>
                <h3>تعليم العربية في الخليج</h3>
                <p>مسار موحّد لطلاب السعودية والإمارات والكويت وقطر والبحرين وعُمان: المنهج الخليجي والتأسيس.</p>
                <span className="sn-r-more">تفاصيل المسار ←</span>
              </a>
              <a className="sn-region-card" href="/arabic-grammar.html">
                <span className="sn-r-ico" aria-hidden="true">📘</span>
                <h3>النحو والبلاغة والإملاء</h3>
                <p>دروس مبسّطة في الإعراب والتشبيه والاستعارة والكناية والهمزات وعلامات الترقيم مع تدريبات.</p>
                <span className="sn-r-more">تعلّم المهارات ←</span>
              </a>
            </div>
          </div>
        </section>

        {/* SKILLS */}
        <section id="skills" className="sn-rich">
          <div className="wrap">
            <div className="head">
              <h2>ماذا يتعلّم الطالب في أرض اللغة؟</h2>
            </div>
            <div className="sn-skills-grid">
              <div className="sn-skill">
                <span className="sn-s-ico" aria-hidden="true">🧩</span>
                <h3>النحو والإعراب</h3>
                <p>المرفوعات والمنصوبات والمجرورات، الجمل وأنواعها، والإعراب خطوة بخطوة بأمثلة واضحة.</p>
              </div>
              <div className="sn-skill">
                <span className="sn-s-ico" aria-hidden="true">✍️</span>
                <h3>الصرف والإملاء</h3>
                <p>الهمزات، التاء المربوطة والمفتوحة، الألف اللينة، اللام الشمسية والقمرية، وعلامات الترقيم.</p>
              </div>
              <div className="sn-skill">
                <span className="sn-s-ico" aria-hidden="true">✨</span>
                <h3>البلاغة العربية</h3>
                <p>التشبيه والاستعارة والكناية والمجاز، المحسّنات البديعية، والتحليل البلاغي للنصوص.</p>
              </div>
              <div className="sn-skill">
                <span className="sn-s-ico" aria-hidden="true">📖</span>
                <h3>القراءة والنصوص</h3>
                <p>فهم المقروء، استخراج الأفكار الرئيسة، تحليل النصوص والأسئلة الوزارية والاستيعاب.</p>
              </div>
              <div className="sn-skill">
                <span className="sn-s-ico" aria-hidden="true">📜</span>
                <h3>الأدب والنصوص</h3>
                <p>الأدب في العصور الإسلامية والحديثة، الشعر والنثر، وأعلام الأدب العربي.</p>
              </div>
              <div className="sn-skill">
                <span className="sn-s-ico" aria-hidden="true">🗣️</span>
                <h3>التعبير والكتابة</h3>
                <p>بناء الجملة السليمة، كتابة الفقرة والمقالة والرسالة، وترتيب الأفكار والروابط اللغوية.</p>
              </div>
            </div>
          </div>
        </section>

        {/* HOW IT WORKS */}
        <section id="how" className="sn-rich alt">
          <div className="wrap">
            <div className="head">
              <h2>كيف تبدأ التعلّم في 3 خطوات؟</h2>
            </div>
            <div className="sn-steps">
              <div className="sn-step">
                <b>١</b>
                <h3>اختر منهجك وصفّك</h3>
                <p>حدّد المنهج الفلسطيني أو الخليجي ثم اختر كتابك أو صفّك الدراسي من مكتبة الكتب.</p>
              </div>
              <div className="sn-step">
                <b>٢</b>
                <h3>أنشئ حسابك مجاناً</h3>
                <p>سجّل بالبريد الإلكتروني أو عبر حساب جوجل في أقل من دقيقة وابدأ رحلتك فوراً.</p>
              </div>
              <div className="sn-step">
                <b>٣</b>
                <h3>تعلّم وتابع تقدّمك</h3>
                <p>شاهد الدروس، حمّل الكتب، حلّ الواجبات والاختبارات، وراقب تقدّمك حتى الإنجاز.</p>
              </div>
            </div>
          </div>
        </section>

        {/* CERTIFICATE SPLIT */}
        <section id="cert" className="lat">
          <div className="wrap split">
            <img src="/images/cert-preview.webp" alt="شهادة التميز من منصة أرض اللغة" loading="lazy" />
            <div>
              <h2 style={{ fontSize: 'clamp(1.8rem,4vw,2.6rem)', fontWeight: 900, lineHeight: 1.25, color: 'var(--ink)' }}>
                شهادة تفخر بها بعد كل إنجاز
              </h2>
              <ul>
                <li>اختبارات تفاعلية تقيس فهمك للنحو والبلاغة</li>
                <li>واجبات بمواعيد استحقاق واضحة</li>
                <li>شهادة تميّز عند إكمال وحدات المنهج</li>
              </ul>
              <button type="button" className="btn pri" onClick={() => runStage('pal')}>
                ابدأ التعلّم الآن
              </button>
            </div>
          </div>
        </section>

        {/* STATS (Real DB stats) */}
        <div className="stats" id="about">
          <div className="wrap">
            <StatCounter target={stats?.students ?? 0} label="طالباً" />
            <StatCounter target={stats?.units ?? 0} label="وحدة تعليمية" />
            <StatCounter target={stats?.assignments ?? 0} label="واجباً" />
            <StatCounter target={shelfBooks.length} label="كتب معتمدة" />
          </div>
        </div>

        {/* FAQ */}
        <section id="faq" className="sn-rich alt">
          <div className="wrap">
            <div className="head">
              <h2>الأسئلة الشائعة حول تعليم اللغة العربية أونلاين</h2>
            </div>
            <div className="sn-faq">
              {HOME_FAQ.map((item) => (
                <details key={item.q}>
                  <summary>{item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* FINAL CTA */}
        <section className="final lat">
          <div className="wrap">
            <img src="/images/logo.webp" alt="شعار أرض اللغة" width="96" height="96" loading="lazy" />
            <h2>لغة تنمو بك، وبك تنمو</h2>
            <button type="button" className="btn gold" onClick={() => runStage('pal')}>
              سجّل مجاناً وابدأ
            </button>
          </div>
        </section>
      </main>

      <footer>
        <div className="wrap sn-footer">
          <div className="sn-footer-brand">
            <strong>
              {platformName} — منصة المعلم {teacherName}
            </strong>
            <span>منصة عربية للتعلّم من قلب فلسطين</span>
          </div>
          <nav className="sn-footer-links" aria-label="أدلة تعليم اللغة العربية">
            <a href="/learn-arabic.html">تعليم اللغة العربية أونلاين</a>
            <a href="/arabic-palestine.html">المنهج الفلسطيني</a>
            <a href="/arabic-saudi.html">تعليم العربية في السعودية</a>
            <a href="/arabic-jordan.html">تعليم العربية في الأردن</a>
            <a href="/arabic-gulf.html">تعليم العربية في الخليج</a>
            <a href="/arabic-grammar.html">النحو والبلاغة والإملاء</a>
          </nav>
        </div>
      </footer>

      {/* ============ LOGIN MODAL (with Google Sign-In) ============ */}
      <div
        className={`ov ${loginOpen ? 'on' : ''}`}
        id="lg"
        role="dialog"
        aria-modal="true"
        onClick={(e) => {
          if (e.target === e.currentTarget) setLoginOpen(false);
        }}
      >
        <div className="mc">
          <button className="mc-x" type="button" onClick={() => setLoginOpen(false)} aria-label="إغلاق">
            ✕
          </button>
          <img className="mc-logo" src="/images/logo.webp" alt="" width="64" height="64" />
          <div className="wz-t">
            <h3>مرحباً بعودتك</h3>
            <p>سجّل دخولك وأكمل رحلتك مع العربية</p>
          </div>
          <div className="mc-b">
            <button
              type="button"
              className={`gbtn ${googleBusy ? 'ld' : ''}`}
              onClick={handleGoogleClick}
              data-testid="button-modal-google-login"
            >
              <GoogleSvg />
              <span>تسجيل الدخول بجوجل</span>
            </button>
            <div className="or">أو بالبريد الإلكتروني</div>
            <form className="wz-form" onSubmit={submitLogin} noValidate>
              <div className={`wz-f ${loginErr ? 'bad' : ''}`}>
                <label htmlFor="m-mail">البريد الإلكتروني</label>
                <div className="wz-w">
                  <span className="ic">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="5" width="18" height="14" rx="3" />
                      <path d="M3.5 7.5l8.5 6 8.5-6" />
                    </svg>
                  </span>
                  <input
                    id="m-mail"
                    type="email"
                    dir="ltr"
                    style={{ textAlign: 'right' }}
                    inputMode="email"
                    autoComplete="email"
                    placeholder="name@gmail.com"
                    value={loginEmail}
                    onChange={(e) => {
                      setLoginEmail(e.target.value);
                      setLoginErr('');
                    }}
                  />
                </div>
              </div>
              <div className={`wz-f ${loginErr ? 'bad' : ''}`}>
                <label htmlFor="m-pass">كلمة المرور</label>
                <div className="wz-w">
                  <span className="ic">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="4" y="10" width="16" height="11" rx="3" />
                      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                    </svg>
                  </span>
                  <input
                    id="m-pass"
                    type={loginShowPass ? 'text' : 'password'}
                    dir="ltr"
                    style={{ textAlign: 'right' }}
                    autoComplete="current-password"
                    placeholder="كلمة المرور"
                    value={loginPass}
                    onChange={(e) => {
                      setLoginPass(e.target.value);
                      setLoginErr('');
                    }}
                  />
                  <button
                    className="tg"
                    type="button"
                    aria-label="إظهار كلمة المرور"
                    onClick={() => setLoginShowPass((s) => !s)}
                  >
                    {loginShowPass ? '🙈' : '👁'}
                  </button>
                </div>
                {loginErr && (
                  <span className="wz-e" role="alert" style={{ maxHeight: '4em', opacity: 1, marginTop: '6px' }}>
                    {loginErr}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => void handleForgot()}
                  style={{ background: 'none', border: 0, color: '#fde68a', fontSize: '.85rem', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                >
                  نسيت كلمة المرور؟
                </button>
              </div>
              {forgotMsg && (
                <p style={{ fontSize: '.84rem', color: '#cdeff7', background: 'rgba(255,255,255,.08)', padding: '8px 12px', borderRadius: '12px' }}>
                  {forgotMsg}
                </p>
              )}
              <button className={`wz-b nx mc-sub ${loginBusy ? 'load' : ''}`} type="submit" data-testid="button-modal-login-submit">
                <span>تسجيل الدخول</span>
                <b className="ar">←</b>
                <i className="sp" />
              </button>
            </form>
            <p className="mc-ft">
              ليس لديك حساب؟{' '}
              <button
                type="button"
                onClick={() => {
                  setLoginOpen(false);
                  runStage('pal');
                }}
              >
                أنشئ حساباً جديداً
              </button>
            </p>
          </div>
        </div>
      </div>

      {toastMsg && <div className="toast">{toastMsg}</div>}
    </div>
  );
}
