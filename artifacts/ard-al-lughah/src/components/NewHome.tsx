import { type FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Layers,
} from 'lucide-react';
import '../site-new.css';
import { friendlyAuthError } from '@/lib/auth-errors';
import { PlansAndSupportModal } from './PlansAndSupportModal';
import { CityPicker, CountryPicker, PhonePrefixBadge } from './FoundationLocationPickers';
import { findCountryEntry, getCitiesForCountry } from '@/data/countries-cities';

function triggerBurst(host: HTMLElement | null, n: number, reach: number, ring = false) {
  if (!host || typeof window === 'undefined') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (ring) {
    const r = document.createElement('i');
    r.className = 'wz-rg';
    host.appendChild(r);
    window.setTimeout(() => r.remove(), 1000);
  }
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i');
    const a = (Math.PI * 2 * i) / n + Math.random() * 0.6;
    const d = reach * (0.6 + Math.random() * 0.6);
    s.className = 'wz-pb';
    s.style.setProperty('--dx', `${Math.cos(a) * d}px`);
    s.style.setProperty('--dy', `${Math.sin(a) * d}px`);
    s.style.setProperty('--r', `${Math.random() * 540 - 270}deg`);
    host.appendChild(s);
    window.setTimeout(() => s.remove(), 1000);
  }
}

export type ShelfBookItem = {
  id: string;
  grade: string;
  term: string;
  title: string;
  coverUrl: string;
  pdfUrl: string;
};

export type FoundationIntakePayload = {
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
  status?: 'pending' | 'approved' | 'rejected';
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
    phone?: string;
    curriculum?: 'المنهج الفلسطيني' | 'المنهج الخليجي' | 'التأسيس';
    foundationIntake?: FoundationIntakePayload;
  }) => Promise<void>;
  onAuthSuccess: (targetPath?: string) => void;
};

const FD_COUNTRIES = [
  'فلسطين', 'السعودية', 'الإمارات', 'الكويت', 'قطر', 'البحرين', 'عُمان',
  'الأردن', 'مصر', 'العراق', 'سوريا', 'لبنان', 'اليمن', 'ليبيا', 'تونس',
  'الجزائر', 'المغرب', 'السودان', 'تركيا',
];
const FD_DIAL: Record<string, number> = {
  'فلسطين': 970, 'السعودية': 966, 'الإمارات': 971, 'الكويت': 965, 'قطر': 974,
  'البحرين': 973, 'عُمان': 968, 'الأردن': 962, 'مصر': 20, 'العراق': 964,
  'سوريا': 963, 'لبنان': 961, 'اليمن': 967, 'ليبيا': 218, 'تونس': 216,
  'الجزائر': 213, 'المغرب': 212, 'السودان': 249, 'تركيا': 90,
};
const FD_LEVELS = ['ابتدائي', 'إعدادي / متوسط', 'ثانوي', 'جامعي', 'خرّيج', 'أخرى'];
const FD_WHY_SUGGESTIONS = [
  'تقوية مستواي الدراسي',
  'التحضير لاختبار',
  'التواصل بطلاقة',
  'الدراسة الجامعية',
  'العمل والوظيفة',
  'اهتمام شخصي',
];
const FD_IMPROVE_CHIPS = ['القراءة', 'الكتابة', 'الإملاء', 'النحو', 'جميع الأساسيات'];
const FD_TIME_CHIPS = ['الصباح', 'الظهيرة', 'العصر', 'المساء', 'الليل'];
const FD_STEP_META = [
  { t: 'المعلومات الشخصية', s: 'نبدأ بالتعرّف عليك لنتواصل معك بسهولة ولتفعيل حسابك مباشرة' },
  { t: 'المعلومات التعليمية', s: 'لنعرف مستواك الحالي ونحدد نقطة البداية' },
  { t: 'الهدف من التعلّم', s: 'هدفك يساعدنا على بناء خطة تناسبك' },
  { t: 'معلومات الدراسة', s: 'نرتّب لك الجدول الأنسب' },
  { t: 'ملاحظات إضافية', s: 'أي شيء تودّ أن نعرفه (اختياري)' },
  { t: 'مراجعة الطلب', s: 'تأكّد من بياناتك قبل الإرسال' },
];

function makeFdLetters(n = 24) {
  const rand = rng(33);
  const letters = 'أبتثجحخدذرزسشصضطظعغفقكلمنهوي';
  return Array.from({ length: n }, (_, i) => ({
    key: i,
    ch: letters.charAt(Math.floor(rand() * letters.length)),
    x: `${(rand() * 100).toFixed(1)}%`,
    s: `${(28 + rand() * 54).toFixed(0)}px`,
    d: `${(14 + rand() * 14).toFixed(1)}s`,
    l: `-${(rand() * 20).toFixed(1)}s`,
  }));
}

/** شعار ملكي مخصص لبرنامج التأسيس من الصفر (أزرق كحلي + ذهب مصقول) */
function FoundationEmblem({ className = '' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const bgId = `fe-bg-${uid}`;
  const goldId = `fe-gold-${uid}`;
  const goldSoftId = `fe-gsoft-${uid}`;
  const pageLId = `fe-pl-${uid}`;
  const pageRId = `fe-pr-${uid}`;
  const glowId = `fe-glow-${uid}`;

  return (
    <svg className={className} viewBox="0 0 160 160" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={bgId} cx="50%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#1b43a8" />
          <stop offset="52%" stopColor="#0a1f5c" />
          <stop offset="100%" stopColor="#040a1f" />
        </radialGradient>
        <radialGradient id={glowId} cx="50%" cy="46%" r="44%">
          <stop offset="0%" stopColor="#fff3b0" stopOpacity="0.45" />
          <stop offset="55%" stopColor="#f7d774" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#0a1f5c" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={goldId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fff8cc" />
          <stop offset="45%" stopColor="#f7d774" />
          <stop offset="100%" stopColor="#c89116" />
        </linearGradient>
        <linearGradient id={goldSoftId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fde68a" stopOpacity="0.88" />
          <stop offset="100%" stopColor="#d9a521" stopOpacity="0.32" />
        </linearGradient>
        <linearGradient id={pageLId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fffdf6" />
          <stop offset="100%" stopColor="#efe2ba" />
        </linearGradient>
        <linearGradient id={pageRId} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fffdf6" />
          <stop offset="100%" stopColor="#e8d6a3" />
        </linearGradient>
      </defs>

      {/* Deep Royal Navy Base */}
      <circle cx="80" cy="80" r="80" fill={`url(#${bgId})`} />
      <circle cx="80" cy="80" r="76" fill={`url(#${glowId})`} />

      {/* Outer Ornamental Fillet & Dashed Orbit */}
      <circle cx="80" cy="80" r="73" stroke={`url(#${goldId})`} strokeWidth="1.6" strokeOpacity="0.85" />
      <circle cx="80" cy="80" r="67" stroke={`url(#${goldSoftId})`} strokeWidth="1.1" strokeDasharray="2.5 4.2" />

      {/* Octagonal Rub-el-Hizb Royal Seal */}
      <rect
        x="36"
        y="36"
        width="88"
        height="88"
        rx="10"
        stroke={`url(#${goldSoftId})`}
        strokeWidth="1.35"
        opacity="0.72"
      />
      <rect
        x="36"
        y="36"
        width="88"
        height="88"
        rx="10"
        transform="rotate(45 80 80)"
        stroke={`url(#${goldSoftId})`}
        strokeWidth="1.35"
        opacity="0.72"
      />

      {/* Crown North Star & Side Rosette Accents */}
      <path
        d="M80 14l2.7 6.3 6.3 2.7-6.3 2.7L80 32l-2.7-6.3-6.3-2.7 6.3-2.7Z"
        fill={`url(#${goldId})`}
      />
      <circle cx="24" cy="80" r="2.2" fill={`url(#${goldId})`} />
      <circle cx="136" cy="80" r="2.2" fill={`url(#${goldId})`} />

      {/* Delicate Moorish Arch Framing the Crest */}
      <path
        d="M44 102V66C44 48 61 38 80 33C99 38 116 48 116 66V102"
        stroke={`url(#${goldId})`}
        strokeWidth="1.75"
        strokeOpacity="0.78"
        strokeLinecap="round"
      />

      {/* Radiant Arabic Dad ("ض") Emblem Medallion */}
      <circle cx="80" cy="60" r="17.5" fill="#071538" stroke={`url(#${goldId})`} strokeWidth="2.1" />
      <text
        x="80"
        y="67.5"
        textAnchor="middle"
        fontFamily="Cairo,serif"
        fontWeight="900"
        fontSize="24"
        fill={`url(#${goldId})`}
      >
        ض
      </text>

      {/* Sculpted Open Golden-Trimmed Book */}
      <path
        d="M32 95c15-7 33-6 48 4 15-10 33-11 48-4v24c-15-6.5-33-5.5-48 4.5-15-10-33-11-48-4.5Z"
        fill="#b88412"
        opacity="0.65"
        transform="translate(0 3)"
      />
      <path
        d="M32 93c15-7 33-6 48 4v24c-15-10-33-11-48-4Z"
        fill={`url(#${pageLId})`}
        stroke={`url(#${goldId})`}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M128 93c-15-7-33-6-48 4v24c15-10 33-11 48-4Z"
        fill={`url(#${pageRId})`}
        stroke={`url(#${goldId})`}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      {/* Book Pages Ink Lines & Spine Clasp */}
      <path
        d="M44 102c9-2.5 18-1.5 26 2.5M44 109c9-2.5 18-1.5 26 2.5M116 102c-9-2.5-18-1.5-26 2.5M116 109c-9-2.5-18-1.5-26 2.5"
        stroke="#0a1f5c"
        strokeOpacity="0.48"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path d="M80 96v25" stroke={`url(#${goldId})`} strokeWidth="2.8" strokeLinecap="round" />
      <circle cx="80" cy="123" r="3.4" fill={`url(#${goldId})`} stroke="#071538" strokeWidth="1.2" />
    </svg>
  );
}

const arNum = (n: number | string) =>
  String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

const HOME_FAQ = [
  {
    q: 'ما هي منصة أرض اللغة؟',
    a: 'أرض اللغة (Dalilek) منصة عربية لتعليم اللغة العربية والقرآن الكريم أونلاين بإشراف المعلم أحمد يحيى الأسطل، تضم دروساً تفاعلية وكتباً مدرسية PDF وواجبات واختبارات إلكترونية وبرنامج تأسيس من الصفر للمنهج الفلسطيني والخليجي.',
  },
  {
    q: 'هل يوجد برنامج لتأسيس اللغة العربية من الصفر؟',
    a: 'نعم، يضم برنامج تأسيس اللغة العربية من الصفر في أرض اللغة 10 مستويات و124 درساً: يبدأ بالحروف والحركات والتنوين والمدود، ثم الجملة والنحو والصرف والإملاء والقراءة والتعبير والبلاغة والعروض والأدب، بشرح مبسّط وتدريبات متدرّجة.',
  },
  {
    q: 'هل أرض اللغة موقع مجاني لتعليم اللغة العربية؟',
    a: 'نعم، يمكنك إنشاء حساب مجاناً بالبريد الإلكتروني أو عبر حساب جوجل، ثم اختيار مسارك أو منهجك وصفّك الدراسي والبدء بالدروس والكتب والاختبارات.',
  },
  {
    q: 'ما الصفوف والمناهج والدول التي يدعمها الموقع؟',
    a: 'يدعم الموقع الصفوف من السابع حتى الحادي عشر (أدبي وعلمي) للمنهج الفلسطيني، وبرنامج التأسيس من الصفر لجميع الأعمار، ويخدم طلاب فلسطين والسعودية والإمارات والكويت وقطر والبحرين وسلطنة عُمان والأردن وسوريا ولبنان والعراق ومصر وغيرها من الدول العربية.',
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
    q: 'هل الموقع مناسب لطلاب السعودية والخليج والشام؟',
    a: 'نعم، المهارات اللغوية الأساسية في الحروف والقراءة والكتابة والنحو والصرف والإملاء والبلاغة مشتركة بين المناهج العربية، ويوفر الموقع تأسيساً من الصفر ودروساً تفاعلية تفيد طلاب السعودية والإمارات والكويت وقطر والبحرين وعُمان والأردن وسوريا ولبنان والعراق وفلسطين، مع إتاحة كتب المنهج الخليجي قريباً.',
  },
  {
    q: 'من يشرف على المحتوى التعليمي؟',
    a: 'يشرف على المحتوى وطريقة الشرح المعلم أحمد يحيى الأسطل، معلم اللغة العربية والتربية الإسلامية والقرآن الكريم، صاحب خبرة في تدريس المناهج العربية.',
  },
  {
    q: 'كيف أبدأ التعلّم على أرض اللغة؟',
    a: 'اضغط على «ابدأ التعلّم»، اختر مسار التأسيس من الصفر أو منهجك (الفلسطيني أو الخليجي) وصفّك الدراسي، أنشئ حسابك مجاناً وابدأ الدروس والواجبات والاختبارات مباشرة.',
  },
];

const HOME_LEVELS = [
  { n: '٠', title: 'المهارات الأولى', desc: 'الحروف وأشكالها ومخارجها، الحركات والسكون والشدة، التنوين والمدود، اللام الشمسية والقمرية، الهمزات والتاء المربوطة والألف اللينة.', count: '٨ دروس' },
  { n: '١', title: 'أساسيات الكلام والجملة', desc: 'أقسام الكلمة، المفرد والمثنى والجمع، الضمائر، الجملة الاسمية والفعلية، المفعول به وحروف الجر وأسس الإعراب.', count: '١٢ درساً' },
  { n: '٢', title: 'النحو التطبيقي', desc: 'علامات الإعراب الفرعية، المعرب والمبني، النواسخ، النعت والعطف والتوكيد والبدل، الحال والتمييز.', count: '١٥ درساً' },
  { n: '٣', title: 'النحو المتقدم', desc: 'المفاعيل، الاستثناء، النداء، العدد، الممنوع من الصرف، إعراب المضارع وأدوات الشرط، وتطبيقات إعرابية شاملة.', count: '١٦ درساً' },
  { n: '٤', title: 'الصرف', desc: 'الجذر والميزان الصرفي، المجرد والمزيد، الصحيح والمعتل، المصادر والمشتقات، الإعلال والإبدال.', count: '١٦ درساً' },
  { n: '٥', title: 'الإملاء', desc: 'الهمزة المتوسطة والمتطرفة، همزة ابن، الألف اللينة، علامات الترقيم، والأخطاء الإملائية الشائعة.', count: '٧ دروس' },
  { n: '٦', title: 'القراءة والتعبير', desc: 'الفهم القرائي، التلخيص، كتابة الفقرة والرسالة والمقالة، والقصة والتعبير الإبداعي.', count: '٨ دروس' },
  { n: '٧', title: 'البلاغة', desc: 'التشبيه والاستعارة والكناية والمجاز، الخبر والإنشاء، المحسّنات البديعية، والتحليل البلاغي.', count: '١١ درساً' },
  { n: '٨', title: 'العروض', desc: 'المقاطع والتفعيلات، الكتابة العروضية والتقطيع، البحور الشعرية، والقافية.', count: '١١ درساً' },
  { n: '٩', title: 'الأدب والنصوص', desc: 'العصور الأدبية والمعلقات، المدارس الشعرية الحديثة، القصة والرواية والمسرحية، ونماذج امتحانية شاملة.', count: '٢٠ درساً' },
];

const HOME_COUNTRIES = [
  { name: 'فلسطين', href: '/arabic-palestine.html', ico: '🕌', note: 'المنهاج الفلسطيني للصفوف 7–11 بالكتب المعتمدة' },
  { name: 'السعودية', href: '/arabic-saudi.html', ico: '🕋', note: 'تأسيس ودعم للمرحلتين المتوسطة والثانوية' },
  { name: 'الإمارات', href: '/arabic-uae.html', ico: '🏙️', note: 'دعم الحلقة الأولى والثانية والثالثة' },
  { name: 'الكويت', href: '/arabic-kuwait.html', ico: '⛵', note: 'تأسيس ودعم للابتدائية والمتوسطة والثانوية' },
  { name: 'قطر', href: '/arabic-qatar.html', ico: '🌴', note: 'نحو وبلاغة ونصوص وتأسيس من الصفر' },
  { name: 'البحرين', href: '/arabic-bahrain.html', ico: '🌊', note: 'قراءة وكتابة ونحو لجميع المراحل' },
  { name: 'سلطنة عُمان', href: '/arabic-oman.html', ico: '🏔️', note: 'التعليم الأساسي وما بعد الأساسي' },
  { name: 'الأردن', href: '/arabic-jordan.html', ico: '🏛️', note: 'تأسيس ومراجعة للنحو والبلاغة والنصوص' },
  { name: 'سوريا', href: '/arabic-syria.html', ico: '🌹', note: 'تأسيس ودعم للتعليم الأساسي والثانوية العامة' },
  { name: 'لبنان', href: '/arabic-lebanon.html', ico: '🌲', note: 'دعم المراحل الثلاث والبكالوريا اللبنانية' },
  { name: 'العراق', href: '/arabic-iraq.html', ico: '🏺', note: 'تأسيس ودعم للمراحل الثلاث والسادس الإعدادي' },
  { name: 'دليل الخليج', href: '/arabic-gulf.html', ico: '🗺️', note: 'نظرة شاملة على مسارات طلاب الخليج العربي' },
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
  const fdLetters = useMemo(() => makeFdLetters(22), []);

  const [showGate, setShowGate] = useState(initialView === 'gate');
  const [gateLeaving, setGateLeaving] = useState(false);
  const [gatePressed, setGatePressed] = useState<'pal' | 'foundation' | 'gulf' | null>(null);

  const [cur, setCur] = useState<'pal' | 'foundation' | 'gulf'>('pal');
  const [activeStage, setActiveStage] = useState<'pal' | 'gulf' | 'found' | null>(initialView === 'register' ? 'pal' : null);
  const [stageOut, setStageOut] = useState(false);
  const [palReady, setPalReady] = useState(false);
  const [busy, setBusy] = useState(false);

  // Dedicated Foundation multi-step registration (#st-found from index3234.html)
  const [fdStepIndex, setFdStepIndex] = useState(-1); // -1 = intro, 0..5 = form steps
  const [fdDir, setFdDir] = useState<1 | -1>(1);
  const [fdDone, setFdDone] = useState(false);
  const [fdBusy, setFdBusy] = useState(false);
  const [fdShowPass, setFdShowPass] = useState(false);
  const [fdAgree, setFdAgree] = useState(false);
  const [fdAgreeBad, setFdAgreeBad] = useState(false);
  const [fdRefId, setFdRefId] = useState('');
  const [fdErr, setFdErr] = useState<Record<string, string>>({});
  const [fdSubmitErr, setFdSubmitErr] = useState('');
  const [fdData, setFdData] = useState({
    name: '',
    age: '',
    country: '',
    city: '',
    phone: '',
    mail: '',
    password: '',
    lvl: '',
    prev: '',
    self: '',
    why: '',
    imp: [] as string[],
    mode: '',
    times: [] as string[],
    days: '',
    note: '',
  });
  const fdBodyRef = useRef<HTMLDivElement | null>(null);
  const fdScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialView !== 'register') return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = window.setTimeout(() => setPalReady(true), reduce ? 0 : 2800);
    return () => window.clearTimeout(t);
  }, [initialView]);

  // Palestinian / Gulf / Foundation stage wizard state
  const [wizCurriculum, setWizCurriculum] = useState<'المنهج الفلسطيني' | 'المنهج الخليجي' | 'التأسيس'>('المنهج الفلسطيني');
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
  const [plansModalMode, setPlansModalMode] = useState<'plans' | 'support' | null>(null);
  const fdSealRef = useRef<HTMLDivElement | null>(null);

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
    const lockTimer = undefined;
    void lockTimer;
    const locked = showGate || activeStage !== null || loginOpen || plansModalMode !== null;
    document.documentElement.classList.toggle('sn-locked', locked);
    return () => {
      document.documentElement.classList.remove('sn-locked');
    };
  }, [showGate, activeStage, loginOpen, plansModalMode]);

  // Flag wave animations
  useEffect(() => {
    if (!activeStage || activeStage === 'found') return;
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
    (r: 'pal' | 'foundation' | 'gulf') => {
      setBusy(true);
      setCur(r);
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      setStageOut(false);
      if (r === 'foundation') {
        setActiveStage('found');
        setWizCurriculum('التأسيس');
        setFdSubmitErr('');
        setFdErr({});
        setFdAgreeBad(false);
        if (fdDone) {
          setFdDone(false);
          setFdStepIndex(-1);
          setFdAgree(false);
          setFdRefId('');
        }
        if (fdScrollRef.current) fdScrollRef.current.scrollTop = 0;
      } else if (r === 'pal') {
        setActiveStage('pal');
        setPickedGrade(null);
        setPickedGender(null);
        setWizCurriculum('المنهج الفلسطيني');
        setWizSchool(schoolNames[0] ?? 'مدرسة وايلد');
        setWizStep('grade');
        setPalReady(false);
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.setTimeout(() => setPalReady(true), reduce ? 0 : 2800);
      } else {
        setActiveStage('gulf');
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
    [showGate, endStage, schoolNames]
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

  const handleGatePick = (r: 'pal' | 'foundation' | 'gulf') => {
    if (busy) return;
    setBusy(true);
    setGatePressed(r);
    setWizCurriculum(r === 'gulf' ? 'المنهج الخليجي' : r === 'foundation' ? 'التأسيس' : 'المنهج الفلسطيني');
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
    if (grade === 'التأسيس') {
      setWizCurriculum('التأسيس');
      setWizSchool('مسار التأسيس');
      setWizStep('info');
    } else {
      if (wizCurriculum === 'التأسيس') {
        setWizCurriculum('المنهج الفلسطيني');
        setWizSchool(schoolNames[0] ?? 'مدرسة وايلد');
      }
      setWizStep(genderSplitGrades.includes(grade) ? 'gender' : 'info');
    }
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
    if (wizCurriculum !== 'التأسيس' && !wizSchool.trim()) errs.school = 'اختر مدرستك';
    setWizErr(errs);
    return Object.keys(errs).length === 0;
  };

  const submitWizard = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (wizBusy || !pickedGrade) return;
    if (!validateWizard()) return;
    const isFoundation = wizCurriculum === 'التأسيس' || pickedGrade === 'التأسيس';
    setWizBusy(true);
    try {
      await onRegister({
        fullName: wizName.trim().replace(/\s+/g, ' '),
        email: wizEmail.trim().toLowerCase(),
        password: wizPass,
        school: isFoundation ? 'مسار التأسيس' : wizSchool.trim(),
        grade: isFoundation ? 'التأسيس' : pickedGrade,
        gender: pickedGender ?? 'طالب',
        curriculum: isFoundation ? 'التأسيس' : wizCurriculum,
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

  const fdValidateField = useCallback((k: string, d = fdData): string => {
    switch (k) {
      case 'name': {
        const v = d.name.trim().replace(/\s+/g, ' ');
        if (!v) return 'اكتب اسمك الكامل';
        if (v.split(/\s+/).length < 2) return 'اكتب الاسم الأول واسم العائلة على الأقل';
        if (isReservedName(v)) return 'لا يُسمح باستخدام ألقاب الإدارة أو المعلم في اسم الطالب.';
        return '';
      }
      case 'age': {
        if (!d.age.trim()) return 'اكتب عمرك';
        const n = Number(d.age);
        if (!Number.isFinite(n) || n < 4 || n > 90) return 'اكتب عمراً صحيحاً (من 4 إلى 90)';
        return '';
      }
      case 'country':
        return d.country.trim() ? '' : 'اكتب دولتك';
      case 'city':
        return d.city.trim() ? '' : 'اكتب مدينتك';
      case 'phone': {
        if (!d.phone.trim()) return 'اكتب رقم هاتفك';
        return /^\+?[0-9\u0660-\u0669\s\-]{6,18}$/.test(d.phone.trim()) ? '' : 'رقم الهاتف غير صحيح';
      }
      case 'mail': {
        const em = d.mail.trim().toLowerCase();
        if (!em) return 'اكتب بريدك الإلكتروني';
        const m = /^[^\s@]{1,64}@([^\s@.]+(?:\.[^\s@.]+)+)$/.exec(em);
        if (!m) return 'صيغة البريد الإلكتروني غير صحيحة';
        if (isReservedEmail(em)) return 'هذا البريد محجوز لإدارة المنصة ولا يُسمح بالتسجيل به.';
        if (!MAIL_OK.includes(m[1])) return 'يُقبل بريد Gmail أو Hotmail أو Outlook فقط';
        return '';
      }
      case 'password': {
        if (!d.password) return 'اكتب كلمة مرور لحسابك';
        if (d.password.length < 6) return 'كلمة المرور يجب ألا تقل عن 6 أحرف';
        return '';
      }
      case 'lvl':
        return d.lvl ? '' : 'اختر مستواك الدراسي';
      case 'prev':
        return d.prev ? '' : 'اختر إجابتك';
      case 'self':
        return d.self ? '' : 'اختر تقييم مستواك';
      case 'why': {
        if (!d.why.trim()) return 'اكتب سبب رغبتك';
        return d.why.trim().length < 6 ? 'اكتب جملة قصيرة على الأقل' : '';
      }
      case 'imp':
        return d.imp.length ? '' : 'اختر خياراً واحداً على الأقل';
      case 'mode':
        return d.mode ? '' : 'اختر طريقة الدراسة';
      case 'times':
        return d.times.length ? '' : 'اختر وقتاً مناسباً';
      case 'days':
        return d.days ? '' : 'اختر عدد الأيام';
      case 'note':
      default:
        return '';
    }
  }, [fdData]);

  const FD_STEP_KEYS: string[][] = useMemo(() => [
    ['name', 'age', 'country', 'city', 'phone', 'mail', 'password'],
    ['lvl', 'prev', 'self'],
    ['why', 'imp'],
    ['mode', 'times', 'days'],
    ['note'],
  ], []);

  const fdGoStep = useCallback((nextIdx: number, dir: 1 | -1) => {
    setFdStepIndex(nextIdx);
    setFdDir(dir);
    setFdSubmitErr('');
    if (fdBodyRef.current) fdBodyRef.current.scrollTop = 0;
    if (fdScrollRef.current && nextIdx >= 0) fdScrollRef.current.scrollTop = 0;
  }, []);

  const FD_LIMITS = {
    name: 60,
    age: 2,
    city: 40,
    phone: 15,
    mail: 80,
    password: 50,
  } as const;

  const limClass = (len: number, max: number, isValid = false) => {
    if (len >= max) return 'fd-lim max';
    if (len >= Math.ceil(max * 0.85)) return 'fd-lim warn';
    if (isValid && len > 0) return 'fd-lim ok';
    return 'fd-lim';
  };

  const fdUpdateField = (key: keyof typeof fdData, val: any) => {
    let nextVal = val;
    if (typeof nextVal === 'string') {
      if (key === 'name') nextVal = nextVal.slice(0, FD_LIMITS.name);
      else if (key === 'age') nextVal = nextVal.replace(/[^\d]/g, '').slice(0, FD_LIMITS.age);
      else if (key === 'city') nextVal = nextVal.slice(0, FD_LIMITS.city);
      else if (key === 'phone') nextVal = nextVal.replace(/[^\d\s\-+]/g, '').slice(0, FD_LIMITS.phone);
      else if (key === 'mail') nextVal = nextVal.slice(0, FD_LIMITS.mail);
      else if (key === 'password') nextVal = nextVal.slice(0, FD_LIMITS.password);
    }
    const nextData = { ...fdData, [key]: nextVal };
    if (key === 'country' && typeof val === 'string') {
      const nextCities = getCitiesForCountry(val);
      if (nextCities.length > 0 && nextData.city && !nextCities.includes(nextData.city)) {
        nextData.city = '';
      }
    }
    setFdData(nextData);
    setFdSubmitErr('');
    if (fdErr[key]) {
      setFdErr((prev) => ({ ...prev, [key]: fdValidateField(key, nextData) }));
    }
  };

  const fdSubmit = async () => {
    if (fdBusy) return;
    if (!fdAgree) {
      setFdAgreeBad(true);
      showToast('يرجى الموافقة على الإقرار أولاً');
      return;
    }
    const reqRef = `TA-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const submittedAt = new Date().toISOString();
    const cleanName = fdData.name.trim().replace(/\s+/g, ' ');
    const cleanEmail = fdData.mail.trim().toLowerCase();
    const countryEntry = findCountryEntry(fdData.country);
    const rawPhone = fdData.phone.trim();
    const fullPhone =
      rawPhone.startsWith('+') || !countryEntry
        ? rawPhone
        : `+${countryEntry.dial} ${rawPhone.replace(/^0+/, '')}`;
    const locSchool = [fdData.country.trim(), fdData.city.trim()].filter(Boolean).join(' - ') || 'مسار التأسيس';
    setFdBusy(true);
    setFdSubmitErr('');
    try {
      await onRegister({
        fullName: cleanName,
        email: cleanEmail,
        password: fdData.password,
        school: locSchool,
        grade: 'التأسيس',
        gender: 'طالب',
        phone: fullPhone,
        curriculum: 'التأسيس',
        foundationIntake: {
          requestRef: reqRef,
          age: fdData.age.trim(),
          country: fdData.country.trim(),
          city: fdData.city.trim(),
          phone: fullPhone,
          educationLevel: fdData.lvl,
          studiedArabicBefore: fdData.prev,
          arabicSelfLevel: fdData.self,
          learningGoal: fdData.why.trim(),
          improvementAreas: fdData.imp,
          studyMode: fdData.mode,
          preferredTimes: fdData.times,
          weeklyDays: fdData.days,
          notes: fdData.note.trim(),
          submittedAt,
          status: 'pending',
        },
      });
      setFdRefId(reqRef);
      setFdDone(true);
      if (fdBodyRef.current) fdBodyRef.current.scrollTop = 0;
      window.setTimeout(() => triggerBurst(fdSealRef.current, 22, 150, true), 120);
    } catch (err: unknown) {
      const msg = friendlyAuthError(err, 'تعذّر إرسال الطلب الآن، حاول مرة أخرى.');
      setFdSubmitErr(msg);
      showToast(msg);
    } finally {
      setFdBusy(false);
    }
  };

  const fdNextClick = () => {
    if (fdBusy || fdDone) return;
    if (fdStepIndex === 5) {
      void fdSubmit();
      return;
    }
    const keys = FD_STEP_KEYS[fdStepIndex] || [];
    const nextErrs: Record<string, string> = {};
    let firstBad = '';
    for (const k of keys) {
      const e = fdValidateField(k);
      if (e) {
        nextErrs[k] = e;
        if (!firstBad) firstBad = k;
      }
    }
    if (firstBad) {
      setFdErr((prev) => ({ ...prev, ...nextErrs }));
      const el = fdBodyRef.current?.querySelector(`[data-k="${firstBad}"]`) as HTMLElement | null;
      if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    fdGoStep(fdStepIndex + 1, 1);
  };

  const fdBackClick = () => {
    if (fdBusy) return;
    if (fdStepIndex <= 0) {
      setFdStepIndex(-1);
    } else {
      fdGoStep(fdStepIndex - 1, -1);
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
            <p className="g-sub">اختر المنهج أو كتاب التأسيس لتبدأ</p>
            <div className={`g-pill g-pill--3 ${gatePressed ? 'chosen' : ''}`}>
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
                className={`g-half ${gatePressed === 'foundation' ? 'pressed' : ''}`}
                onClick={() => handleGatePick('foundation')}
                aria-label="التأسيس من الصفر"
              >
                <span className="g-ring">
                  <span className="g-fico" aria-hidden="true">
                    <FoundationEmblem />
                  </span>
                </span>
                <span className="g-name">التأسيس من الصفر</span>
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
                        <label>المسار التعليمي</label>
                        <div className="wz-dom" style={{ marginTop: 4 }}>
                          {(['المنهج الفلسطيني', 'المنهج الخليجي', 'التأسيس'] as const).map((c) => (
                            <button
                              key={c}
                              type="button"
                              className={wizCurriculum === c ? 'on' : ''}
                              onClick={() => {
                                if (c === 'التأسيس') {
                                  runStage('foundation');
                                  return;
                                }
                                setWizCurriculum(c);
                                if (pickedGrade === 'التأسيس') {
                                  setPickedGrade(shelfBooks[0]?.grade ?? 'الصف الخامس');
                                }
                                if (wizSchool === 'مسار التأسيس') {
                                  setWizSchool(schoolNames[0] ?? 'مدرسة وايلد');
                                }
                              }}
                            >
                              {c === 'المنهج الخليجي' ? '🌴 المنهج الخليجي' : c === 'التأسيس' ? '📖 التأسيس الشامل' : '🇵🇸 المنهج الفلسطيني'}
                            </button>
                          ))}
                        </div>
                      </div>

                      {wizCurriculum !== 'التأسيس' && (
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
                      )}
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
                        {pickedGrade && <i>{pickedGrade === 'التأسيس' ? '📖 كتاب التأسيس الشامل' : pickedGrade}</i>}
                        {pickedGender && <i>{pickedGender}</i>}
                        {wizCurriculum !== 'التأسيس' && wizSchool && <i>{wizSchool}</i>}
                      </div>
                      <button
                        type="button"
                        className="wz-b nx wz-go"
                        onClick={() => onAuthSuccess(wizCurriculum === 'التأسيس' || pickedGrade === 'التأسيس' ? '/student/foundation' : undefined)}
                      >
                        <span>{wizCurriculum === 'التأسيس' || pickedGrade === 'التأسيس' ? 'ادخل إلى التأسيس الآن' : 'ابدأ التعلّم'}</span>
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

      {/* ============ STAGE: Foundation (#st-found — التأسيس من الصفر) ============ */}
      <div
        className={`stage ${activeStage === 'found' ? 'on' : ''} ${stageOut ? 'out' : ''} ${fdStepIndex >= 0 ? 'fd-on' : ''}`}
        id="st-found"
        aria-hidden={activeStage !== 'found'}
      >
        <div className="fd-bg" />
        <div className="fd-star" />
        <div className="fd-lt" aria-hidden="true">
          {fdLetters.map((item) => (
            <i
              key={item.key}
              style={{ '--x': item.x, '--s': item.s, '--d': item.d, '--l': item.l } as React.CSSProperties}
            >
              {item.ch}
            </i>
          ))}
        </div>
        <button className="skip" type="button" onClick={endStage}>
          تخطّي
        </button>
        <div className="fd-scroll" ref={fdScrollRef}>
          <div className="fd-intro" hidden={fdStepIndex >= 0}>
            <div className="fd-em">
              <FoundationEmblem />
            </div>
            <div className="fd-eye">برنامج أرض اللغة</div>
            <h2 className="fd-title">التأسيس من الصفر</h2>
            <p className="fd-lead">
              ابنِ أساسك في اللغة العربية بخطوات منظّمة وواضحة، من القراءة والكتابة إلى الإملاء والنحو، مع المعلم {teacherName}.
            </p>
            <div className="fd-bd">
              <span>القراءة</span>
              <span>الكتابة</span>
              <span>الإملاء</span>
              <span>النحو</span>
            </div>
            <div className="fd-cta">
              <button
                type="button"
                className="fd-b gold xl"
                onClick={() => fdGoStep(0, 1)}
                data-testid="button-fd-start"
              >
                <span>ابدأ التسجيل</span>
                <b>←</b>
              </button>
              <small>خمس خطوات قصيرة، أقل من ثلاث دقائق</small>
            </div>
          </div>

          <div
            className={`fd-card ${fdDone ? 'fin' : ''}`}
            hidden={fdStepIndex < 0}
            aria-label="استمارة التسجيل في برنامج التأسيس"
          >
            <aside className="fd-side">
              <FoundationEmblem className="fd-mini" />
              <h3>استمارة الالتحاق ببرنامج التأسيس</h3>
              <div className="fd-teacher-badge">
                <div style={{ fontWeight: 800 }}>بإشراف {teacherName}</div>
                <div style={{ opacity: 0.85, fontSize: '.72rem', color: '#e2e8f0' }}>
                  ١٠ مستويات · ١٢٤ درساً · متابعة مباشرة
                </div>
              </div>
              <ol>
                {FD_STEP_META.map((st, idx) => {
                  const isDoneStep = fdDone || idx < fdStepIndex;
                  const isActStep = !fdDone && idx === fdStepIndex;
                  return (
                    <li
                      key={st.t}
                      className={`${isActStep ? 'act' : ''} ${isDoneStep ? 'done' : ''}`}
                      onClick={() => {
                        if (!fdDone && !fdBusy && idx < fdStepIndex) fdGoStep(idx, -1);
                      }}
                    >
                      <i>{idx + 1}</i>
                      <span>{st.t}</span>
                    </li>
                  );
                })}
              </ol>
              <p className="fd-sec">بياناتك تُستخدم للتواصل معك وتحديد المستوى فقط.</p>
            </aside>

            <div className="fd-main">
              <header className="fd-h">
                <small>{fdDone ? 'تم الإرسال' : `الخطوة ${Math.max(1, fdStepIndex + 1)} من ${FD_STEP_META.length}`}</small>
                <h3>{fdDone ? 'تم استلام طلبك' : (FD_STEP_META[fdStepIndex]?.t || '')}</h3>
                <p>{fdDone ? 'شكراً لثقتك بأرض اللغة' : (FD_STEP_META[fdStepIndex]?.s || '')}</p>
                <div className="fd-pg">
                  <i style={{ width: `${fdDone ? 100 : ((Math.max(0, fdStepIndex) + 1) / FD_STEP_META.length) * 100}%` }} />
                </div>
              </header>

              <div
                key={fdDone ? 'fd-done' : `fd-step-${fdStepIndex}`}
                ref={fdBodyRef}
                className={`fd-body ${fdDir > 0 ? 'inf' : 'inb'}`}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
                    e.preventDefault();
                    fdNextClick();
                  }
                }}
              >
                {fdDone ? (
                  <div className="fd-ok">
                    <div className="fd-seal" ref={fdSealRef}>
                      <svg viewBox="0 0 120 120" aria-hidden="true">
                        <path d="M36 62l16 16 32-34" />
                      </svg>
                    </div>
                    <h3>أهلاً بك يا {fdData.name.trim().split(/\s+/)[0]}</h3>
                    <p>
                      تم إرسال طلبك في برنامج التأسيس من الصفر إلى الأستاذ بنجاح للمراجعة والقبول. سيتواصل معك فريق أرض اللغة قريباً عبر الهاتف أو البريد الإلكتروني لتحديد موعد البداية.
                    </p>
                    <div className="fd-ref">
                      <small>رقم الطلب · قيد مراجعة الأستاذ</small>
                      <b>{fdRefId}</b>
                    </div>
                    <div className="fd-sm">
                      {fdData.mode && <i>{fdData.mode}</i>}
                      {fdData.days && <i>{fdData.days} أيام أسبوعياً</i>}
                      {fdData.self && <i>{fdData.self}</i>}
                    </div>
                    <div className="fd-ok-actions">
                      <button
                        type="button"
                        className="fd-b nv"
                        onClick={() => setPlansModalMode('support')}
                        data-testid="button-fd-support"
                      >
                        <span>الدعم الفني</span>
                      </button>
                      <button
                        type="button"
                        className="fd-b pln"
                        onClick={() => setPlansModalMode('plans')}
                        data-testid="button-fd-plans"
                      >
                        <span>الخطط الشهرية</span>
                      </button>
                      <button
                        type="button"
                        className="fd-b gold"
                        onClick={() => onAuthSuccess('/student')}
                        data-testid="button-fd-enter-account"
                      >
                        <span>الدخول إلى الحساب</span>
                        <b>←</b>
                      </button>
                    </div>
                    <button
                      type="button"
                      className="fd-b gh"
                      style={{ minHeight: 42, fontSize: '.9rem' }}
                      onClick={endStage}
                    >
                      <span>العودة إلى الرئيسية</span>
                    </button>
                  </div>
                ) : fdStepIndex === 0 ? (
                  <>
                    <div className={`fd-f ${fdErr.name ? 'bad' : fdData.name.trim().split(/\s+/).length >= 2 ? 'ok' : ''}`} data-k="name">
                      <label htmlFor="fd-name">
                        <span>الاسم الكامل</span>
                        <span className={limClass(fdData.name.length, FD_LIMITS.name, fdData.name.trim().split(/\s+/).length >= 2)}>
                          {fdData.name.length} / {FD_LIMITS.name}
                        </span>
                      </label>
                      <input
                        id="fd-name"
                        type="text"
                        maxLength={FD_LIMITS.name}
                        autoComplete="name"
                        placeholder="مثال: أحمد محمد الأسطل"
                        value={fdData.name}
                        onChange={(e) => fdUpdateField('name', e.target.value)}
                        onBlur={() => setFdErr((p) => ({ ...p, name: fdData.name ? fdValidateField('name') : '' }))}
                      />
                      <em className="fd-e" role="alert">{fdErr.name || ''}</em>
                    </div>

                    <div className={`fd-f w ${fdErr.age ? 'bad' : fdData.age && !fdValidateField('age') ? 'ok' : ''}`} data-k="age">
                      <label htmlFor="fd-age">
                        <span>العمر</span>
                        <span className={limClass(fdData.age.length, 3, Boolean(fdData.age && !fdValidateField('age')))} dir="rtl">
                          4 – 90 سنة
                        </span>
                      </label>
                      <input
                        id="fd-age"
                        type="text"
                        inputMode="numeric"
                        maxLength={FD_LIMITS.age}
                        placeholder="مثال: 15"
                        value={fdData.age}
                        onChange={(e) => fdUpdateField('age', e.target.value)}
                        onBlur={() => setFdErr((p) => ({ ...p, age: fdData.age ? fdValidateField('age') : '' }))}
                      />
                      <em className="fd-e" role="alert">{fdErr.age || ''}</em>
                    </div>

                    <div className={`fd-f w ${fdErr.country ? 'bad' : fdData.country.trim() ? 'ok' : ''}`} data-k="country">
                      <label htmlFor="fd-country">
                        <span>الدولة</span>
                        <span className={`fd-lim ${fdData.country.trim() ? 'ok' : ''}`} dir="rtl">
                          {fdData.country.trim() ? 'تم التحديد ✓' : 'دول العالم'}
                        </span>
                      </label>
                      <CountryPicker
                        id="fd-country"
                        value={fdData.country}
                        onChange={(val) => fdUpdateField('country', val)}
                        onBlur={() => setFdErr((p) => ({ ...p, country: fdData.country ? fdValidateField('country') : '' }))}
                      />
                      <em className="fd-e" role="alert">{fdErr.country || ''}</em>
                    </div>

                    <div className={`fd-f w ${fdErr.city ? 'bad' : fdData.city.trim() ? 'ok' : ''}`} data-k="city">
                      <label htmlFor="fd-city">
                        <span>المدينة</span>
                        <span className={limClass(fdData.city.length, FD_LIMITS.city, Boolean(fdData.city.trim()))}>
                          {fdData.city.length} / {FD_LIMITS.city}
                        </span>
                      </label>
                      <CityPicker
                        id="fd-city"
                        country={fdData.country}
                        value={fdData.city}
                        onChange={(val) => fdUpdateField('city', val)}
                        onBlur={() => setFdErr((p) => ({ ...p, city: fdData.city ? fdValidateField('city') : '' }))}
                      />
                      <em className="fd-e" role="alert">{fdErr.city || ''}</em>
                    </div>

                    <div className={`fd-f w ${fdErr.phone ? 'bad' : fdData.phone && !fdValidateField('phone') ? 'ok' : ''}`} data-k="phone">
                      <label htmlFor="fd-phone">
                        <span>رقم الهاتف (واتساب)</span>
                        <span className={limClass(fdData.phone.length, FD_LIMITS.phone, Boolean(fdData.phone && !fdValidateField('phone')))}>
                          {fdData.phone.length} / {FD_LIMITS.phone}
                        </span>
                      </label>
                      <div className="fd-phone-wrap">
                        <PhonePrefixBadge country={fdData.country} />
                        <input
                          id="fd-phone"
                          type="tel"
                          dir="ltr"
                          inputMode="tel"
                          maxLength={FD_LIMITS.phone}
                          autoComplete="tel"
                          placeholder={findCountryEntry(fdData.country) ? '59 000 0000' : '59 000 0000'}
                          value={fdData.phone}
                          onChange={(e) => fdUpdateField('phone', e.target.value)}
                          onBlur={() => setFdErr((p) => ({ ...p, phone: fdData.phone ? fdValidateField('phone') : '' }))}
                        />
                      </div>
                      <em className="fd-e" role="alert">{fdErr.phone || ''}</em>
                    </div>

                    <div className={`fd-f w ${fdErr.mail ? 'bad' : fdData.mail && !fdValidateField('mail') ? 'ok' : ''}`} data-k="mail">
                      <label htmlFor="fd-mail">
                        <span>البريد الإلكتروني</span>
                        <span className={limClass(fdData.mail.length, FD_LIMITS.mail, Boolean(fdData.mail && !fdValidateField('mail')))}>
                          {fdData.mail.length} / {FD_LIMITS.mail}
                        </span>
                      </label>
                      <input
                        id="fd-mail"
                        type="email"
                        dir="ltr"
                        maxLength={FD_LIMITS.mail}
                        autoComplete="email"
                        placeholder="name@example.com"
                        value={fdData.mail}
                        onChange={(e) => fdUpdateField('mail', e.target.value)}
                        onBlur={() => setFdErr((p) => ({ ...p, mail: fdData.mail ? fdValidateField('mail') : '' }))}
                      />
                      <em className="fd-e" role="alert">{fdErr.mail || ''}</em>
                    </div>

                    <div className={`fd-f w ${fdErr.password ? 'bad' : fdData.password.length >= 6 ? 'ok' : ''}`} data-k="password">
                      <label htmlFor="fd-password">
                        <span>كلمة المرور للدخول لحسابك</span>
                        <span className={limClass(fdData.password.length, FD_LIMITS.password, fdData.password.length >= 6)}>
                          {fdData.password.length} / {FD_LIMITS.password}
                        </span>
                      </label>
                      <div className="fd-pw-wrap">
                        <input
                          id="fd-password"
                          type={fdShowPass ? 'text' : 'password'}
                          dir="ltr"
                          maxLength={FD_LIMITS.password}
                          autoComplete="new-password"
                          placeholder="6 أحرف على الأقل"
                          value={fdData.password}
                          onChange={(e) => fdUpdateField('password', e.target.value)}
                          onBlur={() => setFdErr((p) => ({ ...p, password: fdData.password ? fdValidateField('password') : '' }))}
                        />
                        <button
                          type="button"
                          className="fd-eye-btn"
                          onClick={() => setFdShowPass((s) => !s)}
                          aria-label={fdShowPass ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                        >
                          {fdShowPass ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                      </div>
                      <em className="fd-e" role="alert">{fdErr.password || ''}</em>
                    </div>
                  </>
                ) : fdStepIndex === 1 ? (
                  <>
                    <div className={`fd-f ${fdErr.lvl ? 'bad' : fdData.lvl ? 'ok' : ''}`} data-k="lvl">
                      <label htmlFor="fd-lvl">المستوى الدراسي الحالي</label>
                      <select
                        id="fd-lvl"
                        value={fdData.lvl}
                        onChange={(e) => fdUpdateField('lvl', e.target.value)}
                      >
                        <option value="" disabled>اختر...</option>
                        {FD_LEVELS.map((o) => (
                          <option key={o} value={o}>{o}</option>
                        ))}
                      </select>
                      <em className="fd-e" role="alert">{fdErr.lvl || ''}</em>
                    </div>

                    <div className={`fd-f ${fdErr.prev ? 'bad' : fdData.prev ? 'ok' : ''}`} data-k="prev">
                      <label>هل سبق لك دراسة اللغة العربية؟</label>
                      <div className="fd-cs" role="radiogroup">
                        {[
                          ['نعم', 'نعم، سبق لي دراستها', 'أعرف بعض الأساسيات'],
                          ['لا', 'لا، لم أدرسها', 'أبدأ من الصفر'],
                        ].map(([v, t, s]) => (
                          <button
                            key={v}
                            type="button"
                            className={`fd-o ${fdData.prev === v ? 'sel' : ''}`}
                            role="radio"
                            aria-checked={fdData.prev === v}
                            onClick={(e) => {
                              fdUpdateField('prev', v);
                              triggerBurst(e.currentTarget, 10, 50);
                            }}
                          >
                            <i className="ck" />
                            <b>{t}</b>
                            <small>{s}</small>
                          </button>
                        ))}
                      </div>
                      <em className="fd-e" role="alert">{fdErr.prev || ''}</em>
                    </div>

                    <div className={`fd-f ${fdErr.self ? 'bad' : fdData.self ? 'ok' : ''}`} data-k="self">
                      <label>كيف تقيّم مستواك في اللغة العربية؟</label>
                      <div className="fd-cs c3" role="radiogroup">
                        {[
                          ['مبتدئ', 'مبتدئ', 'أحتاج إلى بداية كاملة'],
                          ['متوسط', 'متوسط', 'أعرف الأساسيات وأحتاج تقوية'],
                          ['جيد', 'جيد', 'أريد الإتقان والتعمّق'],
                        ].map(([v, t, s]) => (
                          <button
                            key={v}
                            type="button"
                            className={`fd-o ${fdData.self === v ? 'sel' : ''}`}
                            role="radio"
                            aria-checked={fdData.self === v}
                            onClick={(e) => {
                              fdUpdateField('self', v);
                              triggerBurst(e.currentTarget, 10, 50);
                            }}
                          >
                            <i className="ck" />
                            <b>{t}</b>
                            <small>{s}</small>
                          </button>
                        ))}
                      </div>
                      <em className="fd-e" role="alert">{fdErr.self || ''}</em>
                    </div>
                  </>
                ) : fdStepIndex === 2 ? (
                  <>
                    <div className={`fd-f ${fdErr.why ? 'bad' : fdData.why.trim().length >= 6 ? 'ok' : ''}`} data-k="why">
                      <label htmlFor="fd-why">ما سبب رغبتك في تأسيس اللغة العربية؟</label>
                      <div className="fd-chs">
                        {FD_WHY_SUGGESTIONS.map((s) => (
                          <button
                            key={s}
                            type="button"
                            className="fd-sg"
                            onClick={() => {
                              if (fdData.why.indexOf(s) >= 0) return;
                              const nextWhy = fdData.why.trim() ? `${fdData.why.trim()}، ${s}` : s;
                              fdUpdateField('why', nextWhy);
                            }}
                          >
                            + {s}
                          </button>
                        ))}
                      </div>
                      <textarea
                        id="fd-why"
                        maxLength={400}
                        placeholder="اكتب سبب رغبتك بإيجاز..."
                        value={fdData.why}
                        onChange={(e) => fdUpdateField('why', e.target.value)}
                      />
                      <em className="fd-e" role="alert">{fdErr.why || ''}</em>
                    </div>

                    <div className={`fd-f ${fdErr.imp ? 'bad' : fdData.imp.length ? 'ok' : ''}`} data-k="imp">
                      <label>ما أكثر شيء ترغب في تحسينه؟</label>
                      <div className="fd-chs">
                        {FD_IMPROVE_CHIPS.map((o) => {
                          const on = fdData.imp.includes(o);
                          return (
                            <button
                              key={o}
                              type="button"
                              className="fd-c"
                              aria-pressed={on}
                              onClick={() => {
                                let next: string[];
                                if (on) {
                                  next = fdData.imp.filter((x) => x !== o);
                                } else if (o === 'جميع الأساسيات') {
                                  next = [o];
                                } else {
                                  next = [...fdData.imp.filter((x) => x !== 'جميع الأساسيات'), o];
                                }
                                fdUpdateField('imp', next);
                              }}
                            >
                              {o}
                            </button>
                          );
                        })}
                      </div>
                      <span className="fd-h2">يمكنك اختيار أكثر من خيار</span>
                      <em className="fd-e" role="alert">{fdErr.imp || ''}</em>
                    </div>
                  </>
                ) : fdStepIndex === 3 ? (
                  <>
                    <div className={`fd-f ${fdErr.mode ? 'bad' : fdData.mode ? 'ok' : ''}`} data-k="mode">
                      <label>هل تفضّل الدراسة عن بُعد أم حضورياً؟</label>
                      <div className="fd-cs" role="radiogroup">
                        {[
                          ['عن بُعد', 'عن بُعد', 'دروس مباشرة عبر الإنترنت'],
                          ['حضوري', 'حضورياً', 'في قاعة الدراسة'],
                        ].map(([v, t, s]) => (
                          <button
                            key={v}
                            type="button"
                            className={`fd-o ${fdData.mode === v ? 'sel' : ''}`}
                            role="radio"
                            aria-checked={fdData.mode === v}
                            onClick={(e) => {
                              fdUpdateField('mode', v);
                              triggerBurst(e.currentTarget, 10, 50);
                            }}
                          >
                            <i className="ck" />
                            <b>{t}</b>
                            <small>{s}</small>
                          </button>
                        ))}
                      </div>
                      <em className="fd-e" role="alert">{fdErr.mode || ''}</em>
                    </div>

                    <div className={`fd-f ${fdErr.times ? 'bad' : fdData.times.length ? 'ok' : ''}`} data-k="times">
                      <label>ما الأوقات المناسبة لك؟</label>
                      <div className="fd-chs">
                        {FD_TIME_CHIPS.map((o) => {
                          const on = fdData.times.includes(o);
                          return (
                            <button
                              key={o}
                              type="button"
                              className="fd-c"
                              aria-pressed={on}
                              onClick={() => {
                                const next = on ? fdData.times.filter((x) => x !== o) : [...fdData.times, o];
                                fdUpdateField('times', next);
                              }}
                            >
                              {o}
                            </button>
                          );
                        })}
                      </div>
                      <span className="fd-h2">اختر وقتاً واحداً أو أكثر</span>
                      <em className="fd-e" role="alert">{fdErr.times || ''}</em>
                    </div>

                    <div className={`fd-f ${fdErr.days ? 'bad' : fdData.days ? 'ok' : ''}`} data-k="days">
                      <label>كم يوماً ترغب بالدراسة أسبوعياً؟</label>
                      <div className="fd-dys">
                        {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                          <button
                            key={n}
                            type="button"
                            className="fd-dy"
                            aria-pressed={fdData.days === String(n)}
                            onClick={() => fdUpdateField('days', String(n))}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                      <span className="fd-h2">عدد الأيام في الأسبوع</span>
                      <em className="fd-e" role="alert">{fdErr.days || ''}</em>
                    </div>
                  </>
                ) : fdStepIndex === 4 ? (
                  <div className={`fd-f ${fdData.note.trim() ? 'ok' : ''}`} data-k="note">
                    <label htmlFor="fd-note">
                      هل لديك أي ملاحظات أو طلبات ترغب بإضافتها؟
                      <em>اختياري</em>
                    </label>
                    <textarea
                      id="fd-note"
                      maxLength={500}
                      placeholder="اكتب ملاحظاتك هنا، أو اتركها فارغة..."
                      value={fdData.note}
                      onChange={(e) => fdUpdateField('note', e.target.value)}
                    />
                    <em className="fd-e" role="alert" />
                  </div>
                ) : (
                  <>
                    {[
                      {
                        idx: 0,
                        title: 'المعلومات الشخصية',
                        rows: [
                          { l: 'الاسم الكامل', v: fdData.name },
                          { l: 'العمر', v: fdData.age },
                          { l: 'الدولة', v: fdData.country },
                          { l: 'المدينة', v: fdData.city },
                          { l: 'رقم الهاتف (واتساب)', v: fdData.phone },
                          { l: 'البريد الإلكتروني', v: fdData.mail },
                        ],
                      },
                      {
                        idx: 1,
                        title: 'المعلومات التعليمية',
                        rows: [
                          { l: 'المستوى الدراسي الحالي', v: fdData.lvl },
                          { l: 'هل سبق لك دراسة اللغة العربية؟', v: fdData.prev },
                          { l: 'كيف تقيّم مستواك في اللغة العربية؟', v: fdData.self },
                        ],
                      },
                      {
                        idx: 2,
                        title: 'الهدف من التعلّم',
                        rows: [
                          { l: 'ما سبب رغبتك في تأسيس اللغة العربية؟', v: fdData.why, full: true },
                          { l: 'ما أكثر شيء ترغب في تحسينه؟', v: fdData.imp.join('، ') },
                        ],
                      },
                      {
                        idx: 3,
                        title: 'معلومات الدراسة',
                        rows: [
                          { l: 'هل تفضّل الدراسة عن بُعد أم حضورياً؟', v: fdData.mode },
                          { l: 'ما الأوقات المناسبة لك؟', v: fdData.times.join('، ') },
                          { l: 'كم يوماً ترغب بالدراسة أسبوعياً؟', v: fdData.days ? `${fdData.days} أيام` : '' },
                        ],
                      },
                      {
                        idx: 4,
                        title: 'ملاحظات إضافية',
                        rows: [
                          { l: 'هل لديك أي ملاحظات أو طلبات؟', v: fdData.note, full: true },
                        ],
                      },
                    ].map((sec) => (
                      <div key={sec.idx} className="fd-rs">
                        <div className="fd-rh">
                          <span>{sec.title}</span>
                          <button type="button" onClick={() => fdGoStep(sec.idx, -1)}>تعديل</button>
                        </div>
                        <dl>
                          {sec.rows.map((r) => (
                            <div key={r.l} className={r.full ? 'full' : undefined}>
                              <dt>{r.l}</dt>
                              <dd>{r.v || '—'}</dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    ))}

                    <button
                      type="button"
                      className={`fd-ck ${fdAgreeBad ? 'bad' : ''}`}
                      role="checkbox"
                      aria-checked={fdAgree}
                      onClick={() => {
                        setFdAgree((a) => !a);
                        setFdAgreeBad(false);
                      }}
                    >
                      <i>✓</i>
                      <span>أُقرّ بصحة البيانات المُدخلة، وأوافق على تواصل فريق أرض اللغة معي بخصوص برنامج التأسيس.</span>
                    </button>

                    {fdSubmitErr && (
                      <div className="fd-err-banner" role="alert">
                        <span>{fdSubmitErr}</span>
                        {fdSubmitErr.includes('مسجّل') && (
                          <button
                            type="button"
                            onClick={() => {
                              setLoginEmail(fdData.mail);
                              setLoginOpen(true);
                            }}
                            style={{ marginInlineStart: 10, textDecoration: 'underline', background: 'none', border: 0, fontWeight: 900, cursor: 'pointer', color: '#0a1f5c' }}
                          >
                            تسجيل الدخول بهذا البريد ←
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              <footer className="fd-ft">
                <button type="button" className="fd-b gh" onClick={fdBackClick}>
                  <b>→</b>
                  <span>{fdStepIndex <= 0 ? 'رجوع' : 'السابق'}</span>
                </button>
                <button
                  type="button"
                  className={`fd-b gold fd-next ${fdBusy ? 'load' : ''}`}
                  onClick={fdNextClick}
                  data-testid="button-fd-next"
                >
                  <span>{fdStepIndex === 5 ? 'إرسال الطلب' : 'التالي'}</span>
                  <b>←</b>
                </button>
              </footer>
            </div>
          </div>
        </div>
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
            <a href="#foundation">التأسيس</a>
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
            <div className="hi">مرحباً بكم في</div>
            <h1>
              {platformName}
              <span>تقرّبك من العربية</span>
            </h1>
            <span className="tag">منصة عربية للتعلّم من قلب فلسطين</span>
            <p>
              {tagline || (
                <>
                  تعلّم النحو والبلاغة والقراءة بقيادة المعلم <b>{teacherName}</b>، بدروس واضحة وواجبات واختبارات تفاعلية.
                </>
              )}
            </p>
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
                <span className="hp-t">
                  <small>المنهج</small>
                  <strong>الفلسطيني</strong>
                </span>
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
                <span className="hp-t">
                  <small>المنهج</small>
                  <strong>الخليجي</strong>
                </span>
              </button>
            </div>
            <button
              type="button"
              className={`hp-fnd ${cur === 'foundation' ? 'on' : ''}`}
              aria-pressed={cur === 'foundation'}
              onClick={() => runStage('foundation')}
              data-testid="button-hero-foundation"
            >
              <span className="hp-fnd-ico" aria-hidden="true">
                <FoundationEmblem />
              </span>
              <span className="hp-fnd-t">
                <small>من الصفر إلى الإتقان · 10 مستويات</small>
                <strong>التأسيس الشامل في اللغة العربية</strong>
              </span>
              <span className="hp-fnd-go">ابدأ التأسيس ←</span>
            </button>
            <div className="cta">
              <button type="button" className="btn gold" onClick={() => runStage('pal')} data-testid="button-hero-register">
                ابدأ رحلتك الآن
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
            {cur !== 'gulf' ? (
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

        {/* FOUNDATION FROM SCRATCH */}
        <section id="foundation" className="lat sn-rich sn-foundation">
          <div className="wrap">
            <div className="head">
              <span className="sn-eyebrow2">التأسيس من الصفر | ١٠ مستويات · ١٢٤ درساً</span>
              <h2>تأسيس اللغة العربية من جذورها — من الحروف إلى الإعراب والبلاغة</h2>
            </div>
            <p className="sn-section-lead">
              لا تحتاج إلى خلفية سابقة: يبني برنامج التأسيس لغتك العربية من الصفر عبر ١٠ مستويات متدرّجة
              و١٢٤ درساً؛ تبدأ بالحروف والحركات والتنوين والمدود، ثم الجملة والنحو والصرف والإملاء
              والقراءة والتعبير والبلاغة والعروض والأدب — بشرح مبسّط وتدريبات واختبارات.
            </p>
            <div className="sn-levels-grid">
              {HOME_LEVELS.map((lvl) => (
                <article key={lvl.n} className="sn-level-card">
                  <span className="sn-level-num">المستوى {lvl.n}</span>
                  <h3>{lvl.title}</h3>
                  <p>{lvl.desc}</p>
                  <span className="sn-level-count">{lvl.count}</span>
                </article>
              ))}
            </div>
            <div className="sn-foundation-actions">
              <button type="button" className="btn gold" onClick={() => runStage('foundation')} data-testid="button-foundation-register">
                📖 ابدأ التسجيل في التأسيس الآن ←
              </button>
              <button type="button" className="btn pri" onClick={() => setPlansModalMode('plans')} data-testid="button-home-plans">
                💎 الخطط الشهرية
              </button>
              <button type="button" className="btn out" onClick={() => setPlansModalMode('support')} data-testid="button-home-support">
                🎧 الدعم الفني
              </button>
              <a className="sn-inline-link" href="/arabic-foundation.html">
                خريطة التأسيس الكاملة
              </a>
              <a className="sn-inline-link" href="/arabic-reading-writing.html">
                القراءة والكتابة من الصفر
              </a>
              <a className="sn-inline-link" href="/arabic-nahw.html">
                النحو والإعراب من الصفر
              </a>
            </div>
          </div>
        </section>

        {/* ABOUT / RICH SEO CONTENT */}
        <section id="about-site" className="lat sn-rich alt">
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
                  في السعودية والإمارات والكويت وقطر والبحرين وسلطنة عُمان والأردن وسوريا ولبنان والعراق ومصر والعالم.
                </p>
                <p>
                  تجمع المنصة بين <strong>تأسيس اللغة العربية من الصفر</strong> — ١٠ مستويات و١٢٤ درساً من الحروف
                  والحركات إلى النحو والصرف والإملاء والقراءة والتعبير والبلاغة والعروض والأدب — وبين المنهج
                  المدرسي والشرح التفاعلي المبسّط: كتب اللغة العربية للمنهاج الفلسطيني للصفوف من السابع حتى
                  الحادي عشر بنسخة PDF، ووحدات تعليمية، وواجبات واختبارات إلكترونية تُصحَّح فوراً، وشهادة إنجاز
                  تحفّز الطالب على الاستمرار.
                </p>
                <p>
                  سواء كنت تبحث عن <strong>موقع لتعليم اللغة العربية</strong> لابنك في المرحلة الابتدائية أو
                  الإعدادية، أو طالب ثانوية يراجع قواعد الإعراب والبلاغة قبل الامتحان، أو ولي أمر في الخليج
                  أو الشام يريد تأسيساً قوياً باللغة العربية من جذورها، ستجد في أرض اللغة مساراً واضحاً يبدأ من مستواك.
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
        <section id="curricula" className="sn-rich">
          <div className="wrap">
            <div className="head">
              <h2>مسارات تعليم اللغة العربية: تأسيس من الصفر، قراءة وكتابة، نحو، ومناهج مدرسية</h2>
            </div>
            <p className="sn-section-lead">
              اختر المسار الذي يناسبك: برنامج تأسيس من الصفر، أو القراءة والكتابة، أو النحو والإعراب، أو
              المنهج الفلسطيني بكتبه المعتمدة، إضافة إلى دليل شامل لطلاب السعودية والإمارات والكويت وقطر
              والبحرين وعُمان والأردن وسوريا ولبنان والعراق.
            </p>
            <div className="sn-region-grid">
              <a className="sn-region-card" href="/arabic-foundation.html">
                <span className="sn-r-ico" aria-hidden="true">🌱</span>
                <h3>تأسيس اللغة العربية من الصفر</h3>
                <p>١٠ مستويات و١٢٤ درساً: من الحروف والحركات إلى النحو والصرف والإملاء والبلاغة والعروض والأدب.</p>
                <span className="sn-r-more">خريطة التأسيس ←</span>
              </a>
              <a className="sn-region-card" href="/arabic-reading-writing.html">
                <span className="sn-r-ico" aria-hidden="true">🔤</span>
                <h3>القراءة والكتابة من الصفر</h3>
                <p>الحروف والحركات والتنوين والمدود والهمزات وعلامات الترقيم، مع تدريبات على القراءة والكتابة السليمة.</p>
                <span className="sn-r-more">ابدأ من الحرف ←</span>
              </a>
              <a className="sn-region-card" href="/arabic-nahw.html">
                <span className="sn-r-ico" aria-hidden="true">🧩</span>
                <h3>النحو والإعراب من الصفر</h3>
                <p>أقسام الكلمة والجملة، المرفوعات والمنصوبات والمجرورات، النواسخ والتوابع، وإعراب الجمل خطوة بخطوة.</p>
                <span className="sn-r-more">تعلّم الإعراب ←</span>
              </a>
              <a className="sn-region-card" href="/arabic-palestine.html">
                <span className="sn-r-ico" aria-hidden="true">🕌</span>
                <h3>المنهج الفلسطيني</h3>
                <p>اللغة العربية والقرآن الكريم للصفوف السابع حتى الحادي عشر (أدبي وعلمي) بكتب PDF واختبارات.</p>
                <span className="sn-r-more">تفاصيل المنهج ←</span>
              </a>
              <a className="sn-region-card" href="/arabic-kids.html">
                <span className="sn-r-ico" aria-hidden="true">🧒</span>
                <h3>تعليم العربية للأطفال</h3>
                <p>بداية متدرّجة للصغار: الحروف والحركات والقراءة والكتابة والجملة البسيطة بمتابعة ولي الأمر.</p>
                <span className="sn-r-more">رحلة الطفل ←</span>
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

        {/* COUNTRIES */}
        <section id="countries" className="sn-rich alt">
          <div className="wrap">
            <div className="head">
              <h2>تعليم اللغة العربية أونلاين في الخليج والشام والعراق</h2>
            </div>
            <p className="sn-section-lead">
              أرض اللغة تخدم الطلاب العرب في كل دولة: تأسيس من الصفر ومهارات اللغة العربية المشتركة
              (النحو والصرف والإملاء والبلاغة والقراءة والتعبير) مع دليل خاص لكل دولة.
            </p>
            <div className="sn-country-grid">
              {HOME_COUNTRIES.map((c) => (
                <a key={c.href} className="sn-country-card" href={c.href}>
                  <span className="sn-c-ico" aria-hidden="true">{c.ico}</span>
                  <strong>{c.name}</strong>
                  <small>{c.note}</small>
                </a>
              ))}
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
                <h3>اختر مسارك ومستواك</h3>
                <p>ابدأ من التأسيس إن كان الأساس ضعيفاً، أو اختر المنهج الفلسطيني أو الخليجي وصفّك الدراسي.</p>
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
            <div className="sn-footer-col">
              <strong>التأسيس والمهارات</strong>
              <a href="/arabic-foundation.html">تأسيس اللغة العربية من الصفر</a>
              <a href="/arabic-reading-writing.html">القراءة والكتابة من الصفر</a>
              <a href="/arabic-nahw.html">النحو والإعراب من الصفر</a>
              <a href="/arabic-kids.html">تعليم العربية للأطفال</a>
              <a href="/arabic-grammar.html">النحو والبلاغة والإملاء</a>
              <a href="/learn-arabic.html">تعليم اللغة العربية أونلاين</a>
            </div>
            <div className="sn-footer-col">
              <strong>الدول</strong>
              <a href="/arabic-palestine.html">فلسطين — المنهج الفلسطيني</a>
              <a href="/arabic-saudi.html">السعودية</a>
              <a href="/arabic-uae.html">الإمارات</a>
              <a href="/arabic-kuwait.html">الكويت</a>
              <a href="/arabic-qatar.html">قطر</a>
              <a href="/arabic-bahrain.html">البحرين</a>
              <a href="/arabic-oman.html">سلطنة عُمان</a>
              <a href="/arabic-jordan.html">الأردن</a>
              <a href="/arabic-syria.html">سوريا</a>
              <a href="/arabic-lebanon.html">لبنان</a>
              <a href="/arabic-iraq.html">العراق</a>
              <a href="/arabic-gulf.html">دليل الخليج العربي</a>
            </div>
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
      <PlansAndSupportModal
        open={plansModalMode !== null}
        initialMode={plansModalMode || 'plans'}
        prefill={{ name: fdData.name, email: fdData.mail, phone: fdData.phone }}
        onClose={() => setPlansModalMode(null)}
      />
    </div>
  );
}
