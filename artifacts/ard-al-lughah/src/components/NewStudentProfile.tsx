import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import * as QRCode from 'qrcode';
import { QrCode } from 'lucide-react';
import { SpIcon } from './StudentPortalIcons';
import { AVATAR_COLORS, LEVEL_NAMES, computeLevel, useStudentPortal } from './StudentPortalShell';
import {
  DAILY_GOAL_TIERS,
  FOCUS_TIMER_TIERS,
  getDailyGoalXp,
  getFocusTimerXp,
  getNextDailyGoalUpgrade,
  recommendFocusTimerMinutes,
} from '../lib/focus-goals';
import { StudyReminderCard } from './StudyReminderCard';

export type NewStudentProfileProps = {
  student: {
    id: string;
    name: string;
    email?: string;
    school?: string;
    grade: string;
    gender?: string;
    phone?: string;
    studentNumber?: string;
    curriculum?: string;
    branch?: string;
    foundationEnabled?: boolean;
    accountLocked?: boolean;
    foundationStatus?: string;
    foundationRejectionReason?: string;
    foundationIntake?: {
      requestRef?: string;
      age?: string;
      country?: string;
      city?: string;
      phone?: string;
      educationLevel?: string;
      studiedArabicBefore?: string;
      arabicSelfLevel?: string;
      learningGoal?: string;
      improvementAreas?: string[];
      studyMode?: string;
      preferredTimes?: string[];
      weeklyDays?: string;
      notes?: string;
      submittedAt?: string;
      status?: string;
      rejectionReason?: string;
    } | null;
  };
  progress: number;
  completedLessons: number;
  announcements: Array<{ id: string; title: string; body: string; date: string }>;
  onSavePhone: (phone: string) => Promise<void>;
};

const TABS: Array<[string, string, string]> = [
  ['me', 'user', 'بياناتي'],
  ['notif', 'bell', 'الإشعارات'],
  ['act', 'list', 'نشاطي'],
  ['stats', 'chart', 'إحصائياتي'],
  ['ach', 'trophy', 'إنجازاتي'],
  ['focus', 'timer', 'وقت التركيز'],
  ['notes', 'note', 'ملاحظاتي'],
  ['goals', 'tg', 'أهدافي'],
  ['set', 'tune', 'الإعدادات'],
  ['sec', 'key', 'الأمان'],
  ['help', 'help', 'المساعدة'],
];

const DAYS = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
const DL = 'سحنثرخج';

function StudentCardQr({ studentCode }: { studentCode: string }) {
  const matrix = useMemo(() => {
    const qr = QRCode.create(studentCode, { errorCorrectionLevel: 'H' }).modules;
    return { size: qr.size, data: Array.from(qr.data) };
  }, [studentCode]);
  const { size, data } = matrix;
  const inFinderZone = (x: number, y: number) =>
    (x < 8 && y < 8) || (x >= size - 8 && y < 8) || (x < 8 && y >= size - 8);
  const modules: Array<[number, number]> = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (data[y * size + x] && !inFinderZone(x, y)) modules.push([x, y]);
    }
  }
  const eyes = [[0, 0], [size - 7, 0], [0, size - 7]];
  return (
    <div className="student-card-qr-shell">
      <svg className="student-card-qr" viewBox={`0 0 ${size + 8} ${size + 8}`} role="img" aria-label={`رمز QR لرقم الطالب ${studentCode}`} shapeRendering="geometricPrecision">
        <rect width={size + 8} height={size + 8} rx="4" fill="#fff" />
        <g fill="#0b3a4a">
          {modules.map(([x, y]) => <rect key={`${x}-${y}`} x={x + 4.06} y={y + 4.06} width=".88" height=".88" rx=".3" />)}
        </g>
        {eyes.map(([x, y], i) => (
          <g key={i} transform={`translate(${x + 4} ${y + 4})`}>
            <rect width="7" height="7" rx="1.8" fill="#0b3a4a" />
            <rect x="1" y="1" width="5" height="5" rx="1.25" fill="#fff" />
            <rect x="2" y="2" width="3" height="3" rx=".8" fill="#0b3a4a" />
          </g>
        ))}
      </svg>
    </div>
  );
}

function Ring({ p, size = 120, width = 12 }: { p: number; size?: number; width?: number }) {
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
        />
      </svg>
      <b>{p}%</b>
    </div>
  );
}

export function NewStudentProfile({
  student,
  progress,
  completedLessons,
  announcements,
  onSavePhone,
}: NewStudentProfileProps) {
  const [, setLocation] = useLocation();
  const portalCtx = useStudentPortal();
  const portal = portalCtx?.portal;
  const toast = portalCtx?.toast ?? (() => undefined);

  const initialTab = useMemo(() => {
    const q = new URLSearchParams(window.location.search).get('tab');
    return q && TABS.some(([k]) => k === q) ? q : 'me';
  }, []);
  const [tab, setTab] = useState(initialTab);

  // Sync tab when URL query changes
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('tab');
    if (q && TABS.some(([k]) => k === q)) setTab(q);
  }, [window.location.search]);

  const prof = portal?.profile;
  const xp = prof?.xp ?? 0;
  const streak = prof?.streak ?? 1;
  const longestStreak = prof?.longest_streak ?? streak;
  const lvl = computeLevel(xp);
  const firstName = (student.name || 'طالب').split(' ')[0];
  const studentCode = student.studentNumber || `AL-${student.id.slice(0, 6).toUpperCase()}`;

  // Me tab states
  const [bioInput, setBioInput] = useState(prof?.bio ?? '');
  useEffect(() => {
    if (prof?.bio !== undefined) setBioInput(prof.bio);
  }, [prof?.bio]);
  const [phoneModal, setPhoneModal] = useState(false);
  const [phoneInput, setPhoneInput] = useState(student.phone ?? '');

  // Notes tab states
  const [noteInput, setNoteInput] = useState('');
  const [noteBusy, setNoteBusy] = useState(false);

  const focusTimer = portalCtx?.focusTimer ?? {
    duration: 25, remaining: 25 * 60, running: false, engaged: false, completionId: null, dockVisible: true, sessionId: null,
    setDuration: (_minutes: number) => undefined, toggle: () => undefined, reset: () => undefined,
    hideDock: () => undefined, showDock: () => undefined,
  };

  // Security tab states
  const [p0, setP0] = useState('');
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [showP0, setShowP0] = useState(false);
  const [showP1, setShowP1] = useState(false);
  const [showP2, setShowP2] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwDone, setPwDone] = useState(false);
  const [pwErr, setPwErr] = useState('');

  // Help / Message teacher states
  const [msgSubject, setMsgSubject] = useState('سؤال دراسي');
  const [msgBody, setMsgBody] = useState('');
  const [msgBusy, setMsgBusy] = useState(false);

  // Badges computed from real metrics
  const metrics = portal?.metrics ?? {
    completedLessonsCount: completedLessons,
    examAvg: 0,
    highExamsCount: 0,
    assignCount: 0,
    focusCount: 0,
  };
  const badges = useMemo(() => {
    const lc = Math.max(completedLessons, metrics.completedLessonsCount);
    return [
      { title: 'بداية الرحلة', sub: 'أكملت أول درس', icon: 'lg', earned: lc >= 1, pct: Math.min(100, lc * 100) },
      { title: 'سلسلة ٣ أيام', sub: 'تعلّمت ٣ أيام متتالية', icon: 'flame', earned: streak >= 3, pct: Math.min(100, Math.round((streak / 3) * 100)) },
      { title: 'بطل الاختبار', sub: '٨٠٪ فأكثر في اختبار', icon: 'trophy', earned: metrics.highExamsCount >= 1, pct: metrics.highExamsCount >= 1 ? 100 : 0 },
      { title: 'منضبط', sub: 'سلّمت واجباً', icon: 'ck', earned: metrics.assignCount >= 1, pct: metrics.assignCount >= 1 ? 100 : 0 },
      { title: 'قارئ نشِط', sub: 'أنجز ١٠ دروس', icon: 'book', earned: lc >= 10, pct: Math.min(100, Math.round((lc / 10) * 100)) },
      { title: 'مثابر', sub: 'سلسلة ٧ أيام متتالية', icon: 'bolt', earned: streak >= 7, pct: Math.min(100, Math.round((streak / 7) * 100)) },
      { title: 'مركز التركيز', sub: 'أكمل ٥ جلسات تركيز', icon: 'timer', earned: metrics.focusCount >= 5, pct: Math.min(100, Math.round((metrics.focusCount / 5) * 100)) },
      { title: 'متقن', sub: '٣٠٠٠ نقطة خبرة', icon: 'shield', earned: xp >= 3000, pct: Math.min(100, Math.round((xp / 3000) * 100)) },
    ];
  }, [completedLessons, metrics, streak, xp]);

  const earnedBadgesCount = badges.filter((b) => b.earned).length;
  const challenges = portal?.challenges ?? [];

  const pwRules = [
    { label: '٨ أحرف على الأقل', ok: p1.length >= 8 },
    { label: 'يحتوي على أحرف', ok: /[A-Za-z\u0600-\u06FF]/.test(p1) },
    { label: 'يحتوي على رقم', ok: /\d/.test(p1) },
    { label: 'رمز خاص مثل ! @ #', ok: /[^A-Za-z0-9\u0600-\u06FF\s]/.test(p1) },
  ];
  const pwScore = !p1 ? 0 : Math.min(4, Math.max(1, pwRules.filter((r) => r.ok).length));
  const pwCanSubmit = p0.length > 0 && pwRules[0].ok && pwRules[1].ok && pwRules[2].ok && p1 === p2 && p1 !== p0;

  const submitPasswordChange = async () => {
    if (!pwCanSubmit || pwBusy) return;
    setPwBusy(true);
    setPwErr('');
    try {
      const r = await fetch('/api/auth/change-password', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: p0, newPassword: p1 }),
      });
      const data = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setPwErr(data.error || 'تعذر تغيير كلمة السر.');
        return;
      }
      setPwDone(true);
      setP0('');
      setP1('');
      setP2('');
      toast('تم تحديث كلمة السر بنجاح', 'shield');
    } catch {
      setPwErr('تعذر الاتصال بالخادم.');
    } finally {
      setPwBusy(false);
    }
  };

  const addNote = async () => {
    const content = noteInput.trim();
    if (!content) {
      toast('اكتب ملاحظتك أولاً', 'pen');
      return;
    }
    setNoteBusy(true);
    try {
      const r = await fetch('/api/student-portal/notes', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      });
      if (r.ok) {
        setNoteInput('');
        await portalCtx?.reloadPortal();
        toast('تمت إضافة الملاحظة', 'check');
      }
    } finally {
      setNoteBusy(false);
    }
  };

  const deleteNote = async (id: string) => {
    await fetch(`/api/student-portal/notes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    await portalCtx?.reloadPortal();
  };

  const claimChallenge = async (id: string) => {
    const r = await fetch(`/api/student-portal/challenges/${encodeURIComponent(id)}/claim`, {
      method: 'POST',
      credentials: 'include',
    });
    if (r.ok) {
      const d = (await r.json()) as { xpEarned?: number };
      await portalCtx?.reloadPortal();
      toast(`+${d.xpEarned ?? 50} نقطة خبرة!`, 'trophy');
    }
  };

  const sendMessageToTeacher = async () => {
    const body = msgBody.trim();
    if (!body) {
      toast('اكتب رسالتك أولاً', 'pen');
      return;
    }
    setMsgBusy(true);
    try {
      const r = await fetch('/api/student-portal/messages', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject: msgSubject, body }),
      });
      if (r.ok) {
        setMsgBody('');
        await portalCtx?.reloadPortal();
        toast('تم إرسال رسالتك إلى الأستاذ بنجاح', 'send');
      } else {
        toast('تعذر إرسال الرسالة الآن', 'x');
      }
    } finally {
      setMsgBusy(false);
    }
  };

  const exportMyData = () => {
    const payload = { student, portal, exportedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ard-allughah-${studentCode}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('تم تصدير نسخة من بياناتك', 'dn');
  };

  const weeklyMins = prof?.weekly_minutes?.length === 7 ? prof.weekly_minutes : [0, 0, 0, 0, 0, 0, 0];
  const dailyGoal = prof?.daily_goal_minutes ?? 0;
  const [goalSaving, setGoalSaving] = useState(false);
  const todayMin = (prof?.today_minutes ?? 0) + (focusTimer.sessionId && !focusTimer.completionId
    ? Math.floor(Math.max(0, focusTimer.duration * 60 - focusTimer.remaining) / 60)
    : 0);
  const maxWeekMin = Math.max(dailyGoal, ...weeklyMins, 1);
  const studyDays = prof?.study_days ?? [0, 1, 2, 3, 4];
  const focusRingPct = Number((100 - (focusTimer.remaining / (focusTimer.duration * 60)) * 100).toFixed(1));
  const fmtTimer = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  const dailyGoalXp = getDailyGoalXp(dailyGoal);
  const goalStatus = portal?.dailyGoalStatus;
  const awardedGoalXpToday = goalStatus?.awardedXpToday ?? 0;
  const remainingGoalXp = dailyGoal > 0 ? Math.max(0, dailyGoalXp - awardedGoalXpToday) : 0;
  const isGoalRewardClaimed = dailyGoal > 0 && awardedGoalXpToday >= dailyGoalXp;
  const recommendedTimer = recommendFocusTimerMinutes(dailyGoal, todayMin);
  const nextGoalUpgrade = getNextDailyGoalUpgrade(dailyGoal, awardedGoalXpToday);
  const selectedTimerXp = getFocusTimerXp(focusTimer.duration);
  const projectedMinutesAfterSession = todayMin + (focusTimer.sessionId ? Math.ceil(focusTimer.remaining / 60) : focusTimer.duration);
  const projectedGoalXpBonus = dailyGoal > 0 && !isGoalRewardClaimed && projectedMinutesAfterSession >= dailyGoal ? remainingGoalXp : 0;

  const selectDailyGoal = async (minutes: number) => {
    if (!portalCtx || goalSaving || dailyGoal === minutes) return;
    setGoalSaving(true);
    const saved = await portalCtx.updatePortalProfile({ daily_goal_minutes: minutes });
    if (saved) {
      if (minutes === 0) {
        toast('تم إيقاف الهدف اليومي', 'tg');
      } else {
        const tierXp = getDailyGoalXp(minutes);
        toast(`تم حفظ هدف ${minutes} دقيقة (مكافأة +${tierXp} XP)`, 'tg');
        if (!focusTimer.running && !focusTimer.sessionId) {
          focusTimer.setDuration(recommendFocusTimerMinutes(minutes, todayMin));
        }
      }
    }
    setGoalSaving(false);
  };

  return (
    <>
      {/* BANNER */}
      <div className="pbn rv">
        <div className="pbn-in">
          <div className="pbn-av">
            <span
              className="av"
              style={{
                width: '104px',
                height: '104px',
                fontSize: '2.8rem',
                boxShadow: '0 0 0 5px rgba(255,255,255,.25), 0 0 40px var(--avc)',
              }}
            >
              {firstName[0]}
            </span>
            <button type="button" className="cam" onClick={() => setTab('me')} aria-label="تخصيص الصورة">
              <SpIcon name="cam" />
            </button>
          </div>
          <div className="pbn-t">
            <span className="tg2">
              <SpIcon name="lg" /> {lvl.t}
            </span>
            <h1>{student.name}</h1>
            <p>{prof?.bio || 'طالب مجتهد في رحلة التفوق نحو لغة الضاد.'}</p>
            <div className="chips" style={{ margin: '10px 0 0' }}>
              <span className="chip" style={{ background: 'rgba(255,255,255,.18)' }}>
                {student.grade === 'التأسيس' ? 'مسار التأسيس' : student.grade}
              </span>
              <span className="chip a">
                {student.curriculum || (student.branch === 'التأسيس' || student.grade === 'التأسيس' ? 'التأسيس الشامل' : 'المنهج الفلسطيني')}
              </span>
            </div>
          </div>
        </div>
        <div className="lvt" style={{ marginTop: '18px' }}>
          <span>
            المستوى {lvl.n} · {lvl.t}
          </span>
          <span>{lvl.cur} / 400 نقطة</span>
        </div>
        <div className="bar">
          <i style={{ width: `${lvl.p}%` }} />
        </div>
        <div className="mini big">
          <div>
            <b>
              <SpIcon name="flame" />
              {streak}
            </b>
            <span>أيام متواصلة</span>
          </div>
          <div>
            <b>
              <SpIcon name="bolt" />
              {xp}
            </b>
            <span>نقطة خبرة</span>
          </div>
          <div>
            <b>
              <SpIcon name="trophy" />
              {earnedBadgesCount}
            </b>
            <span>أوسمة</span>
          </div>
          <div>
            <b>
              <SpIcon name="book" />
              {Math.max(completedLessons, metrics.completedLessonsCount)}
            </b>
            <span>دروس منجزة</span>
          </div>
        </div>
      </div>

      {/* 11 TABS */}
      <div className="ptabs" id="ptabs">
        {TABS.map(([k, icName, label]) => (
          <button
            key={k}
            type="button"
            className={tab === k ? 'a' : ''}
            onClick={() => setTab(k)}
          >
            <SpIcon name={icName} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div id="ptab" key={tab} className="swap">
        {/* TAB 1: ME */}
        {tab === 'me' && (
          <>
            <div className="two2">
              <div className="idk rv">
                <div className="idk-top">
                  <span className="logo">
                    <SpIcon name="lg" />
                  </span>
                  <b>أرض اللغة</b>
                  <span className="bg y">بطاقة طالب</span>
                </div>
                <div className="idk-body">
                  <span className="av" style={{ width: '78px', height: '78px', fontSize: '2rem', flex: 'none' }}>
                    {firstName[0]}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h3>{student.name}</h3>
                    <p>{student.grade === 'التأسيس' ? 'مسار التأسيس' : student.grade}</p>
                    <p>{student.school || student.curriculum || 'المنهج الفلسطيني'}</p>
                  </div>
                  <StudentCardQr studentCode={studentCode} />
                </div>
                <div className="idk-foot">
                  <span>
                    رقم الطالب<b>{studentCode}</b>
                  </span>
                  <button
                    type="button"
                    className="btn sm gh"
                    onClick={() => setLocation('/student/card/verify')}
                  >
                    <QrCode size={15} /> مسح QR
                  </button>
                  <button
                    type="button"
                    className="btn sm gh"
                    onClick={() => {
                      navigator.clipboard?.writeText(studentCode).catch(() => undefined);
                      toast('تم نسخ رقم الطالب', 'file');
                    }}
                  >
                    <SpIcon name="file" /> نسخ الرقم
                  </button>
                </div>
              </div>

              <div className="card rv">
                <h3>
                  <SpIcon name="pen" /> شخصيتي
                </h3>
                <p style={{ marginTop: '4px' }}>لون صورتك الرمزية</p>
                <div className="avp">
                  {AVATAR_COLORS.map((c, i) => (
                    <button
                      key={c}
                      type="button"
                      className={`avs ${(prof?.avatar_color_idx ?? 0) === i ? 'a' : ''}`}
                      style={{ background: c }}
                      onClick={() => void portalCtx?.updatePortalProfile({ avatar_color_idx: i })}
                      aria-label={`لون ${i + 1}`}
                    >
                      {(prof?.avatar_color_idx ?? 0) === i && <SpIcon name="check" />}
                    </button>
                  ))}
                </div>
                <label className="fl">
                  نبذة عني
                  <textarea
                    className="fld"
                    rows={3}
                    maxLength={140}
                    style={{ width: '100%', marginTop: '6px' }}
                    placeholder="اكتب جملة قصيرة تعبّر عنك..."
                    value={bioInput}
                    onChange={(e) => setBioInput(e.target.value)}
                  />
                </label>
                <div className="ft">
                  <small style={{ color: 'var(--muted)' }}>{bioInput.length}/140</small>
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => {
                      void portalCtx?.updatePortalProfile({ bio: bioInput.trim() });
                      toast('تم حفظ نبذتك', 'check');
                    }}
                  >
                    <SpIcon name="check" /> حفظ النبذة
                  </button>
                </div>
              </div>
            </div>

            <div className="sec rv">
              <h2>البيانات الرسمية</h2>
              <span className="bg">
                <SpIcon name="lock" /> محمية
              </span>
            </div>
            <div className="grid">
              {[
                ['الاسم الكامل', student.name],
                ['البريد', student.email || 'غير مسجّل'],
                ['المدرسة / الموقع', student.school || '—'],
                ['الصف', student.grade === 'التأسيس' ? 'مسار التأسيس' : student.grade],
                ['المسار', student.curriculum || (student.branch === 'التأسيس' || student.grade === 'التأسيس' ? 'التأسيس الشامل' : 'المنهج الفلسطيني')],
                ['الجنس', student.gender || 'طالب'],
              ].map(([k, v]) => (
                <div key={k} className="card rv">
                  <small style={{ color: 'var(--muted)' }}>
                    {k} <SpIcon name="lock" />
                  </small>
                  <h3>{v}</h3>
                </div>
              ))}
              <div
                className="card rv qt"
                onClick={() => {
                  setPhoneInput(student.phone ?? '');
                  setPhoneModal(true);
                }}
              >
                <div className="ib">
                  <SpIcon name="pen" />
                </div>
                <small style={{ color: 'var(--muted)' }}>رقم الهاتف · اضغط للتعديل</small>
                <h3>{student.phone || 'أضف رقم هاتفك'}</h3>
              </div>
            </div>

            {student.foundationIntake && (
              <div
                className="card rv on"
                style={{
                  marginTop: '18px',
                  padding: '24px',
                  background: 'linear-gradient(155deg, #071538 0%, #0a1f5c 52%, #050c24 100%)',
                  color: '#fff',
                  border: '2px solid #d9a521',
                  borderRadius: '26px',
                  boxShadow: '0 24px 54px -26px rgba(5,12,36,.85)',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '18px' }}>
                  <div>
                    <span
                      style={{
                        display: 'inline-block',
                        padding: '3px 12px',
                        borderRadius: '999px',
                        fontSize: '.75rem',
                        fontWeight: 900,
                        background: 'rgba(247,215,116,.16)',
                        color: '#f7d774',
                        border: '1px solid rgba(247,215,116,.45)',
                      }}
                    >
                      ملف الالتحاق ببرنامج التأسيس · {student.foundationIntake.requestRef || studentCode}
                    </span>
                    <h2 style={{ marginTop: '8px', fontSize: '1.35rem', fontWeight: 900, color: '#fff' }}>
                      بياناتك الكاملة وحالة طلب التأسيس
                    </h2>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                    <span
                      style={{
                        padding: '6px 14px',
                        borderRadius: '999px',
                        fontSize: '.8rem',
                        fontWeight: 900,
                        background:
                          student.foundationStatus === 'approved'
                            ? '#16a34a'
                            : student.foundationStatus === 'rejected'
                              ? '#dc2626'
                              : '#d9a521',
                        color: student.foundationStatus === 'pending' ? '#2b1f00' : '#fff',
                      }}
                    >
                      {student.foundationStatus === 'approved'
                        ? '✓ مقبول ومفعّل'
                        : student.foundationStatus === 'rejected'
                          ? '✕ لم يتم القبول'
                          : '⏳ قيد مراجعة الأستاذ'}
                    </span>
                    <button
                      type="button"
                      className="btn sm"
                      style={{ background: '#fff', color: '#071538' }}
                      onClick={() => portalCtx?.openPlansSupport('plans')}
                    >
                      الخطط الشهرية
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      style={{ background: 'linear-gradient(180deg,#f7d774,#d9a521)', color: '#2b1f00' }}
                      onClick={() => portalCtx?.openPlansSupport('support')}
                    >
                      الدعم الفني
                    </button>
                  </div>
                </div>

                {student.foundationStatus === 'rejected' && student.foundationRejectionReason && (
                  <div style={{ marginBottom: '16px', padding: '12px 16px', borderRadius: '14px', background: 'rgba(239,68,68,.18)', border: '1px solid rgba(254,202,202,.4)', fontSize: '.88rem', fontWeight: 700, color: '#fecaca' }}>
                    ملاحظة الإدارة: {student.foundationRejectionReason}
                  </div>
                )}

                <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
                  {[
                    ['العمر', student.foundationIntake.age || '—'],
                    ['الدولة والمدينة', [student.foundationIntake.country, student.foundationIntake.city].filter(Boolean).join(' · ') || '—'],
                    ['الهاتف (واتساب)', student.foundationIntake.phone || student.phone || '—'],
                    ['المستوى الدراسي الحالي', student.foundationIntake.educationLevel || '—'],
                    ['هل سبق دراسة العربية؟', student.foundationIntake.studiedArabicBefore || '—'],
                    ['تقييم المستوى', student.foundationIntake.arabicSelfLevel || '—'],
                    ['طريقة الدراسة المفضلة', student.foundationIntake.studyMode || '—'],
                    ['الأيام أسبوعياً', student.foundationIntake.weeklyDays ? `${student.foundationIntake.weeklyDays} أيام` : '—'],
                    ['الأوقات المناسبة', Array.isArray(student.foundationIntake.preferredTimes) && student.foundationIntake.preferredTimes.length ? student.foundationIntake.preferredTimes.join('، ') : '—'],
                    ['ما ترغب في تحسينه', Array.isArray(student.foundationIntake.improvementAreas) && student.foundationIntake.improvementAreas.length ? student.foundationIntake.improvementAreas.join('، ') : '—'],
                    ['الهدف من التعلّم', student.foundationIntake.learningGoal || '—'],
                    ['ملاحظات إضافية', student.foundationIntake.notes || 'لا توجد ملاحظات'],
                  ].map(([lbl, val]) => (
                    <div
                      key={lbl}
                      style={{
                        padding: '12px 14px',
                        borderRadius: '16px',
                        background: 'rgba(255,255,255,.07)',
                        border: '1px solid rgba(247,215,116,.24)',
                      }}
                    >
                      <small style={{ display: 'block', color: '#9db3e8', fontWeight: 700, fontSize: '.74rem' }}>{lbl}</small>
                      <strong style={{ display: 'block', marginTop: '4px', color: '#fff', fontWeight: 800, fontSize: '.92rem', lineHeight: 1.5 }}>{val}</strong>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* TAB 2: NOTIF */}
        {tab === 'notif' && (
          <div className="card rv">
            <div className="nh" style={{ borderRadius: '18px', marginBottom: '12px' }}>
              <div>
                <h3>الإشعارات والإعلانات</h3>
                <small>{announcements.length} إعلانات من أستاذك</small>
              </div>
            </div>
            <div className="nl2" style={{ maxHeight: 'none' }}>
              {announcements.length ? (
                announcements.map((a, i) => (
                  <button
                    key={a.id}
                    type="button"
                    className="ni u"
                    style={{ '--i': i, '--c': '#0E7490' } as React.CSSProperties}
                    onClick={() => setLocation('/student/announcements')}
                  >
                    <span className="ico">
                      <SpIcon name="bell" />
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <small>إعلان · {a.date}</small>
                      <b>{a.title}</b>
                      <p>{a.body}</p>
                    </span>
                  </button>
                ))
              ) : (
                <div className="empty">
                  <SpIcon name="check" />
                  <h3>لا توجد إشعارات حالياً</h3>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: ACTIVITY */}
        {tab === 'act' && (
          <>
            <div className="sec rv">
              <h2>اختصارات أقسام المنصة</h2>
              <span className="bg">سريع</span>
            </div>
            <div className="qlk">
              {[
                ['/student', 'نظرة عامة', 'home'],
                ['/student/courses', 'الوحدات التعليمية', 'book'],
                ['/student/summaries', 'الملخصات', 'file'],
                ['/student/notebook', 'دفتري', 'pen'],
                ['/student/assessments', 'التقييمات', 'tg'],
                ['/student/assignments', 'الواجبات', 'ck'],
                ['/student/announcements', 'الإعلانات', 'bell'],
              ].map(([p, label, icName]) => (
                <button key={p} type="button" className="rv" onClick={() => setLocation(p)}>
                  <span className="ib">
                    <SpIcon name={icName} />
                  </span>
                  {label}
                </button>
              ))}
            </div>
            <div className="card rv" style={{ marginTop: '18px' }}>
              <h3>
                <SpIcon name="list" /> سجل نشاطي الحقيقي
              </h3>
              <div className="tl">
                {(portal?.activityLog ?? []).length ? (
                  portal!.activityLog.map((ev) => (
                    <div key={ev.id}>
                      <span className="ib">
                        <SpIcon name={ev.icon || 'bolt'} />
                      </span>
                      <div>
                        <b>{ev.title}</b>
                        <br />
                        <small>{new Date(ev.created_at).toLocaleDateString('ar-EG')}</small>
                      </div>
                    </div>
                  ))
                ) : (
                  <p style={{ padding: '14px 0', color: 'var(--muted)' }}>
                    ابدأ بإكمال الدروس أو جلسات التركيز ليظهر سجلك هنا.
                  </p>
                )}
              </div>
            </div>
          </>
        )}

        {/* TAB 4: STATS */}
        {tab === 'stats' && (
          <>
            <div className="stats" style={{ margin: '0 0 18px', padding: 0 }}>
              <div className="st rv">
                <b>{Math.round(((portal?.focusSessions ?? []).filter((s) => !s.status || s.status === 'completed').reduce((a, s) => a + s.duration_minutes, 0)) / 60)}</b>
                <span>ساعات تركيز</span>
              </div>
              <div className="st rv">
                <b>{Math.max(completedLessons, metrics.completedLessonsCount)}</b>
                <span>دروس منجزة</span>
              </div>
              <div className="st rv">
                <b>{metrics.examAvg || progress}%</b>
                <span>متوسط الإنجاز %</span>
              </div>
              <div className="st rv">
                <b>{longestStreak}</b>
                <span>أطول سلسلة (أيام)</span>
              </div>
            </div>
            <div className="two2">
              <div className="card rv">
                <div className="sec" style={{ margin: '0 0 6px' }}>
                  <h3>نشاطك هذا الأسبوع</h3>
                  <span className="bg">دقائق التركيز</span>
                </div>
                <div className="bars">
                  {weeklyMins.map((v, i) => (
                    <div
                      key={i}
                      className={`bar2 ${dailyGoal > 0 && v >= dailyGoal ? 'ok' : ''}`}
                      style={{ '--h': (v / maxWeekMin).toFixed(2), '--i': i } as React.CSSProperties}
                    >
                      <span>{v}</span>
                      <i />
                      <small>{DL[i]}</small>
                    </div>
                  ))}
                </div>
                <p style={{ fontSize: '.85rem', marginTop: '6px' }}>
                  {dailyGoal > 0 ? `الأعمدة الذهبية تعني أنك حققت هدفك اليومي (${dailyGoal} دقيقة).` : 'حدد هدفاً يومياً لتظهر الأيام التي حققت فيها هدفك.'}
                </p>
              </div>
              <div className="card rv">
                <div className="sec" style={{ margin: '0 0 10px' }}>
                  <h3>مستوى إتقانك</h3>
                </div>
                {[
                  ['إنجاز الوحدات', progress],
                  ['متوسط الاختبارات', metrics.examAvg],
                  ['الالتزام بالواجبات', Math.min(100, metrics.assignCount * 25)],
                  ['جلسات التركيز', Math.min(100, metrics.focusCount * 20)],
                ].map(([label, val]) => (
                  <div key={String(label)} style={{ marginTop: '10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: '.9rem' }}>
                      <span>{label}</span>
                      <span style={{ color: 'var(--primary)' }}>{val}%</span>
                    </div>
                    <div className="pb" style={{ margin: '6px 0 0' }}>
                      <i style={{ width: `${val}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {/* TAB 5: ACHIEVEMENTS */}
        {tab === 'ach' && (
          <>
            <div className="card rv">
              <div className="sec" style={{ margin: '0 0 4px' }}>
                <h3>طريقك نحو البلاغة</h3>
                <span className="bg">
                  {lvl.n} من {LEVEL_NAMES.length}
                </span>
              </div>
              <div className="road">
                {LEVEL_NAMES.map((t, i) => (
                  <div
                    key={t}
                    className={`rn ${i + 1 < lvl.n ? 'd' : i + 1 === lvl.n ? 'c' : ''}`}
                  >
                    <span>{i + 1 < lvl.n ? <SpIcon name="check" /> : i + 1}</span>
                    <b>{t}</b>
                    <small>{i * 400} نقطة</small>
                  </div>
                ))}
              </div>
            </div>

            <div className="sec rv">
              <h2>تحديات الأسبوع</h2>
              <span className="bg y">
                {challenges.filter((c) => c.current_count >= c.target_count && !c.claimed).length} جاهزة للاستلام
              </span>
            </div>
            <div className="chl-w">
              {challenges.map((c, i) => {
                const dn = c.current_count >= c.target_count;
                const pct = Math.min(100, Math.round((c.current_count / Math.max(1, c.target_count)) * 100));
                return (
                  <div
                    key={c.id}
                    className={`chl rv ${c.claimed ? 'cl' : dn ? 'rd' : ''}`}
                    style={{ '--d': `${i * 60}ms` } as React.CSSProperties}
                  >
                    <span className="ib">
                      <SpIcon name={c.icon || 'trophy'} />
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <b>{c.title}</b>
                      <div className="pb" style={{ margin: '6px 0 2px' }}>
                        <i style={{ width: `${pct}%` }} />
                      </div>
                      <small>
                        {c.current_count} / {c.target_count}
                      </small>
                    </div>
                    <span className="rw">
                      +{c.xp_reward} <SpIcon name="bolt" />
                    </span>
                    {c.claimed ? (
                      <button type="button" className="btn sm gh" disabled>
                        <SpIcon name="check" /> تم
                      </button>
                    ) : dn ? (
                      <button type="button" className="btn sm cl2" onClick={() => void claimChallenge(c.id)}>
                        استلم
                      </button>
                    ) : (
                      <button type="button" className="btn sm gh" disabled>
                        قيد التنفيذ
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="sec rv">
              <h2>أوسمتي</h2>
              <span className="bg ok">
                {earnedBadgesCount} من {badges.length}
              </span>
            </div>
            <div className="bgs" style={{ marginTop: 0 }}>
              {badges.map((b, i) => (
                <div
                  key={b.title}
                  className={`bd2 ${b.earned ? 'e' : 'l'}`}
                  style={{ '--i': i } as React.CSSProperties}
                >
                  <div className="mdl">
                    <SpIcon name={b.earned ? b.icon : 'lock'} />
                  </div>
                  <b>{b.title}</b>
                  <small>{b.sub}</small>
                  {!b.earned && (
                    <div className="pgm">
                      <i style={{ width: `${b.pct}%` }} />
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div
              className="card rv"
              style={{
                marginTop: '18px',
                display: 'flex',
                gap: '16px',
                alignItems: 'center',
                flexWrap: 'wrap',
                background: 'linear-gradient(120deg,var(--primary-dark),var(--g))',
                color: '#fff',
              }}
            >
              <span className="mi" style={{ background: 'rgba(255,255,255,.18)' }}>
                <SpIcon name="shield" />
              </span>
              <div style={{ flex: 1, minWidth: '200px' }}>
                <h3 style={{ color: '#fff' }}>شهادة التميز</h3>
                <p style={{ color: 'rgba(255,255,255,.85)' }}>
                  تُفتح عند إكمال ١٠٠٪ من الوحدات. تقدمك الحالي {progress}%.
                </p>
                <div className="bar">
                  <i style={{ width: `${progress}%` }} />
                </div>
              </div>
              <button
                type="button"
                className="btn sm"
                onClick={() => toast(progress >= 100 ? 'مبارك! شهادتك جاهزة' : 'الشهادة تُفتح عند إكمال ١٠٠٪ من الوحدات', 'shield')}
              >
                <SpIcon name="dn" /> معاينة الشهادة
              </button>
            </div>
          </>
        )}

        {/* TAB 6: FOCUS TIMER */}
        {tab === 'focus' && (
          <div className="two2">
            <div className="card rv" style={{ textAlign: 'center' }}>
              <h3>
                <SpIcon name="timer" /> مؤقت التركيز
              </h3>
              <div className="sp-focus-goal-inline" dir="rtl">
                <div className="sp-focus-goal-inline__top">
                  <span><SpIcon name="tg" /> هدفك اليومي</span>
                  <b>{dailyGoal > 0 ? `${Math.min(todayMin, dailyGoal)} / ${dailyGoal} دقيقة` : 'لا يوجد هدف'}</b>
                </div>
                <div className="sp-focus-goal-inline__track" role="progressbar" aria-label="تقدم الهدف اليومي" aria-valuemin={0} aria-valuemax={dailyGoal || 1} aria-valuenow={dailyGoal > 0 ? Math.min(todayMin, dailyGoal) : 0}>
                  <i style={{ width: `${dailyGoal > 0 ? Math.min(100, (todayMin / dailyGoal) * 100) : 0}%` }} />
                </div>
                <small>
                  {dailyGoal > 0
                    ? isGoalRewardClaimed
                      ? `اكتمل هدفك اليومي وأُضيف +${awardedGoalXpToday} XP لرصيدك!`
                      : todayMin >= dailyGoal
                        ? `وصلت للهدف! سيُضاف +${remainingGoalXp} XP عند مزامنة الجلسة`
                        : `باقي ${dailyGoal - todayMin} دقيقة لكسب مكافأة الهدف (+${remainingGoalXp} XP)`
                    : 'اختر هدفاً يومياً من قسم أهدافي لكسب مكافأة يومية إضافية'}
                </small>
              </div>
              <div className="fring" style={{ '--p': focusRingPct } as React.CSSProperties}>
                <b>{fmtTimer(focusTimer.remaining)}</b>
              </div>
              <div className="dchips" style={{ justifyContent: 'center' }}>
                {FOCUS_TIMER_TIERS.map((tier) => (
                  <button
                    key={tier.minutes}
                    type="button"
                    disabled={focusTimer.running || Boolean(focusTimer.sessionId)}
                    className={focusTimer.duration === tier.minutes ? 'a' : ''}
                    onClick={() => focusTimer.setDuration(tier.minutes)}
                  >
                    {tier.minutes} دقيقة · +{tier.xp} XP
                    {tier.minutes === recommendedTimer ? ' ★' : ''}
                  </button>
                ))}
              </div>
              <div className="sp-focus-xp-preview" dir="rtl">
                <SpIcon name="bolt" />
                <span>
                  مكافأة الجلسة: <b>+{selectedTimerXp} XP</b>
                  {projectedGoalXpBonus > 0 ? ` + ${projectedGoalXpBonus} XP للهدف = +${selectedTimerXp + projectedGoalXpBonus} XP` : ''}
                </span>
              </div>
              <div className="ft" style={{ justifyContent: 'center', gap: '10px', marginTop: '14px' }}>
                <button
                  type="button"
                  className="btn"
                  onClick={focusTimer.toggle}
                >
                  {focusTimer.running ? 'إيقاف مؤقت' : focusTimer.remaining === 0 ? 'جلسة جديدة' : 'ابدأ التركيز'}
                </button>
                <button
                  type="button"
                  className="btn gh"
                  onClick={focusTimer.reset}
                >
                  إعادة
                </button>
              </div>
              <button
                type="button"
                className="btn sm gh"
                style={{ margin: '10px auto 0' }}
                disabled={!focusTimer.engaged}
                onClick={focusTimer.dockVisible ? focusTimer.hideDock : focusTimer.showDock}
              >
                <SpIcon name={focusTimer.dockVisible ? 'eyeoff' : 'eye'} />
                {!focusTimer.engaged ? 'يظهر مربع المؤقت عند بدء جلسة التركيز' : focusTimer.dockVisible ? 'إخفاء مربع المؤقت' : 'إظهار مربع المؤقت'}
              </button>
            </div>
            <div className="card rv">
              <h3>
                <SpIcon name="bolt" /> نظام النقاط الذكي للتركيز
              </h3>
              <p style={{ margin: '6px 0 12px' }}>
                كل جلسة تركيز وكل هدف يومي له وزن متدرّج من نقاط الخبرة. عند ترقية هدفك في نفس اليوم يُضاف الفارق تلقائياً دون تكرار، وتُحفظ الدقائق الفعلية حتى عند إيقاف الجلسة مبكراً.
              </p>
              <div style={{ display: 'grid', gap: '8px', marginBottom: '14px' }}>
                {FOCUS_TIMER_TIERS.map((tier) => (
                  <div key={tier.minutes} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', borderRadius: '12px', background: 'var(--soft)', fontSize: '.84rem' }}>
                    <span>
                      <b>{tier.minutes} دقيقة</b> · <small style={{ color: 'var(--muted)' }}>{tier.label} ({tier.bonusLabel})</small>
                    </span>
                    <span className="bg y">+{tier.xp} XP</span>
                  </div>
                ))}
              </div>
              <div className="mini big">
                <div>
                  <b>
                    <SpIcon name="timer" />
                    {metrics.focusCount}
                  </b>
                  <span>جلسات مكتملة</span>
                </div>
                <div>
                  <b>
                    <SpIcon name="tg" />
                    {dailyGoal ? `${todayMin}/${dailyGoal}` : `${todayMin} د`}
                  </b>
                  <span>دقائق الهدف</span>
                </div>
                <div>
                  <b>
                    <SpIcon name="bolt" />
                    +{awardedGoalXpToday}
                  </b>
                  <span>XP الهدف اليوم</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 7: NOTES */}
        {tab === 'notes' && (
          <div className="card rv">
            <h3>
              <SpIcon name="note" /> ملاحظاتي السريعة
            </h3>
            <textarea
              className="fld"
              rows={3}
              maxLength={300}
              style={{ width: '100%', marginTop: '10px' }}
              placeholder="دوّن فكرة أو قاعدة أو موعداً مهماً..."
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
            />
            <div className="ft">
              <span />
              <button type="button" className="btn sm" disabled={noteBusy} onClick={() => void addNote()}>
                <SpIcon name="check" /> {noteBusy ? 'جارٍ الحفظ...' : 'إضافة'}
              </button>
            </div>
            {(portal?.notes ?? []).length ? (
              portal!.notes.map((n) => (
                <div key={n.id} className="nt-i">
                  <span>
                    <SpIcon name="pen" />
                  </span>
                  <p>{n.content}</p>
                  <button type="button" onClick={() => void deleteNote(n.id)} aria-label="حذف">
                    <SpIcon name="trash" />
                  </button>
                </div>
              ))
            ) : (
              <p style={{ marginTop: '12px', color: 'var(--muted)' }}>لا توجد ملاحظات بعد.</p>
            )}
          </div>
        )}

        {/* TAB 8: GOALS */}
        {tab === 'goals' && (
          <>
            <div className="two2">
              <div className="card rv">
                <h3>
                  <SpIcon name="tg" /> هدفي اليومي
                </h3>
                <div style={{ display: 'flex', gap: '18px', alignItems: 'center', flexWrap: 'wrap', marginTop: '10px' }}>
                  <Ring p={dailyGoal ? Math.min(100, Math.round((todayMin / dailyGoal) * 100)) : 0} size={120} width={12} />
                  <div style={{ flex: 1, minWidth: '150px' }}>
                    <b style={{ fontSize: '1.1rem' }}>
                      {dailyGoal ? `${todayMin} من ${dailyGoal} دقيقة` : `${todayMin} دقيقة تركيز اليوم`}
                    </b>
                    <p style={{ fontSize: '.85rem' }}>
                      {!dailyGoal ? 'لم تحدد هدفاً يومياً. اختر هدفاً ليبدأ احتساب وقت الصفحة الظاهرة تلقائياً.'
                        : todayMin >= dailyGoal
                          ? 'أحسنت! حققت هدف اليوم'
                          : `متبقي ${dailyGoal - todayMin} دقيقة لتحقق هدفك.`}
                    </p>
                    <div
                      className={`sp-goal-xp-banner ${
                        dailyGoal === 0 ? '' : isGoalRewardClaimed ? 'is-earned' : todayMin >= dailyGoal ? 'is-pending' : ''
                      }`}
                    >
                      <SpIcon name={isGoalRewardClaimed ? 'check' : 'bolt'} />
                      <span>
                        {dailyGoal === 0
                          ? awardedGoalXpToday > 0
                            ? `حصلت على +${awardedGoalXpToday} XP من هدف سابق اليوم`
                            : 'اختر هدفاً يومياً لكسب نقاط خبرة إضافية'
                          : isGoalRewardClaimed
                            ? `تمت إضافة +${awardedGoalXpToday} XP لرصيدك اليوم`
                            : todayMin >= dailyGoal
                              ? `مكافأة +${remainingGoalXp} XP قيد الإضافة لرصيدك`
                              : awardedGoalXpToday > 0
                                ? `مكافأة الترقية: +${remainingGoalXp} XP إضافية (حصلت على +${awardedGoalXpToday} XP)`
                                : `مكافأة إتمام الهدف: +${dailyGoalXp} نقطة خبرة`}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="gps">
                  {DAILY_GOAL_TIERS.map((tier) => {
                    const isSelected = dailyGoal === tier.minutes;
                    const isEarnedTier = tier.minutes > 0 && todayMin >= tier.minutes && awardedGoalXpToday >= tier.xp;
                    return (
                      <button
                        key={tier.minutes}
                        type="button"
                        disabled={goalSaving}
                        title={tier.description}
                        className={`gp ${isSelected ? 'a' : ''} ${isEarnedTier ? 'is-earned' : ''} ${tier.minutes === 0 ? 'is-muted' : ''}`}
                        onClick={() => void selectDailyGoal(tier.minutes)}
                      >
                        <b>{tier.minutes === 0 ? '—' : tier.minutes}</b>
                        <small>{tier.unit}</small>
                        <em>{tier.label}</em>
                        <span className="sp-goal-xp">
                          {tier.xp === 0 ? 'بدون XP' : isEarnedTier ? `✓ +${tier.xp} XP` : `+${tier.xp} XP`}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {dailyGoal > 0 && isGoalRewardClaimed && nextGoalUpgrade && (
                  <div className="sp-goal-upgrade" dir="rtl">
                    <span className="sp-goal-upgrade__text">
                      <SpIcon name="bolt" />
                      رقِّ هدفك إلى {nextGoalUpgrade.tier.minutes} دقيقة ({nextGoalUpgrade.tier.label}) واكسب +{nextGoalUpgrade.incrementalXp} XP إضافية!
                    </span>
                    <button
                      type="button"
                      className="btn sm"
                      disabled={goalSaving}
                      onClick={() => void selectDailyGoal(nextGoalUpgrade.tier.minutes)}
                    >
                      ترقية إلى {nextGoalUpgrade.tier.minutes} د (+{nextGoalUpgrade.incrementalXp} XP)
                    </button>
                  </div>
                )}
                <div className="sp-site-time-note" dir="rtl">
                  <span className={dailyGoal > 0 ? 'is-active' : ''} />
                  {dailyGoal > 0 ? 'نحتسب وقت الموقع تلقائياً ما دامت الصفحة ظاهرة، وتُضاف نقاط الهدف تلقائياً عند بلوغ المدة.' : 'اختر هدفاً لتفعيل احتساب وقت وجودك في الموقع.'}
                </div>
                <div className="sp-focus-duration-setting" dir="rtl">
                  <div className="sp-focus-duration-setting__heading">
                    <span className="sp-focus-duration-setting__icon"><SpIcon name="timer" /></span>
                    <div>
                      <b>مدة جلسة المؤقت</b>
                      <small>
                        {dailyGoal > 0
                          ? `الأنسب لهدفك: ${recommendedTimer} د (+${getFocusTimerXp(recommendedTimer)} XP) · تقدّمك ${Math.min(todayMin, dailyGoal)}/${dailyGoal} د`
                          : `اختر مدة الجلسة · المقترح ${recommendedTimer} دقيقة (+${getFocusTimerXp(recommendedTimer)} XP)`}
                      </small>
                    </div>
                  </div>
                  <div className="sp-focus-duration-setting__options">
                    {FOCUS_TIMER_TIERS.map((tier) => {
                      const isRec = tier.minutes === recommendedTimer;
                      return (
                        <button
                          key={tier.minutes}
                          type="button"
                          disabled={focusTimer.running || Boolean(focusTimer.sessionId)}
                          className={focusTimer.duration === tier.minutes ? 'is-selected' : ''}
                          title={`${tier.label} · ${tier.bonusLabel}`}
                          onClick={() => focusTimer.setDuration(tier.minutes)}
                        >
                          <span className="sp-timer-top">
                            {tier.minutes} <small>د</small>
                          </span>
                          <span className="sp-timer-xp">+{tier.xp} XP</span>
                          {isRec && <span className="sp-timer-rec">الأنسب</span>}
                        </button>
                      );
                    })}
                  </div>
                  <div className="sp-focus-duration-setting__manage">
                    {focusTimer.sessionId ? (
                      <button type="button" onClick={() => setLocation('/student/profile?tab=focus')} style={{ color: 'var(--primary)', fontWeight: 700 }}>
                        توجد جلسة محفوظة. افتح المؤقت لإيقافها أو إعادة ضبطها.
                      </button>
                    ) : (
                      <>
                        <span>
                          مكافأة الجلسة المختارة: +{selectedTimerXp} XP
                          {projectedGoalXpBonus > 0 ? ` (+${projectedGoalXpBonus} XP من هدف اليوم)` : ''}
                        </span>
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => {
                            void focusTimer.toggle();
                            setLocation('/student/profile?tab=focus');
                          }}
                        >
                          <SpIcon name="play" /> ابدأ جلسة {focusTimer.duration} د
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <StudyReminderCard />
            </div>
            <div className="card rv" style={{ marginTop: '18px', display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="mi">
                <SpIcon name="cal" />
              </span>
              <div style={{ flex: 1, minWidth: '200px' }}>
                <h3>خطتك الأسبوعية</h3>
                <p>
                  {dailyGoal ? (
                    <>
                      {studyDays.length} أيام × {dailyGoal} دقيقة = <b style={{ color: 'var(--primary)' }}>{studyDays.length * dailyGoal} دقيقة</b> و{' '}
                      <b style={{ color: '#b45309' }}>+{studyDays.length * dailyGoalXp} نقطة خبرة</b> من أهداف الأسبوع.
                    </>
                  ) : (
                    'لا يوجد هدف أسبوعي محدد. يمكنك اختيار هدف يومي من بطاقة «هدفي اليومي».'
                  )}
                </p>
              </div>
              <button type="button" className="btn sm" onClick={() => setLocation('/student/courses')}>
                <SpIcon name="book" /> ابدأ الآن
              </button>
            </div>
          </>
        )}

        {/* TAB 9: SETTINGS */}
        {tab === 'set' && (
          <>
            <div className="two2">
              <div className="card rv">
                <h3>
                  <SpIcon name="sun" /> المظهر
                </h3>
                <div className="row2">
                  <span className="bx">
                    <SpIcon name="mo" />
                  </span>
                  <div>
                    <b>الوضع الليلي</b>
                    <small>راحة للعين في الإضاءة المنخفضة</small>
                  </div>
                  <button
                    type="button"
                    className={`swt ${portalCtx?.dark ? 'on' : ''}`}
                    role="switch"
                    aria-checked={Boolean(portalCtx?.dark)}
                    onClick={() => portalCtx?.toggleDark()}
                  >
                    <i />
                  </button>
                </div>
                <div className="row2">
                  <span className="bx">
                    <SpIcon name="lg" />
                  </span>
                  <div>
                    <b>الحركات والمؤثرات</b>
                    <small>أطفئها لأداء أخف</small>
                  </div>
                  <button
                    type="button"
                    className={`swt ${prof?.settings?.anim !== 0 ? 'on' : ''}`}
                    role="switch"
                    onClick={() =>
                      void portalCtx?.updatePortalProfile({
                        settings: { ...(prof?.settings ?? { fs: 16, nt: 1, na: 1, nc: 1, dark: 0 }), anim: prof?.settings?.anim === 0 ? 1 : 0 },
                      })
                    }
                  >
                    <i />
                  </button>
                </div>
                <div className="row2" style={{ display: 'block' }}>
                  <b style={{ font: '700 .95rem var(--fb)' }}>حجم الخط</b>
                  <div className="seg">
                    {[
                      [14, 'صغير'],
                      [16, 'متوسط'],
                      [18, 'كبير'],
                      [20, 'كبير جداً'],
                    ].map(([fs, label]) => (
                      <button
                        key={fs}
                        type="button"
                        className={(prof?.settings?.fs ?? 16) === fs ? 'a' : ''}
                        onClick={() =>
                          void portalCtx?.updatePortalProfile({
                            settings: { ...(prof?.settings ?? { anim: 1, nt: 1, na: 1, nc: 1, dark: 0 }), fs },
                          })
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="card rv">
                <h3>
                  <SpIcon name="shield" /> الخصوصية والبيانات
                </h3>
                <div className="row2">
                  <span className="bx">
                    <SpIcon name="trophy" />
                  </span>
                  <div>
                    <b>الظهور في لوحة الشرف</b>
                    <small>يراك زملاء صفك في الترتيب</small>
                  </div>
                  <button
                    type="button"
                    className={`swt ${prof?.privacy_leaderboard !== false ? 'on' : ''}`}
                    role="switch"
                    onClick={() =>
                      void portalCtx?.updatePortalProfile({
                        privacy_leaderboard: !(prof?.privacy_leaderboard !== false),
                      })
                    }
                  >
                    <i />
                  </button>
                </div>
                <p style={{ margin: '10px 0 12px' }}>يمكنك تصدير نسخة من نشاطك أو إعادة الإعدادات لوضعها الافتراضي.</p>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <button type="button" className="btn sm" onClick={exportMyData}>
                    <SpIcon name="dn" /> تصدير بياناتي
                  </button>
                  <button
                    type="button"
                    className="btn sm gh"
                    onClick={() => {
                      void portalCtx?.updatePortalProfile({
                        privacy_leaderboard: true,
                        settings: { anim: 1, fs: 16, nt: 1, na: 1, nc: 1, dark: 0 },
                      });
                      toast('تمت إعادة الإعدادات للوضع الافتراضي', 'rf');
                    }}
                  >
                    <SpIcon name="rf" /> إعادة الضبط
                  </button>
                </div>
              </div>
            </div>
          </>
        )}

        {/* TAB 10: SECURITY */}
        {tab === 'sec' && (
          <div className="two2">
            <div className="card rv">
              {pwDone ? (
                <div className="okc">
                  <svg className="big" viewBox="0 0 120 120">
                    <circle cx="60" cy="60" r="48" />
                    <path d="M38 62l15 15 30-32" />
                  </svg>
                  <h3 style={{ marginTop: '14px' }}>تم تغيير كلمة السر</h3>
                  <p style={{ color: 'var(--muted)', marginTop: '4px' }}>حسابك الآن أكثر أماناً.</p>
                  <button type="button" className="btn sm gh" style={{ marginTop: '12px' }} onClick={() => setPwDone(false)}>
                    <SpIcon name="check" /> تم
                  </button>
                </div>
              ) : (
                <>
                  <div className="mh">
                    <span className="mi">
                      <SpIcon name="key" />
                    </span>
                    <div>
                      <h3>تغيير كلمة السر</h3>
                      <p>اختر كلمة قوية يصعب تخمينها.</p>
                    </div>
                  </div>
                  <label className="fl">
                    كلمة السر الحالية
                    <div className="pw">
                      <input
                        className="fld"
                        type={showP0 ? 'text' : 'password'}
                        value={p0}
                        onChange={(e) => setP0(e.target.value)}
                        placeholder="••••••••"
                      />
                      <button type="button" className="eye" onClick={() => setShowP0((s) => !s)}>
                        <SpIcon name={showP0 ? 'eyeoff' : 'eye'} />
                      </button>
                    </div>
                  </label>
                  <label className="fl">
                    كلمة السر الجديدة
                    <div className="pw">
                      <input
                        className="fld"
                        type={showP1 ? 'text' : 'password'}
                        value={p1}
                        onChange={(e) => setP1(e.target.value)}
                        placeholder="••••••••"
                      />
                      <button type="button" className="eye" onClick={() => setShowP1((s) => !s)}>
                        <SpIcon name={showP1 ? 'eyeoff' : 'eye'} />
                      </button>
                    </div>
                  </label>
                  <div className="sms" data-s={pwScore}>
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                  <ul className="rl">
                    {pwRules.map((r) => (
                      <li key={r.label} className={r.ok ? 'ok' : ''}>
                        <SpIcon name="check" />
                        {r.label}
                      </li>
                    ))}
                  </ul>
                  <label className="fl">
                    تأكيد كلمة السر الجديدة
                    <div className="pw">
                      <input
                        className="fld"
                        type={showP2 ? 'text' : 'password'}
                        value={p2}
                        onChange={(e) => setP2(e.target.value)}
                        placeholder="••••••••"
                      />
                      <button type="button" className="eye" onClick={() => setShowP2((s) => !s)}>
                        <SpIcon name={showP2 ? 'eyeoff' : 'eye'} />
                      </button>
                    </div>
                  </label>
                  {p2 && (
                    <small className={`mt ${p2 === p1 ? 'ok' : 'no'}`}>
                      {p2 !== p1 ? 'كلمتا السر غير متطابقتين' : 'كلمتا السر متطابقتان'}
                    </small>
                  )}
                  {pwErr && <small className="mt no">{pwErr}</small>}
                  <div className="ft" style={{ marginTop: '12px' }}>
                    <span />
                    <button type="button" className="btn sm" disabled={!pwCanSubmit || pwBusy} onClick={() => void submitPasswordChange()}>
                      <SpIcon name="lock" /> {pwBusy ? 'جارٍ الحفظ...' : 'حفظ كلمة السر'}
                    </button>
                  </div>
                </>
              )}
            </div>
            <div className="card rv">
              <h3>
                <SpIcon name="shield" /> حالة الأمان
              </h3>
              <div className="row2">
                <span className="bx">
                  <SpIcon name="phone" />
                </span>
                <div>
                  <b>هذا الجهاز</b>
                  <small>متصل الآن عبر جلسة مشفّرة</small>
                </div>
                <span className="bg ok">نشط</span>
              </div>
            </div>
          </div>
        )}

        {/* TAB 11: HELP & MESSAGE TEACHER */}
        {tab === 'help' && (
          <div className="two2">
            <div className="card rv">
              <h3>
                <SpIcon name="help" /> الأسئلة الشائعة
              </h3>
              {[
                ['كيف أسلّم الواجب؟', 'افتح قسم «الواجبات» واختر الواجب ثم اضغط «تقديم الحل»، اكتب إجابتك أو ارفع صور الحل وأرسلها للأستاذ.'],
                ['لماذا بعض الوحدات مقفلة؟', 'يفتح الأستاذ الوحدات تباعاً. بمجرد فتح وحدة جديدة تصلك رسالة وتظهر لك فوراً.'],
                ['كيف أغيّر رقم هاتفي؟', 'من تبويب «بياناتي» اضغط على بطاقة رقم الهاتف. أما بقية البيانات فمحمية ويغيّرها الأستاذ أو الإدارة.'],
                ['كيف أكسب النقاط والأوسمة؟', 'أنجز الدروس وسلّم الواجبات وحلّ الاختبارات واستلم تحديات الأسبوع أو استخدم مؤقت التركيز.'],
              ].map(([q, a]) => (
                <details key={q} className="fq">
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
            <div>
              <div className="card rv">
                <h3>
                  <SpIcon name="send" /> راسل الأستاذ
                </h3>
                <div className="dchips" style={{ marginTop: '10px' }}>
                  {['سؤال دراسي', 'مشكلة تقنية', 'اقتراح'].map((sub) => (
                    <button
                      key={sub}
                      type="button"
                      className={msgSubject === sub ? 'a' : ''}
                      onClick={() => setMsgSubject(sub)}
                    >
                      {sub}
                    </button>
                  ))}
                </div>
                <textarea
                  className="fld"
                  rows={4}
                  style={{ width: '100%', marginTop: '10px' }}
                  placeholder="اكتب رسالتك هنا..."
                  value={msgBody}
                  onChange={(e) => setMsgBody(e.target.value)}
                />
                <div className="ft">
                  <span />
                  <button type="button" className="btn sm" disabled={msgBusy} onClick={() => void sendMessageToTeacher()}>
                    <SpIcon name="send" /> {msgBusy ? 'جارٍ الإرسال...' : 'إرسال'}
                  </button>
                </div>
              </div>

              {(portal?.messages ?? []).length > 0 && (
                <div className="card rv" style={{ marginTop: '18px' }}>
                  <h3>رسائلي السابقة</h3>
                  {portal!.messages.map((m) => (
                    <div key={m.id} style={{ padding: '10px 0', borderTop: '1px solid var(--line)' }}>
                      <span className={`bg ${m.status === 'replied' ? 'ok' : 'y'}`}>
                        {m.status === 'replied' ? 'تم الرد' : 'قيد المراجعة'}
                      </span>{' '}
                      <b>{m.subject}</b>
                      <p style={{ marginTop: '4px' }}>{m.body}</p>
                      {m.teacher_reply && (
                        <div style={{ marginTop: '6px', padding: '8px 12px', borderRadius: '12px', background: 'var(--soft)' }}>
                          <b>رد الأستاذ:</b> {m.teacher_reply}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* PHONE MODAL */}
      <div
        className={`mo ${phoneModal ? 'on' : ''}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) setPhoneModal(false);
        }}
      >
        <div className="md">
          <button type="button" className="ib2 x" onClick={() => setPhoneModal(false)} aria-label="إغلاق">
            <SpIcon name="x" />
          </button>
          <h2>تعديل رقم الهاتف</h2>
          <p style={{ color: 'var(--muted)', margin: '8px 0' }}>بقية البيانات مقفلة للقراءة فقط.</p>
          <input
            className="fld"
            style={{ width: '100%' }}
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
          />
          <div className="ft" style={{ marginTop: '14px' }}>
            <button type="button" className="btn sm gh" onClick={() => setPhoneModal(false)}>
              إلغاء
            </button>
            <button
              type="button"
              className="btn sm"
              onClick={() => {
                void onSavePhone(phoneInput);
                setPhoneModal(false);
                toast('تم حفظ رقم الهاتف', 'check');
              }}
            >
              حفظ الرقم
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
