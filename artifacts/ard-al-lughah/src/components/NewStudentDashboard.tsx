import { useLocation } from 'wouter';
import { SpIcon, buildPalSceneSvg, gradeNumberFromLabel } from './StudentPortalIcons';
import { computeLevel, useStudentPortal } from './StudentPortalShell';
import { getDailyGoalXp } from '../lib/focus-goals';

export type NewStudentDashboardProps = {
  studentName: string;
  grade: string;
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

export function NewStudentDashboard({
  studentName,
  grade,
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

  const firstName = studentName.split(' ')[0] || 'بطلنا';
  const gradeNum = gradeNumberFromLabel(grade);
  const sceneHtml = buildPalSceneSvg(gradeNum);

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
        <button type="button" className="btn" onClick={() => setLocation('/student/courses')} data-testid="button-learning-plan">
          <SpIcon name="book" /> تصفح خطتي الدراسية
        </button>
      </div>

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
          <b>{courses.length}</b>
          <span>وحدات متاحة</span>
        </div>
        <div className="st rv">
          <b>{announcements.length}</b>
          <span>رسائل المعلم</span>
        </div>
      </div>

      {/* CHIPS */}
      <div className="chips">
        <span className="chip">{grade}</span>
        <span className="chip a">{semester}</span>
        <span className="chip" style={{ background: 'var(--primary)' }}>
          المنهج الفلسطيني
        </span>
      </div>

      {/* 4 QUICK TILES */}
      <div className="grid">
        {[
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
                <SpIcon name="ly" /> المنهج الفلسطيني · {book.term}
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
