import { useLocation } from 'wouter';
import { SpIcon, buildPalSceneSvg, gradeNumberFromLabel } from './StudentPortalIcons';
import { computeLevel, useStudentPortal } from './StudentPortalShell';
import { getDailyGoalXp } from '../lib/focus-goals';

export type NewStudentDashboardProps = {
  studentName: string;
  grade: string;
  curriculum?: string;
  foundationEnabled?: boolean;
  accountLocked?: boolean;
  foundationStatus?: string;
  foundationRejectionReason?: string;
  foundationIntake?: any;
  portalSections?: string[];
  teacherName?: string;
  teacherBio?: string;
  teacherImageUrl?: string;
  platformName?: string;
  semester: string;
  progress: number;
  completedLessons: number;
  book?: {
    title: string;
    coverUrl: string;
    pdfUrl: string;
    term: string;
  } | null;
  courses: Array<{
    id: string;
    title: string;
    description?: string;
    lessons?: number;
    duration?: string;
    progress?: number;
  }>;
  announcements: Array<{
    id: string;
    title: string;
    body: string;
    date: string;
  }>;
  pendingNotebooksCount: number;
  activeExamsCount: number;
};

function Ring({ p, size = 130, width = 12 }: { p: number; size?: number; width?: number }) {
  const r = (size - width) / 2;
  const C = 2 * Math.PI * r;
  const offset = C * (1 - Math.min(100, Math.max(0, p)) / 100);
  return (
    <div className="sp-ring-visual" style={{ width: `${size}px`, height: `${size}px` }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--soft)" strokeWidth={width} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={width}
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 1.2s cubic-bezier(.2,.8,.2,1)' }}
        />
      </svg>
      <b>{p}%</b>
    </div>
  );
}

const DL = 'سحنثرخج';

function FoundationTeacherCard({
  teacherName,
  teacherBio,
  teacherImageUrl,
  platformName,
  onSupport,
  onPlans,
}: {
  teacherName?: string;
  teacherBio?: string;
  teacherImageUrl?: string;
  platformName?: string;
  onSupport: () => void;
  onPlans: () => void;
}) {
  const name = teacherName || 'المعلم أحمد يحيى الأسطل';
  const bio =
    teacherBio ||
    'معلم اللغة العربية ومؤسس برنامج التأسيس الشامل في منصة أرض اللغة. يتابع تقدمك مستوىً بمستوى في القراءة، الكتابة، الإملاء، والنحو من الصفر حتى الإتقان.';
  const img = teacherImageUrl || '/teacher-ahmed.jpg';
  return (
    <div className="sp-fnd-teacher rv on" data-testid="foundation-teacher-card">
      <img
        src={img}
        alt={name}
        className="sp-fnd-teacher__img"
        onError={(e) => {
          (e.currentTarget as HTMLImageElement).src = '/images/logo.webp';
        }}
      />
      <div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginBottom: '6px' }}>
          <span className="bg y">معلم التأسيس والمشرف المباشر</span>
          <span className="bg">{platformName || 'منصة أرض اللغة'}</span>
        </div>
        <h3 style={{ fontSize: '1.25rem', fontWeight: 900, margin: '4px 0 6px' }}>{name}</h3>
        <p style={{ color: 'var(--muted)', fontSize: '.92rem', lineHeight: 1.85, margin: 0 }}>{bio}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px' }}>
          <span className="bg ok">١٠ مستويات متدرجة</span>
          <span className="bg">١٢٤ درساً تفاعلياً</span>
          <span className="bg">متابعة وتقييم مباشر</span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '14px' }}>
          <button type="button" className="btn sm" onClick={onSupport}>
            <SpIcon name="help" /> تواصل مع المعلم والدعم
          </button>
          <button type="button" className="btn sm gh" onClick={onPlans}>
            <SpIcon name="trophy" /> عرض الخطط الشهرية
          </button>
        </div>
      </div>
    </div>
  );
}

export function NewStudentDashboard({
  studentName,
  grade,
  curriculum,
  foundationEnabled,
  accountLocked,
  foundationStatus,
  foundationRejectionReason,
  foundationIntake,
  portalSections,
  teacherName,
  teacherBio,
  teacherImageUrl,
  platformName,
  semester,
  progress,
  completedLessons,
  book,
  courses,
  announcements,
  pendingNotebooksCount,
  activeExamsCount,
}: NewStudentDashboardProps) {
  const [, setLocation] = useLocation();
  const portalCtx = useStudentPortal();
  const portal = portalCtx?.portal;
  const trackLabel = curriculum === 'التأسيس' || grade === 'التأسيس' ? 'التأسيس الشامل' : (curriculum || 'المنهج الفلسطيني');
  const isFoundationPrimary = curriculum === 'التأسيس' || grade === 'التأسيس';
  const canSee = (key: string) =>
    portalSections ? portalSections.includes(key) : isFoundationPrimary ? ['home', 'foundation', 'profile', 'plans', 'support'].includes(key) : true;
  const showFoundationCard = !accountLocked && canSee('foundation') && (isFoundationPrimary || Boolean(foundationEnabled));

  const firstName = studentName.split(' ')[0] || 'بطلنا';
  const gradeNum = gradeNumberFromLabel(grade);
  const sceneHtml = buildPalSceneSvg(gradeNum);

  if (accountLocked) {
    const isRejected = foundationStatus === 'rejected';
    return (
      <div className="space-y-6">
        {/* 1) البانر الملكي الرئيسي لحالة الحساب والبداية */}
        <div
          className="hero"
          style={{
            background: 'radial-gradient(ellipse at 50% 0%, #17398f 0%, #0a1f5c 45%, #050c24 100%)',
            border: '2px solid #d9a521',
            boxShadow: '0 24px 60px -24px rgba(5,12,36,.85)',
          }}
        >
          <span className="gn" style={{ color: 'rgba(247,215,116,.14)' }}>ض</span>
          <div className="pt">
            {Array.from({ length: 12 }, (_, i) => (
              <i
                key={i}
                style={{
                  left: `${i * 8 + 4}%`,
                  '--s': `${6 + (i % 4) * 2}s`,
                  '--dl': `-${i * 1.1}s`,
                } as React.CSSProperties}
              />
            ))}
          </div>
          <span
            className="tag"
            style={{
              background: isRejected ? 'rgba(239,68,68,.2)' : 'rgba(247,215,116,.16)',
              color: isRejected ? '#fecaca' : '#f7d774',
              borderColor: 'rgba(247,215,116,.45)',
            }}
          >
            <SpIcon name="lock" />
            {isRejected ? 'حالة الطلب: لم يتم القبول بعد' : 'حالة الطلب: قيد مراجعة الأستاذ'}
            {foundationIntake?.requestRef ? ` · ${foundationIntake.requestRef}` : ''}
          </span>
          <h1 style={{ color: '#fff' }}>مرحباً بك يا {firstName} في بوابة أرض اللغة</h1>
          <p style={{ color: '#cfdcff' }}>
            {isRejected
              ? (foundationRejectionReason || 'تم مراجعة طلبك من المعلم، ويمكنك التواصل مع الدعم الفني لتوضيح التفاصيل أو تعديل المسار.')
              : 'تم إرسال استمارة التأسيس الخاصة بك بنجاح إلى الأستاذ. حسابك جاهز الآن للاطّلاع على ملفك الشخصي والخطط الشهرية والتواصل مع الدعم الفني ريثما يتم تفعيل الدروس.'}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            <button
              type="button"
              className="btn"
              style={{ background: 'linear-gradient(180deg,#f7d774,#d9a521)', color: '#2b1f00', fontWeight: 900 }}
              onClick={() => portalCtx?.openPlansSupport('plans')}
              data-testid="button-locked-home-plans"
            >
              <SpIcon name="trophy" /> الخطط الشهرية والأسعار
            </button>
            <button
              type="button"
              className="btn"
              style={{ background: '#fff', color: '#071538', fontWeight: 900 }}
              onClick={() => portalCtx?.openPlansSupport('support')}
              data-testid="button-locked-home-support"
            >
              <SpIcon name="help" /> التحدّث مع الدعم الفني
            </button>
            <button
              type="button"
              className="btn gh"
              style={{ color: '#f7d774', borderColor: 'rgba(247,215,116,.5)' }}
              onClick={() => setLocation('/student/profile')}
              data-testid="button-locked-home-profile"
            >
              <SpIcon name="user" /> فتح ملفي الشخصي
            </button>
          </div>
        </div>

        {/* 2) شريط المؤشرات السريع */}
        <div className="stats">
          <div className="st rv on">
            <b>{foundationIntake?.requestRef || 'TA-NEW'}</b>
            <span>رقم الطلب المرجعي</span>
          </div>
          <div className="st rv on">
            <b>{isRejected ? 'موقوف' : 'قيد المراجعة'}</b>
            <span>حالة القبول</span>
          </div>
          <div className="st rv on">
            <b>{foundationIntake?.arabicSelfLevel || 'التأسيس'}</b>
            <span>تقييمك الحالي</span>
          </div>
          <div className="st rv on">
            <b>مفتوح 24/7</b>
            <span>الدعم والملف الشخصي</span>
          </div>
        </div>

        {/* بطاقة المعلم الكاملة */}
        <FoundationTeacherCard
          teacherName={teacherName}
          teacherBio={teacherBio}
          teacherImageUrl={teacherImageUrl}
          platformName={platformName}
          onSupport={() => portalCtx?.openPlansSupport('support')}
          onPlans={() => portalCtx?.openPlansSupport('plans')}
        />

        {/* 3) فقرات البداية: خريطة رحلتك خطوة بخطوة */}
        <div className="card rv on" style={{ padding: '24px' }}>
          <div className="sec" style={{ margin: '0 0 16px' }}>
            <div>
              <h2>كيف تبدأ دراستك في برنامج التأسيس؟</h2>
              <small style={{ color: 'var(--muted)' }}>خطوات منظّمة من لحظة التسجيل حتى فتح المستويات العشرة</small>
            </div>
            <span className="bg y">{trackLabel}</span>
          </div>

          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            {[
              {
                n: '١',
                title: 'إرسال طلب التأسيس ✓',
                desc: 'وصلت بياناتك التعليمية وهدفك وأوقاتك المفضّلة بنجاح إلى لوحة المعلم.',
                done: true,
              },
              {
                n: '٢',
                title: isRejected ? 'مراجعة حالة الطلب' : 'مراجعة وقبول الأستاذ ⏳',
                desc: isRejected
                  ? 'يمكنك التواصل مع الدعم الفني لمعرفة سبب الرفض أو تحديث بياناتك.'
                  : 'يراجع الأستاذ مستواك ويحدّد المستويات المناسبة لبدء انطلاقتك.',
                done: false,
              },
              {
                n: '٣',
                title: 'اختيار الخطة عبر الدعم الفني',
                desc: 'اطّلع على الخطط الشهرية وتحدّث مع الدعم الفني لتفعيل اشتراكك مباشرة.',
                done: false,
              },
              {
                n: '٤',
                title: 'فتح مستويات التأسيس الـ ١٠',
                desc: 'عند القبول والتفعيل تُفتح جميع الدروس والملفات والتدريبات داخل حسابك فوراً.',
                done: false,
              },
            ].map((step) => (
              <div
                key={step.n}
                className="card"
                style={{
                  border: step.done ? '2px solid #16a34a' : '1.5px solid var(--line)',
                  background: step.done ? 'rgba(22,163,74,.06)' : undefined,
                }}
              >
                <span className={`bg ${step.done ? 'ok' : ''}`} style={{ marginBottom: '8px', display: 'inline-block' }}>
                  المرحلة {step.n}
                </span>
                <h3>{step.title}</h3>
                <p style={{ marginTop: '6px', color: 'var(--muted)', fontSize: '.88rem', lineHeight: 1.7 }}>
                  {step.desc}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* 4) معاينة أقسام المنصة المغلقة حالياً */}
        <div className="sec rv on">
          <h2>أقسام المنصة (تُفتح فور القبول والتفعيل)</h2>
          <span className="bg">
            <SpIcon name="lock" /> محتوى مغلق
          </span>
        </div>
        <div className="grid">
          {[
            { title: 'مستويات التأسيس الـ ١٠', desc: '١٢٤ درساً متدرجاً في القراءة والكتابة والإملاء والنحو والبلاغة.', tag: '١٠ مستويات' },
            { title: 'الفيديوهات والملفات التفاعلية', desc: 'شروحات مرئية وأوراق عمل PDF ومواقع وتدريبات تفاعلية.', tag: 'شامل' },
            { title: 'الواجبات والاختبارات الذكية', desc: 'تقييمات دورية وواجبات بتصحيح فوري ومتابعة مستمرة.', tag: 'متابعة حية' },
            { title: 'ملفي الشخصي وبطاقة الطالب', desc: 'قسم الملف الشخصي مفتوح لك الآن لمراجعة بياناتك وطلبك وتعديلها.', tag: 'مفتوح الآن', open: true },
          ].map((box) => (
            <div
              key={box.title}
              className="card rv on qt"
              style={{ opacity: box.open ? 1 : 0.82, borderColor: box.open ? '#d9a521' : undefined }}
              onClick={() => (box.open ? setLocation('/student/profile') : portalCtx?.openPlansSupport('plans'))}
            >
              <div className="ib">
                <SpIcon name={box.open ? 'user' : 'lock'} />
              </div>
              <span className={`bg ${box.open ? 'y' : ''}`} style={{ float: 'left' }}>
                {box.tag}
              </span>
              <h3>{box.title}</h3>
              <p>{box.desc}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const streak = portal?.profile?.streak ?? 1;
  const xp = portal?.profile?.xp ?? 0;
  const lvl = computeLevel(xp);
  const todayMin = (portal?.profile?.today_minutes ?? 0) + (portalCtx?.focusTimer.sessionId && !portalCtx.focusTimer.completionId
    ? Math.floor(Math.max(0, portalCtx.focusTimer.duration * 60 - portalCtx.focusTimer.remaining) / 60)
    : 0);
  const goalMin = portal?.profile?.daily_goal_minutes ?? 0;
  const goalPct = goalMin ? Math.min(100, Math.round((todayMin / goalMin) * 100)) : 0;
  const goalXp = getDailyGoalXp(goalMin);
  const awardedGoalXp = portal?.dailyGoalStatus?.awardedXpToday ?? 0;
  const isGoalRewarded = goalMin > 0 && awardedGoalXp >= goalXp;
  const showLeaderboard = portal?.profile?.privacy_leaderboard !== false;
  const leaderboard = portal?.leaderboard ?? [];
  const meIdx = leaderboard.findIndex((x) => x.isMe);
  const myHonorXp = meIdx >= 0 ? leaderboard[meIdx].xp : 0;
  const topDiff = leaderboard.length && meIdx > 0 ? Math.max(0, leaderboard[0].xp - myHonorXp) : 0;

  return (
    <>
      {/* HERO */}
      {isFoundationPrimary ? (
        <div className="sp-fnd-hero">
          <div className="sp-fnd-hero__content">
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                background: 'rgba(251,191,36,.16)',
                border: '1px solid rgba(251,191,36,.42)',
                color: '#fde68a',
                padding: '4px 14px',
                borderRadius: '99px',
                fontSize: '.8rem',
                fontWeight: 800,
                backdropFilter: 'blur(6px)',
              }}
            >
              <SpIcon name="ly" /> أهلاً بك يا {firstName} · مسار التأسيس الشامل
            </span>
            <h1 style={{ fontSize: 'clamp(1.45rem,3vw,2.15rem)', margin: '10px 0 6px', color: '#fff', lineHeight: 1.35, textShadow: '0 4px 18px rgba(0,0,0,.55)' }}>
              رحلتك في التأسيس الشامل تبدأ من هنا
            </h1>
            <p style={{ color: 'rgba(226,232,240,.92)', fontSize: '.94rem', maxWidth: '580px', lineHeight: 1.75, margin: '0 auto', textShadow: '0 2px 10px rgba(0,0,0,.55)' }}>
              ١٠ مستويات متدرجة و١٢٤ درساً تفاعلياً في القراءة والكتابة والإملاء والنحو بإشراف{' '}
              {teacherName || 'المعلم أحمد يحيى الأسطل'}.
            </p>
            {canSee('foundation') ? (
              <button
                type="button"
                className="btn"
                style={{ marginTop: '14px', background: 'linear-gradient(180deg,#f7d774,#d9a521)', color: '#1b1400' }}
                onClick={() => setLocation('/student/foundation')}
                data-testid="button-open-foundation"
              >
                <SpIcon name="ly" /> ابدأ مستويات التأسيس
              </button>
            ) : (
              <button
                type="button"
                className="btn"
                style={{ marginTop: '14px', background: 'linear-gradient(180deg,#f7d774,#d9a521)', color: '#1b1400' }}
                onClick={() => setLocation('/student/profile')}
              >
                <SpIcon name="user" /> فتح ملفي الشخصي
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="hero">
          <span className="gn">{gradeNum}</span>
          <div className="pt">
            {Array.from({ length: 14 }, (_, i) => (
              <i
                key={i}
                style={{
                  left: `${i * 7 + 3}%`,
                  '--s': `${6 + (i % 5) * 2}s`,
                  '--dl': `-${i * 1.3}s`,
                } as React.CSSProperties}
              />
            ))}
          </div>
          <div
            style={{ position: 'absolute', inset: 'auto 0 0 0', width: '100%', height: '78%', zIndex: -1, pointerEvents: 'none' }}
            dangerouslySetInnerHTML={{ __html: sceneHtml }}
          />
          <span className="tag">
            <SpIcon name="lg" />
            أهلاً بك يا {firstName}
          </span>
          <h1>واصل رحلتك مع لغة الضاد</h1>
          <p>خطوة جادة اليوم تصنع تفوقك. وحداتك ودفترك وواجباتك واختباراتك في مكان واحد.</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            {showFoundationCard && (
              <button
                type="button"
                className="btn"
                onClick={() => setLocation('/student/foundation')}
                data-testid="button-open-foundation"
              >
                <SpIcon name="ly" /> مسار التأسيس
              </button>
            )}
            <button type="button" className="btn" onClick={() => setLocation('/student/courses')} data-testid="button-learning-plan">
              <SpIcon name="book" /> تصفح خطتي الدراسية
            </button>
          </div>
        </div>
      )}

      {/* STATS */}
      <div className="stats">
        <div className="st rv">
          <b>{progress}%</b>
          <span>التقدم العام</span>
        </div>
        <div className="st rv">
          <b>{completedLessons}</b>
          <span>دروس منجزة</span>
        </div>
        <div className="st rv">
          <b>{isFoundationPrimary ? '10' : courses.length}</b>
          <span>{isFoundationPrimary ? 'مستويات التأسيس' : 'وحدات متاحة'}</span>
        </div>
        <div className="st rv">
          <b>{announcements.length}</b>
          <span>رسائل المعلم</span>
        </div>
      </div>

      {/* CHIPS */}
      <div className="chips">
        <span className="chip">{grade === 'التأسيس' ? 'مسار التأسيس' : grade}</span>
        <span className="chip a">{isFoundationPrimary ? 'معتمد ومفعّل' : semester}</span>
        <span className="chip" style={{ background: 'var(--primary)' }}>
          {trackLabel}
        </span>
      </div>

      {/* QUICK TILES */}
      {isFoundationPrimary ? (
        <div className="space-y-6">
          <div className="grid">
            {[
              { key: 'foundation', path: '/student/foundation', title: 'مستويات التأسيس', sub: '١٠ مستويات متدرجة بالدروس والتدريبات والملفات', icon: 'ly', badge: 'ابدأ الآن' },
              { key: 'courses', path: '/student/courses', title: 'الوحدات التعليمية', sub: 'دروس المنهاج والوحدات المفعّلة لك', icon: 'book', badge: `${courses.length} وحدة` },
              { key: 'summaries', path: '/student/summaries', title: 'الملخصات وأوراق العمل', sub: 'ملخصات الدروس وأوراق العمل', icon: 'file', badge: 'متاح' },
              { key: 'notebook', path: '/student/notebook', title: 'دفتري', sub: 'صوّر دفترك وسلّمه', icon: 'pen', badge: pendingNotebooksCount ? `${pendingNotebooksCount} بانتظارك` : 'محدّث' },
              { key: 'assessments', path: '/student/assessments', title: 'التقييمات والاختبارات', sub: 'قياس فهمك أولاً بأول', icon: 'tg', badge: `${activeExamsCount} اختبارات` },
              { key: 'assignments', path: '/student/assignments', title: 'الواجبات', sub: 'تكليفات الأستاذ', icon: 'ck', badge: 'متاح' },
              { key: 'announcements', path: '/student/announcements', title: 'الإعلانات', sub: 'رسائل وتنبيهات الأستاذ', icon: 'bell', badge: `${announcements.length}` },
              { key: 'profile', path: '/student/profile', title: 'ملفي الشخصي', sub: 'بياناتي واستمارة التأسيس وبطاقة الطالب', icon: 'user', badge: 'محدّث' },
              { key: 'plans', action: () => portalCtx?.openPlansSupport('plans'), title: 'الخطط الشهرية', sub: 'استعراض الباقات المتاحة ومزايا المتابعة', icon: 'trophy', badge: 'الباقات' },
              { key: 'support', action: () => portalCtx?.openPlansSupport('support'), title: 'الدعم الفني', sub: 'التواصل المباشر مع المعلم وفريق المنصة', icon: 'help', badge: 'متصل' },
            ]
              .filter((q) => canSee(q.key))
              .map((q: any, i) => (
              <div
                key={q.title}
                className="card qt rv on"
                style={{ '--d': `${i * 70}ms` } as React.CSSProperties}
                onClick={() => (q.path ? setLocation(q.path) : q.action?.())}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '10px' }}>
                  <div className="ib" style={{ marginBottom: 0 }}>
                    <SpIcon name={q.icon} />
                  </div>
                  <span className="bg">{q.badge}</span>
                </div>
                <h3 style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <span>{q.title}</span>
                  <SpIcon name="ch" />
                </h3>
                <p>{q.sub}</p>
              </div>
            ))}
          </div>

          <FoundationTeacherCard
            teacherName={teacherName}
            teacherBio={teacherBio}
            teacherImageUrl={teacherImageUrl}
            platformName={platformName}
            onSupport={() => portalCtx?.openPlansSupport('support')}
            onPlans={() => portalCtx?.openPlansSupport('plans')}
          />
        </div>
      ) : (
        <div className="grid">
          {[
            ...(showFoundationCard
              ? [{ path: '/student/foundation', title: 'مستويات التأسيس', sub: 'المستويات والدروس والتدريبات', icon: 'ly', badge: 'متاح الآن' }]
              : []),
            { path: '/student/courses', title: 'وحداتي التعليمية', sub: 'الدروس التي وصلتك', icon: 'book', badge: `${courses.length} وحدة` },
            { path: '/student/notebook', title: 'دفتري', sub: 'صوّر دفترك وسلّمه', icon: 'pen', badge: pendingNotebooksCount ? `${pendingNotebooksCount} بانتظارك` : 'محدّث' },
            { path: '/student/assessments', title: 'اختباراتي', sub: 'قياس فهمك أولاً بأول', icon: 'tg', badge: `${activeExamsCount} اختبارات` },
            { path: '/student/assignments', title: 'واجباتي', sub: 'تكليفات الأستاذ', icon: 'ck', badge: 'مطلوبة' },
          ].map((q, i) => (
            <div
              key={q.path}
              className="card qt rv"
              style={{ '--d': `${i * 70}ms` } as React.CSSProperties}
              onClick={() => setLocation(q.path)}
            >
              <div className="ib">
                <SpIcon name={q.icon} />
              </div>
              <span className="bg" style={{ float: 'left' }}>
                {q.badge}
              </span>
              <h3>
                {q.title} <SpIcon name="ch" />
              </h3>
              <p>{q.sub}</p>
            </div>
          ))}
        </div>
      )}

      {/* REAL BOOK CARD */}
      {book && (
        <div className="bkc rv">
          <div className="bkv">
            {book.coverUrl ? (
              <img src={book.coverUrl} alt={book.title} />
            ) : (
              <div>
                اللغة
                <br />
                العربية
                <i />
                <small>{grade}</small>
              </div>
            )}
          </div>
          <div className="bki">
            <span className="tag">
              <SpIcon name="book" /> كتابك وفق صفك الدراسي
            </span>
            <h2>{book.title}</h2>
            <div className="mt2">
              <span>
                <SpIcon name="ly" /> {trackLabel} · {book.term}
              </span>
              <span>
                <SpIcon name="file" /> نسخة رقمية PDF
              </span>
            </div>
            <div className="ac">
              <a href={book.pdfUrl} target="_blank" rel="noreferrer" className="btn sm" data-testid="link-my-book-cover">
                <SpIcon name="book" /> اقرأ الكتاب
              </a>
              <a href={book.pdfUrl} download={`${book.title}.pdf`} className="btn sm wh">
                <SpIcon name="dn" /> تحميل PDF
              </a>
            </div>
          </div>
        </div>
      )}

      {/* DAILY STRIP: STREAK, XP LEVEL, DAILY GOAL */}
      <div className="dgs">
        <div className="card rv qt" onClick={() => setLocation('/student/profile?tab=stats')}>
          <span className="flame">
            <SpIcon name="flame" />
          </span>
          <div>
            <h3>{streak} أيام متواصلة</h3>
            <p>لا تكسر السلسلة اليوم!</p>
            <div className="wk">
              {DL.split('').map((d, i) => (
                <i key={i} className={i < streak ? 'on' : ''}>
                  {d}
                </i>
              ))}
            </div>
          </div>
        </div>

        <div className="card rv qt" onClick={() => setLocation('/student/profile?tab=ach')}>
          <span className="lvb">{lvl.n}</span>
          <div style={{ flex: 1 }}>
            <h3>
              المستوى {lvl.n} · {lvl.t}
            </h3>
            <p>{lvl.cur} / 400 نقطة للمستوى التالي</p>
            <div className="xpb">
              <i style={{ width: `${lvl.p}%` }} />
            </div>
          </div>
        </div>

        <div className="card rv qt" onClick={() => setLocation('/student/profile?tab=goals')}>
          <Ring p={goalPct} size={84} width={9} />
          <div>
            <h3>هدفك اليومي</h3>
            <p>
              {goalMin ? `${todayMin} من ${goalMin} دقيقة` : 'لا يوجد هدف يومي محدد'}
            </p>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="bg">غيّر هدفك</span>
              {goalMin > 0 && (
                <span className={`bg ${isGoalRewarded ? 'ok' : 'y'}`}>
                  {isGoalRewarded ? `✓ +${goalXp} XP` : `+${goalXp} XP`}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* PROGRESS + ANNOUNCEMENTS */}
      <div className="two">
        <div className="card rv" style={{ display: 'flex', gap: '22px', alignItems: 'center', flexWrap: 'wrap' }}>
          <Ring p={progress} />
          <div style={{ flex: 1, minWidth: '180px' }}>
            <h2>انطلاقة موفقة يا {firstName}</h2>
            <p>أنجزت {completedLessons} دروس حتى الآن، أكمل الوحدات القادمة للوصول إلى شهادة التميز.</p>
            <button type="button" className="btn sm" style={{ marginTop: '12px' }} onClick={() => setLocation('/student/courses')}>
              متابعة الدروس
            </button>
          </div>
        </div>

        <div className="card rv">
          <h3>توجيهات وإعلانات</h3>
          {announcements.length ? (
            announcements.slice(0, 3).map((a) => (
              <div
                key={a.id}
                className="it"
                style={{ padding: '10px 0', borderTop: '1px solid var(--line)', cursor: 'pointer' }}
                onClick={() => setLocation('/student/announcements')}
              >
                <span className="bg">إعلان</span> <b>{a.title}</b>
                <small style={{ display: 'block', color: 'var(--muted)' }}>{a.date}</small>
              </div>
            ))
          ) : (
            <p style={{ marginTop: '10px' }}>لا توجد إعلانات جديدة حالياً.</p>
          )}
        </div>
      </div>

      {/* HONOR BOARD (REAL LEADERBOARD) */}
      <div className="card rv hn">
        <div className="sec" style={{ margin: '0 0 10px' }}>
          <div>
            <h3>
              <SpIcon name="trophy" /> لوحة الشرف
            </h3>
            <small style={{ color: 'var(--muted)', display: 'block', marginTop: '2px' }}>
              تُحتسب النقاط أساساً من الواجبات ودفتري
            </small>
          </div>
          <span className="bg y">{grade}</span>
        </div>
        {showLeaderboard ? (
          leaderboard.length ? (
            <>
              {leaderboard.map((row, i) => (
                <div
                  key={row.id}
                  className={`lbr ${row.isMe ? 'me' : ''} ${i < 3 ? `t${i + 1}` : ''}`}
                  style={{ '--i': i } as React.CSSProperties}
                >
                  <span className="rk">{i + 1}</span>
                  <span
                    className="av"
                    style={{
                      width: '36px',
                      height: '36px',
                      fontSize: '.95rem',
                      flex: 'none',
                      ...(row.isMe ? {} : { background: 'var(--soft)', color: 'var(--primary)' }),
                    }}
                  >
                    {row.name[0]}
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <b style={{ display: 'block' }}>
                      {row.name}
                      {row.isMe ? ' (أنت)' : ''}
                    </b>
                    <small style={{ color: 'var(--muted)', fontSize: '.74rem', display: 'block' }}>
                      {row.assignCount || 0} واجب · {row.notebookCount || 0} دفتر · {row.lessonsCount || 0} درس
                    </small>
                  </div>
                  <span className="xp">
                    {row.xp} <SpIcon name="bolt" />
                  </span>
                </div>
              ))}
              <div className="gap">
                <span>
                  {meIdx === 0
                    ? 'أنت في المركز الأول، حافظ على صدارتك!'
                    : meIdx > 0
                      ? `ترتيبك ${meIdx + 1} · تبقّى ${topDiff} نقطة للمركز الأول`
                      : 'ابدأ بجمع نقاط الخبرة لتتصدر صفك!'}
                </span>
                <button type="button" className="btn sm gh" onClick={() => setLocation('/student/profile?tab=stats')}>
                  كل الإحصائيات
                </button>
              </div>
            </>
          ) : (
            <p style={{ color: 'var(--muted)', padding: '12px 0' }}>أنت أول المتفاعلين في صفك هذا الأسبوع!</p>
          )
        ) : (
          <div className="empty" style={{ padding: '24px 8px' }}>
            <SpIcon name="lock" />
            <p>أخفيت ظهورك في لوحة الشرف. فعّله من الإعدادات.</p>
            <button type="button" className="btn sm" onClick={() => setLocation('/student/profile?tab=set')}>
              فتح الإعدادات
            </button>
          </div>
        )}
      </div>

      {/* CONTINUE UNITS */}
      <div className="sec rv">
        <h2>أكمل من حيث توقفت</h2>
        <button type="button" className="btn sm gh" onClick={() => setLocation('/student/courses')}>
          عرض الكل
        </button>
      </div>
      <div className="grid">
        {courses.slice(0, 4).map((c, i) => {
          const unitProg = c.progress ?? 0;
          const colors = ['#0E7490', 'var(--g)', '#0f766e', '#3b5bb5', '#92400e', '#164E63'];
          return (
            <div key={c.id} className="card uc rv" style={{ '--d': `${i * 70}ms` } as React.CSSProperties}>
              <div className="top" style={{ background: `linear-gradient(135deg,var(--primary-dark),${colors[i % 6]})` }}>
                <svg viewBox="0 0 300 110" preserveAspectRatio="xMidYMid slice">
                  <g fill="#fff" opacity=".1">
                    <circle cx="40" cy="30" r="60" />
                    <circle cx="280" cy="100" r="70" />
                  </g>
                  <path d="M0 90q50-30 100-10t100 0 100-20v50H0z" fill="#fff" opacity=".14" />
                </svg>
                <span>الوحدة {String(i + 1).padStart(2, '0')}</span>
                <span style={{ background: '#16a34a' }}>متاحة الآن</span>
              </div>
              <h3>{c.title}</h3>
              <p>{c.description || 'دروس تفاعلية في المطالعة والقواعد والبلاغة والتعبير.'}</p>
              <div className="pb">
                <i style={{ width: `${unitProg}%` }} />
              </div>
              <div className="ft">
                <small style={{ color: 'var(--muted)' }}>
                  {c.lessons ?? 0} دروس {c.duration ? `· ${c.duration}` : ''}
                </small>
                <button type="button" className="btn sm" onClick={() => setLocation(`/student/courses/${c.id}`)}>
                  فتح الدروس
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
