import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'wouter';
import {
  useGetStudentDashboard,
  useListAssessments,
  useListAssignments,
  useLogoutAccount,
} from '@workspace/api-client-react';
import { SpIcon } from './StudentPortalIcons';
import { PlansAndSupportModal } from './PlansAndSupportModal';
import { getCairoDayIndex, getDailyGoalXp, getFocusTimerXp, type DailyGoalStatus } from '../lib/focus-goals';
import {
  getCairoMinuteOfDay,
  playSoftReminderChime,
  showBrowserReminder,
  urlBase64ToUint8Array,
  type ReminderClientView,
} from '../lib/reminders';
import '../student-portal.css';

export const LEVEL_NAMES = ['مبتدئ', 'متعلم', 'مجتهد', 'متميز', 'متقن', 'فصيح', 'بليغ'];
export const AVATAR_COLORS = ['#EAB308', '#22d3ee', '#f472b6', '#4ade80', '#a78bfa', '#fb923c'];

export function computeLevel(xp: number) {
  const l = Math.floor(Math.max(0, xp) / 400);
  return {
    n: l + 1,
    t: LEVEL_NAMES[Math.min(l, LEVEL_NAMES.length - 1)],
    cur: Math.max(0, xp) % 400,
    p: Math.round((Math.max(0, xp) % 400) / 4),
  };
}

export type PortalOverview = {
  profile: {
    student_id: string;
    xp: number;
    streak: number;
    longest_streak: number;
    daily_goal_minutes: number;
    today_minutes: number;
    weekly_minutes: number[];
    study_days: number[];
    reminder_enabled: boolean;
    reminder_time: string;
    avatar_color_idx: number;
    bio: string;
    privacy_leaderboard: boolean;
    privacy_level: boolean;
    settings: { anim: number; fs: number; nt: number; na: number; nc: number; dark: number };
    claimed_challenges: string[];
    earned_badges: string[];
  };
  dailyGoalStatus?: DailyGoalStatus;
  reminderState?: ReminderClientView;
  vapidPublicKey?: string | null;
  notes: Array<{ id: string; content: string; created_at: string }>;
  focusSessions: Array<{
    id: string; duration_minutes: number; planned_minutes?: number; xp_earned: number;
    completed_at: string | null; started_at?: string; ended_at?: string | null;
    status?: 'running' | 'paused' | 'completed' | 'cancelled'; active_seconds?: number;
    segment_started_at?: string | null;
  }>;
  activityLog: Array<{ id: string; title: string; icon: string; xp_delta: number; created_at: string }>;
  messages: Array<{
    id: string;
    subject: string;
    body: string;
    teacher_reply: string;
    status: string;
    created_at: string;
    replied_at?: string;
  }>;
  challenges: Array<{
    id: string;
    title: string;
    icon: string;
    target_count: number;
    xp_reward: number;
    metric_key: string;
    current_count: number;
    claimed: boolean;
  }>;
  leaderboard: Array<{
    id: string;
    name: string;
    xp: number;
    assignCount?: number;
    notebookCount?: number;
    lessonsCount?: number;
    isMe: boolean;
  }>;
  metrics: {
    completedLessonsCount: number;
    examAvg: number;
    highExamsCount: number;
    assignCount: number;
    focusCount: number;
  };
};

export type BrowserNotifPermission = 'granted' | 'denied' | 'default' | 'unsupported';

type PortalCtxValue = {
  portal: PortalOverview | null;
  reloadPortal: () => Promise<void>;
  toast: (msg: string, icon?: string) => void;
  dark: boolean;
  toggleDark: () => void;
  updatePortalProfile: (patch: Record<string, unknown>) => Promise<boolean>;
  openPlansSupport: (mode: 'plans' | 'support', planName?: string) => void;
  reminders: {
    permission: BrowserNotifPermission;
    pushConnected: boolean;
    pushSupported: boolean;
    busy: boolean;
    refreshPermission: () => BrowserNotifPermission;
    toggleReminderWithPermission: () => Promise<void>;
    requestAndSyncPush: () => Promise<BrowserNotifPermission>;
    sendTestNotification: () => Promise<void>;
  };
  focusTimer: {
    ready: boolean;
    engaged: boolean;
    dockVisible: boolean;
    sessionId: string | null;
    duration: number;
    remaining: number;
    running: boolean;
    completionId: string | null;
    setDuration: (minutes: number) => void;
    toggle: () => void;
    reset: () => void;
    hideDock: () => void;
    showDock: () => void;
  };
};

type FocusTimerState = {
  duration: number;
  remaining: number;
  running: boolean;
  engaged: boolean;
  dockVisible: boolean;
  sessionId: string | null;
  endsAt: number | null;
  completionId: string | null;
};

const focusSubmissionsInFlight = new Set<string>();
const focusTimerKey = (studentId: string) => `arz_focus_timer_v1:${studentId}`;
const focusPageLoadId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const freshFocusTimer = (): FocusTimerState => ({ duration: 25, remaining: 25 * 60, running: false, engaged: false, dockVisible: false, sessionId: null, endsAt: null, completionId: null });
function readFocusTimer(studentId: string): FocusTimerState {
  try {
    const raw = localStorage.getItem(focusTimerKey(studentId));
    if (!raw) return freshFocusTimer();
    const saved = JSON.parse(raw) as Partial<FocusTimerState>;
    const duration = [15, 25, 45].includes(Number(saved.duration)) ? Number(saved.duration) : 25;
    const savedEndsAt = Number(saved.endsAt);
    if (saved.running && Number.isFinite(savedEndsAt) && savedEndsAt > 0 && savedEndsAt > Date.now()) {
      const endsAt = savedEndsAt;
      return { duration, remaining: Math.ceil((endsAt - Date.now()) / 1000), running: true, engaged: true, dockVisible: saved.dockVisible !== false, sessionId: saved.sessionId || null, endsAt, completionId: null };
    }
    if (saved.running && Number.isFinite(savedEndsAt) && savedEndsAt > 0 && savedEndsAt <= Date.now()) {
      return { duration, remaining: 0, running: false, engaged: true, dockVisible: saved.dockVisible !== false, sessionId: saved.sessionId || null, endsAt: null, completionId: saved.completionId || `${studentId}-${savedEndsAt}` };
    }
    const remaining = Number(saved.remaining);
    const sessionId = saved.sessionId || null;
    const completionId = saved.completionId || null;
    const engaged = Boolean(completionId || (sessionId && saved.engaged));
    const safeRemaining = !sessionId && !completionId
      ? duration * 60
      : Number.isFinite(remaining)
        ? Math.max(0, remaining)
        : duration * 60;
    return { duration, remaining: safeRemaining, running: false, engaged, dockVisible: engaged && saved.dockVisible !== false, sessionId, endsAt: null, completionId };
  } catch {
    return freshFocusTimer();
  }
}

const PortalCtx = createContext<PortalCtxValue | null>(null);

export function useStudentPortal() {
  return useContext(PortalCtx);
}

function StudentFocusDock() {
  const portalCtx = useStudentPortal();
  if (!portalCtx?.focusTimer.ready || !portalCtx.focusTimer.engaged || !portalCtx.focusTimer.dockVisible) return null;
  const { focusTimer } = portalCtx;
  if (!focusTimer.sessionId || focusTimer.completionId || focusTimer.remaining <= 0) return null;
  const dailyGoal = Number(portalCtx.portal?.profile?.daily_goal_minutes || 0);
  const todayMinutes = Number(portalCtx.portal?.profile?.today_minutes || 0);
  const liveFocusMinutes = focusTimer.sessionId && !focusTimer.completionId
    ? Math.floor(Math.max(0, focusTimer.duration * 60 - focusTimer.remaining) / 60)
    : 0;
  const goalMinutes = todayMinutes + liveFocusMinutes;
  const goalLabel = dailyGoal > 0 ? `${Math.min(goalMinutes, dailyGoal)}/${dailyGoal}` : '—';
  const remaining = focusTimer.remaining;
  const label = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
  const progress = Math.min(100, Math.max(0, ((focusTimer.duration * 60 - remaining) / (focusTimer.duration * 60)) * 100));

  return (
    <div className="sp-focus-dock" dir="rtl" role="timer" aria-live="off" aria-label={`مؤقت التركيز ${label}، مدة الجلسة ${focusTimer.duration} دقيقة، تقدم الهدف اليومي ${goalLabel}`} style={{ '--focus-progress': `${progress}%` } as React.CSSProperties}>
      <span className="sp-focus-dock__mini-icon"><SpIcon name="timer" /></span>
      <b dir="ltr">{label}</b>
      <small>{focusTimer.duration} د</small>
      <small className="sp-focus-dock__goal" title={dailyGoal > 0 ? `تقدم الهدف اليومي: ${goalLabel} دقيقة` : 'لم يتم تحديد هدف يومي'}><SpIcon name="tg" />{goalLabel}</small>
      {remaining > 0 && (
        <button type="button" className="sp-focus-dock__pause" onClick={focusTimer.toggle} aria-label={focusTimer.running ? 'إيقاف مؤقت التركيز' : 'متابعة مؤقت التركيز'}>
          {focusTimer.running ? <span aria-hidden="true">Ⅱ</span> : <SpIcon name="play" />}
        </button>
      )}
      <i className={focusTimer.running ? 'is-running' : 'is-paused'} aria-hidden="true" />
    </div>
  );
}

const ROUTE_TITLES: Array<[string, string]> = [
  ['/student/courses/', 'دروس الوحدة'],
  ['/student/courses', 'الوحدات التعليمية'],
  ['/student/foundation', 'التأسيس'],
  ['/student/summaries', 'الملخصات وأوراق العمل'],
  ['/student/notebook', 'دفتري'],
  ['/student/assessments', 'التقييمات'],
  ['/student/assignments', 'الواجبات'],
  ['/student/announcements', 'الإعلانات'],
  ['/student/profile', 'ملفي الشخصي'],
  ['/student', 'نظرة عامة'],
];

const PROFILE_TABS_META: Array<[string, string, string, string]> = [
  ['me', 'user', 'بياناتي', 'بياناتك وبطاقة الطالب'],
  ['notif', 'bell', 'الإشعارات', 'كل تنبيهاتك في مكان واحد'],
  ['act', 'list', 'نشاطي', 'سجل نشاطك واختصارات الأقسام'],
  ['stats', 'chart', 'إحصائياتي', 'نشاطك وتقدمك وترتيبك'],
  ['ach', 'trophy', 'إنجازاتي', 'أوسمتك وتحديات الأسبوع'],
  ['focus', 'timer', 'وقت التركيز', 'مؤقت دراسة يمنحك نقاطاً'],
  ['notes', 'note', 'ملاحظاتي', 'ملاحظات سريعة محفوظة'],
  ['goals', 'tg', 'أهدافي', 'هدفك اليومي وتذكير الدراسة'],
  ['set', 'tune', 'الإعدادات', 'المظهر والإشعارات والخصوصية'],
  ['sec', 'key', 'الأمان', 'كلمة السر والحماية'],
  ['help', 'help', 'المساعدة', 'أسئلة شائعة وراسل الأستاذ'],
];

function getCairoDayKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value || '00';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function GlobalSiteTimeTracker() {
  const dashQuery = useGetStudentDashboard();
  const studentId = dashQuery.data?.student?.id;

  useEffect(() => {
    if (!studentId) return;

    let activeDayKey = getCairoDayKey();
    const makeId = () => {
      try { return crypto.randomUUID(); } catch { return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }); }
    };
    const loadDayState = (day: string) => {
      const stateKey = `arz_focus_site_time_v1:${studentId}:${day}`;
      let saved: { trackerId?: string; totalSeconds?: number; lastSyncedTotal?: number } = {};
      try { saved = JSON.parse(localStorage.getItem(stateKey) || '{}'); } catch { /* ignore */ }
      if (!saved.trackerId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved.trackerId)) {
        saved.trackerId = makeId();
      }
      const totalSeconds = Math.min(86400, Math.max(0, Math.floor(Number(saved.totalSeconds) || 0)));
      const lastSyncedTotal = Math.min(totalSeconds, Math.max(0, Math.floor(Number(saved.lastSyncedTotal) || 0)));
      return { stateKey, trackerId: saved.trackerId, totalSeconds, lastSyncedTotal };
    };

    let dayState = loadDayState(activeDayKey);
    let totalMs = dayState.totalSeconds * 1000;
    let lastTickAt = Date.now();
    let lastDisplayedMinute = -1;
    let serverTodayBase = 0;
    let inFlight = false;
    let retryAfter = 0;
    let hadLease = false;
    const pageToken = focusPageLoadId;

    void fetch('/api/student-portal/overview', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.profile && Number.isFinite(Number(d.profile.today_minutes))) {
          serverTodayBase = Number(d.profile.today_minutes);
          const unsyncedMin = Math.floor(dayState.totalSeconds / 60) - Math.floor(dayState.lastSyncedTotal / 60);
          window.dispatchEvent(new CustomEvent('ard-site-time-updated', {
            detail: { todayMinutes: serverTodayBase + Math.max(0, unsyncedMin) },
          }));
        }
      })
      .catch(() => undefined);

    const persistLocal = () => {
      try {
        localStorage.setItem(dayState.stateKey, JSON.stringify({
          trackerId: dayState.trackerId,
          totalSeconds: dayState.totalSeconds,
          lastSyncedTotal: dayState.lastSyncedTotal,
        }));
      } catch { /* ignore */ }
    };

    const acquireLease = (day: string) => {
      const leaseKey = `arz_focus_site_lease_v1:${studentId}:${day}`;
      try {
        const current = JSON.parse(localStorage.getItem(leaseKey) || '{}');
        const time = Date.now();
        if (current.owner && current.owner !== pageToken && Number(current.expiresAt) > time) return false;
        localStorage.setItem(leaseKey, JSON.stringify({ owner: pageToken, expiresAt: time + 15000 }));
        return JSON.parse(localStorage.getItem(leaseKey) || '{}').owner === pageToken;
      } catch { return true; }
    };

    const isFocusSessionRunning = () => {
      try {
        const raw = localStorage.getItem(focusTimerKey(studentId));
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        return Boolean(parsed?.running && Number(parsed?.endsAt) > Date.now());
      } catch { return false; }
    };

    const sync = (keepalive = false) => {
      if (inFlight || Date.now() < retryAfter || dayState.totalSeconds <= dayState.lastSyncedTotal) return;
      inFlight = true;
      const sentTotal = dayState.totalSeconds;
      const sentTracker = dayState.trackerId;
      void fetch('/api/student-portal/focus/site-time', {
        method: 'POST',
        credentials: 'include',
        keepalive,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trackerId: sentTracker, totalSeconds: sentTotal }),
      }).then(async (response) => {
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.ok) throw new Error(result.detail || result.error || 'site_time_sync_failed');
        dayState.lastSyncedTotal = Math.max(dayState.lastSyncedTotal, sentTotal);
        if (Number.isFinite(Number(result.todayMinutes))) {
          serverTodayBase = Number(result.todayMinutes);
          const todayMinutes = serverTodayBase + Math.max(0, Math.floor(dayState.totalSeconds / 60) - Math.floor(dayState.lastSyncedTotal / 60));
          window.dispatchEvent(new CustomEvent('ard-site-time-updated', {
            detail: {
              todayMinutes,
              weeklyMinutes: Array.isArray(result.weeklyMinutes) ? result.weeklyMinutes : undefined,
              goalCompleted: Boolean(result.goalCompleted),
              goalXpEarned: Number(result.goalXpEarned || 0),
              totalXp: Number.isFinite(Number(result.totalXp)) ? Number(result.totalXp) : undefined,
              dailyGoalStatus: result.dailyGoalStatus,
            },
          }));
        }
        retryAfter = 0;
        persistLocal();
      }).catch(() => {
        retryAfter = Date.now() + 60 * 1000;
      }).finally(() => { inFlight = false; });
    };

    const tick = (flushNow = false, keepalive = false) => {
      const currentDay = getCairoDayKey();
      if (currentDay !== activeDayKey) {
        activeDayKey = currentDay;
        dayState = loadDayState(currentDay);
        totalMs = dayState.totalSeconds * 1000;
        serverTodayBase = 0;
        lastDisplayedMinute = 0;
        window.dispatchEvent(new CustomEvent('ard-site-time-updated', { detail: { todayMinutes: 0, dayReset: true } }));
        void fetch('/api/student-portal/overview', { credentials: 'include' }).catch(() => undefined);
      }

      const time = Date.now();
      const ownsLease = acquireLease(activeDayKey);
      if (!ownsLease || document.visibilityState !== 'visible' || isFocusSessionRunning()) {
        lastTickAt = time;
        hadLease = false;
        if (flushNow) sync(keepalive);
        return;
      }

      if (!hadLease) {
        lastTickAt = time;
        hadLease = true;
      } else {
        totalMs += Math.max(0, Math.min(10000, time - lastTickAt));
        lastTickAt = time;
        dayState.totalSeconds = Math.min(86400, Math.floor(totalMs / 1000));
        persistLocal();
      }

      const unsyncedMinutes = Math.floor(dayState.totalSeconds / 60) - Math.floor(dayState.lastSyncedTotal / 60);
      if (unsyncedMinutes !== lastDisplayedMinute && unsyncedMinutes >= 0) {
        lastDisplayedMinute = unsyncedMinutes;
        window.dispatchEvent(new CustomEvent('ard-site-time-updated', {
          detail: { todayMinutes: serverTodayBase + unsyncedMinutes },
        }));
      }

      if (flushNow || unsyncedMinutes >= 1 || dayState.totalSeconds - dayState.lastSyncedTotal >= 60) {
        sync(keepalive);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') tick(true, true);
      else { hadLease = false; lastTickAt = Date.now(); tick(); }
    };
    let lastExitBeaconAt = 0;
    const onPageHide = () => {
      const willSyncSiteTime = dayState.totalSeconds > dayState.lastSyncedTotal;
      tick(true, true);
      const now = Date.now();
      if (!willSyncSiteTime && now - lastExitBeaconAt > 5 * 60 * 1000 && typeof navigator.sendBeacon === 'function') {
        lastExitBeaconAt = now;
        try {
          navigator.sendBeacon('/api/student-portal/reminders/visit-exit', new Blob(['{}'], { type: 'application/json' }));
        } catch {
          /* ignore */
        }
      }
    };
    const timer = window.setInterval(() => tick(), 5000);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    tick();

    return () => {
      tick(true, true);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      try {
        const leaseKey = `arz_focus_site_lease_v1:${studentId}:${activeDayKey}`;
        const current = JSON.parse(localStorage.getItem(leaseKey) || '{}');
        if (current.owner === pageToken) localStorage.removeItem(leaseKey);
      } catch { /* ignore */ }
    };
  }, [studentId]);

  return null;
}

export function StudentPortalShell({
  platformName,
  children,
}: {
  platformName: string;
  children: ReactNode;
}) {
  const [location, setLocation] = useLocation();
  const dashQuery = useGetStudentDashboard();
  const studentId = dashQuery.data?.student?.id;
  const annQuery = useQuery({
    queryKey: ['student-announcements', studentId],
    enabled: Boolean(studentId),
    staleTime: 60_000,
    queryFn: async () => {
      const response = await fetch('/api/curriculum/announcements', { credentials: 'include' });
      if (!response.ok) throw new Error('تعذر تحميل الإعلانات');
      return response.json() as Promise<Array<{ id: string; title: string; body: string; date: string }>>;
    },
  });
  const assessQuery = useListAssessments();
  const assignQuery = useListAssignments();
  const logout = useLogoutAccount();

  const [portal, setPortal] = useState<PortalOverview | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [ddOpen, setDdOpen] = useState<'notif' | 'profile' | null>(null);
  const [plansModalMode, setPlansModalMode] = useState<'plans' | 'support' | null>(null);
  const [plansPrefillPlan, setPlansPrefillPlan] = useState('');
  const [notifFilter, setNotifFilter] = useState<'all' | 'u' | 'task'>('all');
  const [readIds, setReadIds] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('arz_read_notifs') || '[]');
    } catch {
      return [];
    }
  });
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('arz_dark') === '1';
    } catch {
      return false;
    }
  });
  const [logoutModal, setLogoutModal] = useState(false);
  const [toasts, setToasts] = useState<Array<{ id: number; msg: string; icon: string }>>([]);
  const [focusTimer, setFocusTimer] = useState<FocusTimerState>(() => studentId ? readFocusTimer(studentId) : freshFocusTimer());
  const [focusTimerReadyFor, setFocusTimerReadyFor] = useState(studentId || '');
  const focusActionInFlight = useRef(false);

  const toast = useCallback((msg: string, icon = 'check') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, msg, icon }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3100);
  }, []);

  const reloadPortal = useCallback(async () => {
    try {
      const r = await fetch('/api/student-portal/overview', { credentials: 'include' });
      if (r.ok) {
        const d = (await r.json()) as PortalOverview;
        setPortal(d);
        const active = d.focusSessions?.find((session) => session.status === 'running' || session.status === 'paused');
        if (active) {
          const duration = Number(active.planned_minutes || active.duration_minutes || 25);
          const running = active.status === 'running';
          const segmentStartedAt = active.segment_started_at ? Date.parse(active.segment_started_at) : 0;
          const segmentSeconds = running && segmentStartedAt ? Math.max(0, Math.floor((Date.now() - segmentStartedAt) / 1000)) : 0;
          const remaining = Math.max(0, duration * 60 - Number(active.active_seconds || 0) - segmentSeconds);
          setFocusTimer((current) => ({
            ...current,
            duration,
            remaining,
            running,
            engaged: true,
            sessionId: active.id,
            completionId: null,
            endsAt: running ? Date.now() + remaining * 1000 : null,
          }));
        }
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!studentId) return;
    setFocusTimer(readFocusTimer(studentId));
    setFocusTimerReadyFor(studentId);
  }, [studentId]);

  useEffect(() => {
    if (!studentId || focusTimerReadyFor !== studentId || !focusTimer.running || !focusTimer.endsAt) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((focusTimer.endsAt! - Date.now()) / 1000));
      setFocusTimer((current) => {
        if (!current.running || current.endsAt !== focusTimer.endsAt) return current;
        if (remaining <= 0) {
          return { ...current, running: false, engaged: true, endsAt: null, remaining: 0, completionId: current.sessionId || current.completionId || `${studentId}-${Date.now()}` };
        }
        return current.remaining === remaining ? current : { ...current, remaining };
      });
    };
    tick();
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [focusTimerReadyFor, focusTimer.running, focusTimer.endsAt, studentId]);

  useEffect(() => {
    if (!studentId || focusTimerReadyFor !== studentId) return;
    try { localStorage.setItem(focusTimerKey(studentId), JSON.stringify(focusTimer)); } catch { /* التخزين المحلي اختياري */ }
  }, [focusTimerReadyFor, focusTimer, studentId]);

  // التحديث الفوري للهدف اليومي ونقاطه من المتتبع العام (يعمل في جميع الأقسام والدروس والاختبارات)
  useEffect(() => {
    const onSiteTime = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail) return;
      const goalXpEarned = Number(detail.goalXpEarned || 0);
      setPortal((current) => current ? {
        ...current,
        profile: {
          ...current.profile,
          today_minutes: Number.isFinite(Number(detail.todayMinutes)) ? Number(detail.todayMinutes) : current.profile.today_minutes,
          weekly_minutes: Array.isArray(detail.weeklyMinutes) ? detail.weeklyMinutes : current.profile.weekly_minutes,
          xp: Number.isFinite(Number(detail.totalXp)) ? Number(detail.totalXp) : current.profile.xp,
        },
        ...(detail.dailyGoalStatus ? { dailyGoalStatus: detail.dailyGoalStatus } : {}),
      } : current);
      if (goalXpEarned > 0) {
        toast(`ممتاز! حققت هدفك اليومي (+${goalXpEarned} نقطة خبرة) 🎉`, 'trophy');
        void reloadPortal();
      } else if (detail.dayReset) {
        void reloadPortal();
      }
    };
    window.addEventListener('ard-site-time-updated', onSiteTime);
    return () => window.removeEventListener('ard-site-time-updated', onSiteTime);
  }, [toast, reloadPortal]);

  useEffect(() => {
    const completionId = focusTimer.completionId;
    const sessionId = focusTimer.sessionId;
    if (!studentId || focusTimerReadyFor !== studentId || !completionId || !sessionId) return;
    const savedIdKey = `${focusTimerKey(studentId)}:saved`;
    try { if (localStorage.getItem(savedIdKey) === sessionId) return; } catch { /* تابع الحفظ */ }
    if (focusSubmissionsInFlight.has(sessionId)) return;
    focusSubmissionsInFlight.add(sessionId);
    void (async () => {
      try {
        const response = await fetch(`/api/student-portal/focus/${encodeURIComponent(sessionId)}/complete`, { method: 'POST', credentials: 'include' });
        const result = await response.json().catch(() => ({}));
        if (response.status === 409 && Number(result.remainingSeconds) > 0) {
          const waitSeconds = Math.min(5, Number(result.remainingSeconds));
          setFocusTimer((current) => current.sessionId === sessionId
            ? { ...current, running: true, engaged: true, remaining: waitSeconds, endsAt: Date.now() + waitSeconds * 1000, completionId: null }
            : current);
          return;
        }
        if (!response.ok) throw new Error(result.error || 'focus_save_failed');
        try { localStorage.setItem(savedIdKey, sessionId); } catch { /* لا يمنع الحفظ */ }
        await reloadPortal();
        const earnedSessionXp = Number(result.xpEarned) || getFocusTimerXp(focusTimer.duration);
        const earnedGoalXp = Number(result.goalXpEarned || 0);
        toast(`أحسنت! أنهيت ${result.durationMinutes || focusTimer.duration} دقيقة تركيز (+${earnedSessionXp} نقطة خبرة)`, 'trophy');
        if (earnedGoalXp > 0) {
          toast(`مبارك! حققت هدفك اليومي (+${earnedGoalXp} نقطة خبرة إضافية) 🎉`, 'tg');
        }
        setFocusTimer((current) => current.sessionId === sessionId
          ? {
              ...current,
              running: false,
              engaged: false,
              dockVisible: false,
              sessionId: null,
              endsAt: null,
              completionId: null,
            }
          : current);
      } catch {
        toast('اكتملت الجلسة، لكن تعذر حفظها. تحقق من اتصالك بالإنترنت.', 'rf');
      } finally {
        focusSubmissionsInFlight.delete(sessionId);
      }
    })();
  }, [focusTimerReadyFor, focusTimer.completionId, focusTimer.sessionId, focusTimer.duration, studentId, reloadPortal, toast]);

  const setFocusDuration = useCallback((minutes: number) => {
    if (![15, 25, 45].includes(minutes)) return;
    if (focusTimer.running || focusTimer.sessionId) return;
    setFocusTimer((current) => ({ ...current, duration: minutes, remaining: minutes * 60, running: false, engaged: false, dockVisible: false, sessionId: null, endsAt: null, completionId: null }));
  }, [focusTimer.sessionId, focusTimer.running]);
  const toggleFocusTimer = useCallback(async () => {
    if (!studentId || focusActionInFlight.current) return;
    focusActionInFlight.current = true;
    const current = focusTimer;
    try {
      if (current.running && current.sessionId) {
        const response = await fetch(`/api/student-portal/focus/${encodeURIComponent(current.sessionId)}/pause`, { method: 'POST', credentials: 'include' });
        if (!response.ok) throw new Error('تعذر إيقاف المؤقت مؤقتاً.');
        const data = await response.json();
        const remaining = Math.max(0, current.duration * 60 - Number(data.activeSeconds || 0));
        setFocusTimer((state) => state.sessionId === current.sessionId
          ? { ...state, remaining, running: false, engaged: true, endsAt: null }
          : state);
      } else if (current.sessionId && current.engaged && current.remaining > 0) {
        const response = await fetch(`/api/student-portal/focus/${encodeURIComponent(current.sessionId)}/resume`, { method: 'POST', credentials: 'include' });
        if (!response.ok) throw new Error('تعذر متابعة المؤقت.');
        const data = await response.json();
        const startedAt = Date.parse(data.segmentStartedAt || '');
        const elapsed = Number.isFinite(startedAt) && startedAt > 0 ? Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) : 0;
        const remaining = Math.max(0, current.duration * 60 - Number(data.activeSeconds || 0) - elapsed);
        setFocusTimer((state) => state.sessionId === current.sessionId
          ? { ...state, remaining, running: true, engaged: true, dockVisible: true, endsAt: Date.now() + remaining * 1000, completionId: null }
          : state);
      } else {
        const response = await fetch('/api/student-portal/focus/start', {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ plannedMinutes: current.duration }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.session?.id) throw new Error(data.detail ? `${data.error || 'تعذر بدء المؤقت.'} ${data.detail}` : (data.error || 'تعذر بدء المؤقت وحفظ الجلسة.'));
        const session = data.session;
        const duration = Number(session.planned_minutes || current.duration);
        const running = session.status === 'running';
        const startedAt = Date.parse(session.segment_started_at || '');
        const elapsed = running && Number.isFinite(startedAt) && startedAt > 0 ? Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) : 0;
        const remaining = Math.max(0, duration * 60 - Number(session.active_seconds || 0) - elapsed);
        setFocusTimer((state) => ({
          ...state,
          duration,
          remaining,
          running,
          engaged: true,
          dockVisible: true,
          sessionId: session.id,
          endsAt: running ? Date.now() + remaining * 1000 : null,
          completionId: null,
        }));
      }
    } catch (error: any) {
      toast(error?.message || 'تعذر تحديث جلسة التركيز.', 'rf');
    } finally {
      focusActionInFlight.current = false;
    }
  }, [studentId, focusTimer, toast]);
  const resetFocusTimer = useCallback(() => {
    const activeSessionId = focusTimer.sessionId;
    setFocusTimer((current) => ({ ...current, remaining: current.duration * 60, running: false, engaged: false, dockVisible: false, sessionId: null, endsAt: null, completionId: null }));
    if (activeSessionId) {
      void fetch(`/api/student-portal/focus/${encodeURIComponent(activeSessionId)}/cancel`, { method: 'POST', credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data) return;
          const credited = Number(data.creditedMinutes || 0);
          const goalXp = Number(data.goalXpEarned || 0);
          if (goalXp > 0) {
            toast(`تم حفظ ${credited} دقيقة وتحقيق هدفك اليومي (+${goalXp} نقطة خبرة) 🎉`, 'trophy');
          } else if (credited >= 1) {
            toast(`تم حفظ ${credited} دقيقة في تقدم هدفك اليومي`, 'check');
          }
          if (credited >= 1 || goalXp > 0) void reloadPortal();
        })
        .catch(() => undefined);
    }
  }, [focusTimer.sessionId, reloadPortal, toast]);
  const hideFocusDock = useCallback(() => setFocusTimer((current) => ({ ...current, dockVisible: false })), []);
  const showFocusDock = useCallback(() => setFocusTimer((current) => ({ ...current, dockVisible: true })), []);

  useEffect(() => {
    void reloadPortal();
  }, [reloadPortal]);

  const updatePortalProfile = useCallback(
    async (patch: Record<string, unknown>) => {
      const goalUpdate = typeof patch.daily_goal_minutes === 'number';
      const previousGoal = portal?.profile.daily_goal_minutes ?? 0;
      const previousProfile = portal?.profile;
      const previousReminderState = portal?.reminderState;
      const reminderPrefsPatch =
        patch.reminderPrefs && typeof patch.reminderPrefs === 'object'
          ? (patch.reminderPrefs as Record<string, unknown>)
          : null;
      const nextFs = (patch.settings as any)?.fs;
      if (typeof nextFs === 'number' && Number.isFinite(nextFs)) {
        document.documentElement.style.fontSize = `${nextFs}px`;
      }
      setPortal((current) => current ? {
        ...current,
        profile: { ...current.profile, ...(patch as any) },
        reminderState:
          current.reminderState && reminderPrefsPatch
            ? { ...current.reminderState, ...reminderPrefsPatch }
            : current.reminderState,
      } : current);
      if (goalUpdate) {
        setFocusTimer((current) => current.running || current.sessionId || current.completionId
          ? current
          : { ...current, engaged: false, dockVisible: false });
      }
      try {
        const controller = new AbortController();
        const requestTimeout = window.setTimeout(() => controller.abort(), 15_000);
        let response: Response;
        try {
          response = await fetch('/api/student-portal/profile', {
            method: 'PATCH',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
            signal: controller.signal,
          });
        } finally {
          window.clearTimeout(requestTimeout);
        }
        if (!response.ok) {
          const result = await response.json().catch(() => ({}));
          throw new Error(result.detail ? `${result.error || 'تعذر حفظ الإعداد.'} ${result.detail}` : (result.error || 'تعذر حفظ الإعداد. حاول مرة أخرى.'));
        }
        const result = await response.json().catch(() => ({}));
        if (result?.reminderState) {
          setPortal((current) => current ? { ...current, reminderState: result.reminderState } : current);
        }
        if (goalUpdate) {
          const savedGoal = Number(result.profile?.daily_goal_minutes);
          const goalXpEarned = Number(result.goalXpEarned || 0);
          setPortal((current) => current ? {
            ...current,
            profile: {
              ...current.profile,
              ...(Number.isFinite(savedGoal) ? { daily_goal_minutes: savedGoal } : {}),
              ...(Number.isFinite(Number(result.totalXp)) ? { xp: Number(result.totalXp) } : {}),
            },
            ...(result.dailyGoalStatus ? { dailyGoalStatus: result.dailyGoalStatus } : {}),
          } : current);
          if (goalXpEarned > 0) {
            toast(`أحسنت! حققت هدفك اليومي وتمت إضافة +${goalXpEarned} نقطة خبرة 🎉`, 'trophy');
          }
          void reloadPortal();
        }
        return true;
      } catch (error: any) {
        if (previousProfile) {
          setPortal((current) => current ? {
            ...current,
            profile: previousProfile,
            ...(previousReminderState ? { reminderState: previousReminderState } : {}),
          } : current);
          document.documentElement.style.fontSize = `${previousProfile.settings?.fs ?? 16}px`;
        }
        if (goalUpdate) {
          setPortal((current) => current ? { ...current, profile: { ...current.profile, daily_goal_minutes: previousGoal } } : current);
          setFocusTimer((current) => current.running || current.sessionId || current.completionId
            ? current
            : { ...current, engaged: false, dockVisible: false });
        }
        toast(error?.name === 'AbortError'
          ? 'استغرق الحفظ وقتاً أطول من المتوقع. تحقق من الاتصال ثم أعد المحاولة.'
          : error?.message || 'تعذر حفظ التغيير في قاعدة البيانات. أعد المحاولة بعد التحقق من الاتصال.', 'rf');
        return false;
      }
    },
    [portal?.profile, portal?.reminderState, reloadPortal, toast]
  );

  const toggleDark = useCallback(() => {
    setDark((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('arz_dark', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  // -------------------------------------------------------------------------
  // نظام الإشعارات الذكي (أذونات المتصفح + Web Push في الخلفية + المجدول الداخلي)
  // -------------------------------------------------------------------------
  const readBrowserPermission = useCallback((): BrowserNotifPermission => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return window.Notification.permission as BrowserNotifPermission;
  }, []);

  const [notifPermission, setNotifPermission] = useState<BrowserNotifPermission>(() => readBrowserPermission());
  const [pushConnected, setPushConnected] = useState(false);
  const [reminderBusy, setReminderBusy] = useState(false);
  const pushSyncedRef = useRef(false);
  const pushSupported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  const refreshPermission = useCallback(() => {
    const p = readBrowserPermission();
    setNotifPermission(p);
    return p;
  }, [readBrowserPermission]);

  const syncPushSubscription = useCallback(async (vapidKey?: string | null) => {
    const key = vapidKey ?? portal?.vapidPublicKey;
    if (!pushSupported || readBrowserPermission() !== 'granted' || !key) return false;
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        const appServerKey = urlBase64ToUint8Array(key);
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey.buffer as ArrayBuffer,
        });
      }
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return false;

      const existingEndpoints = portal?.reminderState?.pushEndpoints ?? [];
      if (existingEndpoints.includes(json.endpoint)) {
        setPushConnected(true);
        return true;
      }

      const uaLabel = /Mobile|Android|iPhone/i.test(navigator.userAgent) ? 'هاتف' : 'متصفح الويب';
      const resp = await fetch('/api/student-portal/reminders/push-subscribe', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: json, ua: uaLabel }),
      });
      if (resp.ok) {
        const data = await resp.json().catch(() => ({}));
        setPushConnected(true);
        if (data?.reminderState) {
          setPortal((cur) => (cur ? { ...cur, reminderState: data.reminderState } : cur));
        }
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [portal?.reminderState?.pushEndpoints, portal?.vapidPublicKey, pushSupported, readBrowserPermission]);

  const requestAndSyncPush = useCallback(async (): Promise<BrowserNotifPermission> => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifPermission('unsupported');
      return 'unsupported';
    }
    setReminderBusy(true);
    try {
      let perm = window.Notification.permission as BrowserNotifPermission;
      if (perm === 'default') {
        perm = (await window.Notification.requestPermission()) as BrowserNotifPermission;
      }
      setNotifPermission(perm);
      if (perm === 'granted') {
        const ok = await syncPushSubscription();
        toast(
          ok
            ? 'تم تفعيل إشعارات المتصفح وربط جهازك بنجاح 🔔'
            : 'تم منح إذن الإشعارات بنجاح 🔔',
          'bell'
        );
      } else if (perm === 'denied') {
        toast('تم رفض إذن الإشعارات — اتبع خطوات التفعيل من إعدادات المتصفح', 'rf');
      }
      return perm;
    } finally {
      setReminderBusy(false);
    }
  }, [syncPushSubscription, toast]);

  const toggleReminderWithPermission = useCallback(async () => {
    if (reminderBusy) return;
    const currentlyEnabled = Boolean(portal?.profile?.reminder_enabled);
    if (currentlyEnabled) {
      setReminderBusy(true);
      try {
        const ok = await updatePortalProfile({ reminder_enabled: false });
        if (ok) toast('تم إيقاف تذكير الدراسة', 'bell');
      } finally {
        setReminderBusy(false);
      }
      return;
    }

    // عند التفعيل: نطلب إذن قوقل/المتصفح فوراً في نفس نقرة المستخدم
    setReminderBusy(true);
    try {
      let perm: BrowserNotifPermission = readBrowserPermission();
      if (perm === 'default' && typeof window !== 'undefined' && 'Notification' in window) {
        perm = (await window.Notification.requestPermission()) as BrowserNotifPermission;
        setNotifPermission(perm);
      }

      const ok = await updatePortalProfile({ reminder_enabled: true });
      if (!ok) return;

      if (perm === 'granted') {
        const synced = await syncPushSubscription();
        toast(
          synced
            ? 'تم تشغيل التذكير الذكي وربط المتصفح بنجاح 🔔'
            : 'تم تشغيل التذكير اليومي بنجاح 🔔',
          'bell'
        );
      } else if (perm === 'denied') {
        toast('تم حفظ التفعيل، لكن إشعارات المتصفح محظورة — فعّلها من رمز القفل بالأعلى', 'rf');
      } else {
        toast('تم تشغيل التذكير، امنح المتصفح إذن الإشعارات لاستلامها خارج الموقع', 'bell');
      }
    } finally {
      setReminderBusy(false);
    }
  }, [portal?.profile?.reminder_enabled, readBrowserPermission, reminderBusy, syncPushSubscription, toast, updatePortalProfile]);

  const sendTestNotification = useCallback(async () => {
    setReminderBusy(true);
    try {
      let perm = readBrowserPermission();
      if (perm === 'default' && typeof window !== 'undefined' && 'Notification' in window) {
        perm = (await window.Notification.requestPermission()) as BrowserNotifPermission;
        setNotifPermission(perm);
      }
      if (perm === 'granted') {
        await syncPushSubscription();
      }
      const resp = await fetch('/api/student-portal/reminders/test', {
        method: 'POST',
        credentials: 'include',
      });
      const data = await resp.json().catch(() => ({}));
      if (data?.reminderState) {
        setPortal((cur) => (cur ? { ...cur, reminderState: data.reminderState } : cur));
      }
      if (data?.ok && Number(data.sent) > 0) {
        if (portal?.reminderState?.soundEnabled !== false) playSoftReminderChime();
        toast('تم إرسال إشعار تجريبي حقيقي إلى جهازك! 🔔', 'bell');
        return;
      }
      // إذا لم يتوفر Web Push أو فشل الإرسال، اعرض إشعاراً محلياً فعلياً ولا
      // نظهر رسالة نجاح إلا بعد تأكيد المتصفح لعملية العرض.
      if (perm === 'granted') {
        const shown = await showBrowserReminder('تجربة تذكير أرض اللغة 🔔', {
          body: 'الإشعارات تعمل بنجاح! سنذكّرك في موعدك المختار يومياً.',
          tag: `ard-local-test-${Date.now()}`,
          data: { url: '/student/profile?tab=goals' },
        });
        if (shown) {
          if (portal?.reminderState?.soundEnabled !== false) playSoftReminderChime();
          toast('تم إظهار إشعار تجريبي على جهازك 🔔', 'bell');
          return;
        }
        toast('المتصفح منع إظهار الإشعار. تأكد من السماح بالإشعارات لهذا الموقع ثم أعد المحاولة.', 'rf');
        return;
      }
      if (perm === 'denied') {
        toast('الإشعارات محظورة في متصفحك — اتبع خطوات فك الحظر في البطاقة', 'rf');
      } else {
        toast('امنح إذن الإشعارات أولاً لتلقي التنبيه التجريبي', 'bell');
      }
    } finally {
      setReminderBusy(false);
    }
  }, [portal?.reminderState?.soundEnabled, readBrowserPermission, syncPushSubscription, toast]);

  // مزامنة اشتراك Push مرة واحدة تلقائياً إذا كان التذكير مفعلاً والإذن ممنوحاً
  useEffect(() => {
    if (!studentId || pushSyncedRef.current) return;
    if (!portal?.profile?.reminder_enabled || !portal?.vapidPublicKey) return;
    if (readBrowserPermission() !== 'granted') return;
    pushSyncedRef.current = true;
    void syncPushSubscription(portal.vapidPublicKey);
  }, [portal?.profile?.reminder_enabled, portal?.vapidPublicKey, readBrowserPermission, studentId, syncPushSubscription]);

  // «متصل» تعني أن هذا الجهاز تحديداً موجود ضمن الاشتراكات، لا مجرد
  // وجود هاتف أو متصفح آخر مسجل للطالب.
  useEffect(() => {
    let cancelled = false;
    if (notifPermission !== 'granted' || !pushSupported) {
      setPushConnected(false);
      return () => { cancelled = true; };
    }

    const endpoints = portal?.reminderState?.pushEndpoints ?? [];
    void navigator.serviceWorker.getRegistration('/sw.js')
      .then((registration) => registration?.pushManager.getSubscription())
      .then((subscription) => {
        if (!cancelled) setPushConnected(Boolean(subscription?.endpoint && endpoints.includes(subscription.endpoint)));
      })
      .catch(() => {
        if (!cancelled) setPushConnected(false);
      });

    return () => { cancelled = true; };
  }, [notifPermission, portal?.reminderState?.pushEndpoints, pushSupported]);

  // مراقب محلي خفيف أثناء فتح الموقع (صفر طلبات شبكة إلا لحظة حلول الموعد)
  useEffect(() => {
    if (!studentId || !portal?.profile?.reminder_enabled) return;
    let checking = false;
    let disposed = false;
    let warningShown = false;

    const checkDue = async () => {
      if (checking || disposed) return;
      const today = getCairoDayKey();
      const remState = portal.reminderState;
      if (remState?.lastScheduledSentDate === today) return;

      // v2 يتجاوز العلامة القديمة التي كانت تُحفظ أحياناً رغم فشل ظهور الإشعار.
      const firedKey = `arz_rem_fired_v2:${studentId}:${today}`;
      try {
        if (localStorage.getItem(firedKey) === '1') return;
      } catch { /* ignore */ }

      const studyDays = Array.isArray(portal.profile.study_days) ? portal.profile.study_days : [0, 1, 2, 3, 4];
      if (!studyDays.includes(getCairoDayIndex())) return;

      const m = /^(\d{1,2}):(\d{2})$/.exec(String(portal.profile.reminder_time || '18:00'));
      if (!m) return;
      const targetMin = (Number(m[1]) % 24) * 60 + (Number(m[2]) % 60);
      const nowMin = getCairoMinuteOfDay();
      if (nowMin < targetMin || nowMin > targetMin + 45) return;

      const goalMin = Number(portal.profile.daily_goal_minutes || 0);
      const todayMin = Number(portal.profile.today_minutes || 0);
      const goalMet = goalMin > 0 && todayMin >= goalMin;
      if (remState?.skipIfGoalMet === true && goalMet) return;

      checking = true;
      try {
        const goalXp = getDailyGoalXp(goalMin);
        const title = 'موعد دراستك في أرض اللغة حان الآن 📚';
        const body = goalMin > 0
          ? goalMet
            ? `أحسنت! أنجزت هدفك اليوم (${todayMin}/${goalMin} د). يمكنك مراجعة درس وكسب XP إضافية.`
            : `هدفك اليوم ${goalMin} دقيقة (+${goalXp} XP). متبقي ${Math.max(0, goalMin - todayMin)} دقيقة!`
          : 'خصص دقائق الآن لمراجعة دروسك وكسب نقاط الخبرة!';

        if (readBrowserPermission() === 'granted') {
          const shown = await showBrowserReminder(title, {
            body,
            tag: `ard-scheduled-${today}`,
            data: { url: '/student/profile?tab=goals' },
          });
          // لا نسجّل الإشعار كمُرسل قبل نجاح العرض؛ ستتم إعادة المحاولة تلقائياً.
          if (!shown) {
            if (!warningShown && !disposed) {
              warningShown = true;
              toast('حان موعد الدراسة، لكن تعذر إظهار إشعار المتصفح. اختبر الإشعارات من بطاقة التذكير.', 'rf');
            }
            return;
          }
        }
        if (disposed) return;

        try { localStorage.setItem(firedKey, '1'); } catch { /* ignore */ }
        toast(title, 'bell');
        if (remState?.soundEnabled !== false) playSoftReminderChime();

        void fetch('/api/student-portal/reminders/mark-fired', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'scheduled', title }),
        })
          .then(async (response) => {
            const data = await response.json().catch(() => ({}));
            if (!disposed && data?.reminderState) {
              setPortal((current) => current ? { ...current, reminderState: data.reminderState } : current);
            }
          })
          .catch(() => undefined);
      } finally {
        checking = false;
      }
    };

    void checkDue();
    const timer = window.setInterval(() => void checkDue(), 15_000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [portal?.profile, portal?.reminderState, readBrowserPermission, studentId, toast]);

  // Apply avatar color & font size & animations from portal settings
  useEffect(() => {
    const idx = portal?.profile?.avatar_color_idx ?? 0;
    document.documentElement.style.setProperty('--avc', AVATAR_COLORS[idx] ?? AVATAR_COLORS[0]);
    const fs = portal?.profile?.settings?.fs ?? 16;
    document.documentElement.style.fontSize = `${fs}px`;
    const anim = portal?.profile?.settings?.anim ?? 1;
    document.documentElement.dataset.anim = anim ? '' : 'off';
  }, [portal]);

  // Close popovers on Escape or resize
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDdOpen(null);
        setDrawerOpen(false);
        setLogoutModal(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const student = dashQuery.data?.student;
  const fullName = student?.name || 'طالب أرض اللغة';
  const firstName = fullName.split(' ')[0] || 'بطلنا';
  const grade = student?.grade || 'الصف العاشر';
  const curriculumLabel =
    (student as any)?.curriculum ||
    ((student as any)?.branch === 'التأسيس' || grade === 'التأسيس' ? 'التأسيس الشامل' : 'المنهج الفلسطيني');
  const isFoundationTrack =
    curriculumLabel === 'التأسيس' || curriculumLabel === 'التأسيس الشامل' || grade === 'التأسيس';
  const progress = dashQuery.data?.progress ?? 0;
  const foundationEnabled = Boolean((student as any)?.foundationEnabled) || (isFoundationTrack && !(student as any)?.accountLocked);
  const accountLocked = Boolean((student as any)?.accountLocked);
  const foundationStatus = String((student as any)?.foundationStatus || '');
  const foundationRejectionReason = String((student as any)?.foundationRejectionReason || '');
  const foundationIntake = (student as any)?.foundationIntake || null;
  const portalSectionsRaw: string[] | undefined = Array.isArray((student as any)?.portalSections)
    ? (student as any).portalSections
    : undefined;
  const canSeePortalSection = useCallback(
    (key: string): boolean => {
      if (portalSectionsRaw) return portalSectionsRaw.includes(key);
      if (isFoundationTrack) {
        return ['home', 'foundation', 'profile', 'plans', 'support'].includes(key);
      }
      return true;
    },
    [portalSectionsRaw, isFoundationTrack],
  );

  const xp = portal?.profile?.xp ?? 0;
  const streak = portal?.profile?.streak ?? 1;
  const lvl = computeLevel(xp);

  const navItems = useMemo(() => {
    if (isFoundationTrack) {
      const fndList: Array<{ path: string; label: string; icon: string; locked?: boolean; key: string }> = [
        { key: 'home', path: '/student', label: 'الصفحة الرئيسية', icon: 'home', locked: false },
        {
          key: 'foundation',
          path: '/student/foundation',
          label: accountLocked ? 'التأسيس (مغلق)' : 'التأسيس',
          icon: 'ly',
          locked: accountLocked,
        },
        { key: 'courses', path: '/student/courses', label: 'الوحدات التعليمية', icon: 'book' },
        { key: 'summaries', path: '/student/summaries', label: 'الملخصات وأوراق العمل', icon: 'file' },
        { key: 'notebook', path: '/student/notebook', label: 'دفتري', icon: 'pen' },
        { key: 'assessments', path: '/student/assessments', label: 'التقييمات', icon: 'tg' },
        { key: 'assignments', path: '/student/assignments', label: 'الواجبات', icon: 'ck' },
        { key: 'announcements', path: '/student/announcements', label: 'الإعلانات', icon: 'bell' },
        { key: 'profile', path: '/student/profile', label: 'ملفي الشخصي', icon: 'user', locked: false },
      ];
      return fndList.filter((it) => {
        if (it.key === 'home') return true;
        return canSeePortalSection(it.key);
      });
    }
    if (accountLocked) {
      return [
        { path: '/student', label: 'الصفحة الرئيسية', icon: 'home', locked: false },
        { path: '/student/profile', label: 'ملفي الشخصي', icon: 'user', locked: false },
        { path: '/student/foundation', label: 'التأسيس (مغلق)', icon: 'ly', locked: true },
        { path: '/student/courses', label: 'الدروس (مغلق)', icon: 'book', locked: true },
        { path: '/student/assessments', label: 'الاختبارات (مغلق)', icon: 'tg', locked: true },
      ];
    }
    const items: Array<{ path: string; label: string; icon: string; locked?: boolean }> = [
      { path: '/student', label: 'نظرة عامة', icon: 'home' },
      { path: '/student/courses', label: 'الوحدات التعليمية', icon: 'book' },
    ];
    if (foundationEnabled && canSeePortalSection('foundation')) {
      items.push({ path: '/student/foundation', label: 'التأسيس', icon: 'ly' });
    }
    items.push(
      { path: '/student/summaries', label: 'الملخصات وأوراق العمل', icon: 'file' },
      { path: '/student/notebook', label: 'دفتري', icon: 'pen' },
      { path: '/student/assessments', label: 'التقييمات', icon: 'tg' },
      { path: '/student/assignments', label: 'الواجبات', icon: 'ck' },
      { path: '/student/announcements', label: 'الإعلانات', icon: 'bell' },
      { path: '/student/profile', label: 'ملفي الشخصي', icon: 'user' }
    );
    return items;
  }, [foundationEnabled, accountLocked, isFoundationTrack, canSeePortalSection]);

  const isLockedRoute =
    (accountLocked || (location.startsWith('/student/foundation') && !canSeePortalSection('foundation'))) &&
    location !== '/student' &&
    !location.startsWith('/student/profile') &&
    !location.startsWith('/student/card');

  const pageTitle = useMemo(() => {
    const found = ROUTE_TITLES.find(([prefix]) => location.startsWith(prefix));
    return found ? found[1] : 'بوابة الطالب';
  }, [location]);

  // Real notifications built from announcements + assignments + assessments
  const notifications = useMemo(() => {
    const list: Array<{
      id: string;
      ty: string;
      h: string;
      d: string;
      w: string;
      go: string;
      i: string;
      c: string;
      k: 'all' | 'task';
    }> = [];
    for (const m of portal?.messages ?? []) {
      if (!m.teacher_reply) continue;
      list.push({
        id: `reply-${m.id}-${m.replied_at || ''}`,
        ty: 'رد المعلم',
        h: `رد المعلم على: ${m.subject || 'رسالتك'}`,
        d: m.teacher_reply,
        w: m.replied_at ? new Date(m.replied_at).toLocaleDateString('ar-EG', { month: 'short', day: 'numeric' }) : 'جديد',
        go: '/student/profile',
        i: 'bell',
        c: '#0e7490',
        k: 'all',
      });
    }
    for (const a of (annQuery.data ?? []).slice(0, 6)) {
      list.push({
        id: `ann-${a.id}`,
        ty: 'إعلان',
        h: a.title,
        d: a.body,
        w: a.date,
        go: '/student/announcements',
        i: 'bell',
        c: '#7c3aed',
        k: 'all',
      });
    }
    for (const asg of (assignQuery.data ?? []).slice(0, 4)) {
      list.push({
        id: `asg-${asg.id}`,
        ty: 'واجب',
        h: asg.title,
        d: `آخر موعد: ${asg.dueDate}`,
        w: asg.status || 'مطلوب',
        go: '/student/assignments',
        i: 'ck',
        c: '#d97706',
        k: 'task',
      });
    }
    for (const ex of (assessQuery.data ?? []).slice(0, 4)) {
      list.push({
        id: `ex-${ex.id}`,
        ty: 'اختبار',
        h: ex.title,
        d: `${ex.questions} سؤالاً · ${ex.duration}`,
        w: ex.date,
        go: '/student/assessments',
        i: 'tg',
        c: '#e11d48',
        k: 'task',
      });
    }
    return list;
  }, [annQuery.data, assignQuery.data, assessQuery.data]);

  const unreadCount = notifications.filter((n) => !readIds.includes(n.id)).length;
  const filteredNotifs = notifications.filter((n) => {
    if (notifFilter === 'u') return !readIds.includes(n.id);
    if (notifFilter === 'task') return n.k === 'task';
    return true;
  });

  const markRead = (id: string) => {
    if (readIds.includes(id)) return;
    const next = [...readIds, id];
    setReadIds(next);
    try {
      localStorage.setItem('arz_read_notifs', JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const markAllRead = () => {
    const next = notifications.map((n) => n.id);
    setReadIds(next);
    try {
      localStorage.setItem('arz_read_notifs', JSON.stringify(next));
    } catch {
      /* ignore */
    }
    toast('تم تعليم كل الإشعارات كمقروءة', 'check');
  };

  const navigate = (path: string) => {
    setDrawerOpen(false);
    setDdOpen(null);
    setLocation(path);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openPlansSupport = useCallback((mode: 'plans' | 'support', planName = '') => {
    setDrawerOpen(false);
    setDdOpen(null);
    setPlansPrefillPlan(planName);
    setPlansModalMode(mode);
  }, []);

  const ctxValue = useMemo<PortalCtxValue>(
    () => ({
      portal, reloadPortal, toast, dark, toggleDark, updatePortalProfile, openPlansSupport,
      reminders: {
        permission: notifPermission,
        pushConnected,
        pushSupported,
        busy: reminderBusy,
        refreshPermission,
        toggleReminderWithPermission,
        requestAndSyncPush,
        sendTestNotification,
      },
      focusTimer: {
        ready: Boolean(studentId) && focusTimerReadyFor === studentId,
        engaged: focusTimer.engaged,
        dockVisible: focusTimer.dockVisible,
        sessionId: focusTimer.sessionId,
        duration: focusTimer.duration,
        remaining: focusTimer.remaining,
        running: focusTimer.running,
        completionId: focusTimer.completionId,
        setDuration: setFocusDuration,
        toggle: toggleFocusTimer,
        reset: resetFocusTimer,
        hideDock: hideFocusDock,
        showDock: showFocusDock,
      },
    }),
    [portal, reloadPortal, toast, dark, toggleDark, updatePortalProfile, openPlansSupport, notifPermission, pushConnected, pushSupported, reminderBusy, refreshPermission, toggleReminderWithPermission, requestAndSyncPush, sendTestNotification, focusTimer, setFocusDuration, toggleFocusTimer, resetFocusTimer, hideFocusDock, showFocusDock]
  );

  const isHome = location === '/student';

  return (
    <PortalCtx.Provider value={ctxValue}>
      <div
        className="sp-root"
        data-t={dark ? 'dark' : ''}
        data-c="pal"
        data-g="10"
        data-fnd-track={isFoundationTrack ? '1' : undefined}
        data-focus-dock={focusTimer.engaged && focusTimer.dockVisible ? 'on' : undefined}
      >
        <div id="sp-app" className="on">
          {/* SIDEBAR */}
          <aside id="sd" className={drawerOpen ? 'on' : ''}>
            <div className="brand" style={{ justifyContent: 'space-between' }}>
              <span
                onClick={() => navigate('/student')}
                style={{ display: 'flex', gap: '10px', alignItems: 'center', cursor: 'pointer' }}
              >
                <span className="logo sp-brand-emblem">
                  <img src="/images/logo.webp" alt="شعار أرض اللغة" />
                </span>
                {platformName}
              </span>
              <button className="ib2 xx" type="button" onClick={() => setDrawerOpen(false)} aria-label="إغلاق">
                <SpIcon name="x" />
              </button>
            </div>

            <div className="idc" onClick={() => navigate('/student/profile')}>
              <div className="row">
                <span className="av">{firstName[0]}</span>
                <div>
                  <b className="dp">{fullName}</b>
                  <small>{grade === 'التأسيس' ? 'التأسيس الشامل من الصفر' : `${grade} · ${curriculumLabel}`}</small>
                </div>
              </div>
              <div style={{ marginTop: '12px', fontSize: '.8rem', display: 'flex', justifyContent: 'space-between' }}>
                <span>تقدمك في المنصة</span>
                <b>{progress}%</b>
              </div>
              <div className="bar">
                <i style={{ width: `${progress}%` }} />
              </div>
            </div>

            <div className="nl">
              <span>أقسام المنصة</span>
              <b className="cnt" style={{ position: 'static', animation: 'none', background: 'var(--primary)' }}>
                {navItems.length}
              </b>
            </div>

            <nav>
              {navItems.map((n, i) => {
                const active =
                  n.path === '/student' ? location === '/student' : location.startsWith(n.path);
                return (
                  <a
                    key={n.path}
                    onClick={() => navigate(n.path)}
                    className={active ? 'act' : ''}
                    style={{
                      animationDelay: `${i * 50}ms`,
                      ...(n.locked ? { opacity: 0.65 } : {}),
                    }}
                  >
                    <span className="ib">
                      <SpIcon name={n.locked ? 'lock' : n.icon} />
                    </span>
                    {n.label}
                    <SpIcon name="ch" className="ch" />
                  </a>
                );
              })}
            </nav>

            <div className="quote">
              تقدمك اليوم يصنع <b>فصاحتك وعلو شأنك</b> في لغة القرآن.
              <small>أرض اللغة · بوابة الطالب</small>
            </div>

            {canSeePortalSection('plans') && (
              <button
                type="button"
                className="sup"
                style={{
                  marginBottom: '8px',
                  background: 'linear-gradient(135deg, rgba(247,215,116,.18), rgba(217,165,33,.12))',
                  borderColor: 'rgba(247,215,116,.45)',
                }}
                onClick={() => openPlansSupport('plans')}
                data-testid="button-sidebar-plans"
              >
                <SpIcon name="trophy" />
                <span>
                  الخطط الشهرية
                  <small>الباقات والأسعار والتفعيل</small>
                </span>
              </button>
            )}

            {canSeePortalSection('support') && (
              <button
                type="button"
                className="sup"
                onClick={() => openPlansSupport('support')}
                data-testid="button-sidebar-support"
              >
                <SpIcon name="help" />
                <span>
                  الدعم الفني
                  <small>تحدّث مع الدعم والأستاذ</small>
                </span>
              </button>
            )}
          </aside>

          <div id="bk" className={drawerOpen ? 'on' : ''} onClick={() => setDrawerOpen(false)} />

          {/* MAIN CONTENT */}
          <main onClick={() => ddOpen && setDdOpen(null)}>
            <header>
              {!isFoundationTrack && (
                <button
                  type="button"
                  className="ib2 mm"
                  onClick={() => setDrawerOpen(true)}
                  aria-label="القائمة"
                >
                  <SpIcon name="menu" />
                </button>
              )}
              <div className="bc">
                <small>{platformName} / بوابة الطالب</small>
                <b>{pageTitle}</b>
              </div>
              <button
                type="button"
                className="ib2"
                onClick={toggleDark}
                aria-label="الوضع الليلي"
              >
                <SpIcon name={dark ? 'sun' : 'mo'} />
              </button>

              {/* NOTIFICATIONS BELL */}
              <div className="hw">
                <button
                  type="button"
                  className={`ib2 ${unreadCount > 0 ? 'rb' : ''} ${ddOpen === 'notif' ? 'on' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setDdOpen(ddOpen === 'notif' ? null : 'notif');
                  }}
                  aria-label="الإشعارات"
                >
                  <SpIcon name="bell" />
                  {unreadCount > 0 && <span className="cnt">{unreadCount}</span>}
                </button>
              </div>

              {/* PROFILE BUTTON */}
              <div className="hw">
                <button
                  type="button"
                  className={`pf ${ddOpen === 'profile' ? 'on' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setDdOpen(ddOpen === 'profile' ? null : 'profile');
                  }}
                  aria-label="القائمة الشخصية"
                >
                  <span className="av">{firstName[0]}</span>
                  <span id="fn">{firstName}</span>
                  <svg className="chd" viewBox="0 0 24 24">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
              </div>
            </header>

            <div className="pg-wrap">
              {!isHome && (
                <div className="bkbar">
                  <button
                    type="button"
                    className="bkb"
                    onClick={() => navigate('/student')}
                    aria-label="العودة لصفحة الطالب"
                  >
                    <span className="ar">
                      <SpIcon name="back" />
                    </span>
                    <span>
                      <b>العودة لصفحة الطالب</b>
                      <small>الصفحة الرئيسية</small>
                    </span>
                  </button>
                  <div className="crumb">
                    <span className="cr" onClick={() => navigate('/student')}>
                      صفحة الطالب
                    </span>
                    <i>›</i>
                    <b>{pageTitle}</b>
                  </div>
                </div>
              )}
              {isLockedRoute ? (
                <div
                  className="card"
                  style={{
                    padding: '34px 26px',
                    textAlign: 'center',
                    background: 'linear-gradient(160deg, #071538 0%, #0a1f5c 52%, #050c24 100%)',
                    color: '#fff',
                    border: '2px solid #d9a521',
                    borderRadius: '28px',
                    boxShadow: '0 26px 60px -24px rgba(5,12,36,.85)',
                  }}
                >
                  <div
                    style={{
                      width: '74px',
                      height: '74px',
                      margin: '0 auto 14px',
                      borderRadius: '50%',
                      background: 'linear-gradient(180deg, #f7d774, #d9a521)',
                      color: '#2b1f00',
                      display: 'grid',
                      placeItems: 'center',
                      boxShadow: '0 0 0 8px rgba(247,215,116,.18)',
                    }}
                  >
                    <SpIcon name="lock" />
                  </div>
                  <span
                    style={{
                      display: 'inline-block',
                      padding: '4px 14px',
                      borderRadius: '999px',
                      fontSize: '.78rem',
                      fontWeight: 900,
                      background: foundationStatus === 'rejected' ? 'rgba(239,68,68,.2)' : 'rgba(247,215,116,.16)',
                      color: foundationStatus === 'rejected' ? '#fecaca' : '#f7d774',
                      border: '1px solid rgba(247,215,116,.45)',
                    }}
                  >
                    {foundationStatus === 'rejected'
                      ? 'لم يتم تفعيل الطلب'
                      : 'طلب الالتحاق قيد مراجعة الأستاذ'}
                    {foundationIntake?.requestRef ? ` · ${foundationIntake.requestRef}` : ''}
                  </span>
                  <h2 style={{ marginTop: '12px', fontSize: '1.6rem', fontWeight: 900, color: '#fff' }}>
                    هذا القسم مغلق حالياً لحسابك
                  </h2>
                  <p style={{ maxWidth: '540px', margin: '8px auto 0', color: '#cfdcff', lineHeight: 1.8 }}>
                    {foundationStatus === 'rejected'
                      ? (foundationRejectionReason || 'تم رفض طلب التأسيس حالياً. يمكنك التواصل مع الدعم الفني للاستفسار أو مراجعة ملفك الشخصي.')
                      : 'تم إرسال طلبك في برنامج التأسيس إلى الأستاذ بنجاح. تبقى الدروس والاختبارات مغلقة حتى يوافق الأستاذ أو يتم التفعيل عبر الدعم الفني.'}
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '10px', marginTop: '22px' }}>
                    <button type="button" className="btn" onClick={() => navigate('/student')}>
                      <SpIcon name="home" /> الصفحة الرئيسية
                    </button>
                    <button type="button" className="btn" style={{ background: '#fff', color: '#071538' }} onClick={() => navigate('/student/profile')}>
                      <SpIcon name="user" /> ملفي الشخصي
                    </button>
                    <button type="button" className="btn" style={{ background: 'linear-gradient(180deg,#f7d774,#d9a521)', color: '#2b1f00' }} onClick={() => openPlansSupport('plans')}>
                      <SpIcon name="trophy" /> الخطط الشهرية
                    </button>
                    <button type="button" className="btn gh" style={{ color: '#fff', borderColor: 'rgba(255,255,255,.35)' }} onClick={() => openPlansSupport('support')}>
                      <SpIcon name="help" /> الدعم الفني
                    </button>
                  </div>
                </div>
              ) : (
                children
              )}
            </div>
          </main>
        </div>

        {isFoundationTrack && (
          <nav
            className="sp-fnd-bnav"
            aria-label="أقسام التأسيس"
            style={{
              gridTemplateColumns: `repeat(${
                1 +
                (canSeePortalSection('foundation') ? 1 : 0) +
                (canSeePortalSection('profile') ? 1 : 0) +
                (canSeePortalSection('plans') ? 1 : 0) +
                (canSeePortalSection('support') ? 1 : 0)
              }, minmax(0, 1fr))`,
            }}
          >
            <button
              type="button"
              className={`sp-fnd-bnav__btn ${location === '/student' ? 'act' : ''}`}
              onClick={() => navigate('/student')}
            >
              <SpIcon name="home" />
              <span>الرئيسية</span>
            </button>
            {canSeePortalSection('foundation') && (
              <button
                type="button"
                className={`sp-fnd-bnav__btn ${location.startsWith('/student/foundation') ? 'act' : ''} ${accountLocked ? 'is-locked' : ''}`}
                onClick={() => navigate('/student/foundation')}
              >
                {accountLocked && <span className="sp-fnd-bnav__lock">🔒</span>}
                <SpIcon name="ly" />
                <span>التأسيس</span>
              </button>
            )}
            {canSeePortalSection('profile') && (
              <button
                type="button"
                className={`sp-fnd-bnav__btn ${location.startsWith('/student/profile') ? 'act' : ''}`}
                onClick={() => navigate('/student/profile')}
              >
                <SpIcon name="user" />
                <span>ملفي</span>
              </button>
            )}
            {canSeePortalSection('plans') && (
              <button
                type="button"
                className="sp-fnd-bnav__btn"
                onClick={() => openPlansSupport('plans')}
              >
                <SpIcon name="trophy" />
                <span>الخطط</span>
              </button>
            )}
            {canSeePortalSection('support') && (
              <button
                type="button"
                className="sp-fnd-bnav__btn"
                onClick={() => openPlansSupport('support')}
              >
                <SpIcon name="help" />
                <span>الدعم</span>
              </button>
            )}
          </nav>
        )}

        {/* NOTIFICATIONS POPOVER */}
        <div
          className={`dd ${ddOpen === 'notif' ? 'on' : ''}`}
          style={{ left: '16px', top: '70px', width: 'min(400px, calc(100vw - 24px))' } as React.CSSProperties}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="nh">
            <div>
              <h4>الإشعارات</h4>
              <small>{unreadCount ? `لديك ${unreadCount} إشعارات جديدة` : 'أنت على اطلاع بكل شيء'}</small>
            </div>
            <button type="button" className="mk" disabled={!unreadCount} onClick={markAllRead}>
              <SpIcon name="check" /> تعليم الكل كمقروء
            </button>
          </div>
          <div className="ntabs">
            {[
              ['all', 'الكل'],
              ['u', `غير المقروء${unreadCount ? ` (${unreadCount})` : ''}`],
              ['task', 'المهام'],
            ].map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={notifFilter === k ? 'a' : ''}
                onClick={() => setNotifFilter(k as 'all' | 'u' | 'task')}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="nl2">
            {filteredNotifs.length ? (
              filteredNotifs.map((n, k) => {
                const isUnread = !readIds.includes(n.id);
                return (
                  <button
                    key={n.id}
                    type="button"
                    className={`ni ${isUnread ? 'u' : 'r'}`}
                    style={{ '--i': k, '--c': n.c } as React.CSSProperties}
                    onClick={() => {
                      markRead(n.id);
                      navigate(n.go);
                    }}
                  >
                    <span className="ico">
                      <SpIcon name={n.i} />
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <small>
                        {n.ty} · {n.w}
                      </small>
                      <b>{n.h}</b>
                      <p>{n.d}</p>
                    </span>
                  </button>
                );
              })
            ) : (
              <div className="empty">
                <SpIcon name="check" />
                <h3>لا توجد إشعارات هنا</h3>
                <p>أحسنت، لا شيء يحتاج انتباهك الآن.</p>
              </div>
            )}
          </div>
          <div className="nf">
            <button
              type="button"
              className="btn sm"
              style={{ width: '100%', justifyContent: 'center', margin: 0 }}
              onClick={() => navigate('/student/announcements')}
            >
              <SpIcon name="bell" /> عرض كل الإعلانات
            </button>
          </div>
        </div>

        {/* PROFILE POPOVER */}
        <div
          className={`dd ${ddOpen === 'profile' ? 'on' : ''}`}
          style={{ left: '16px', top: '70px', width: 'min(400px, calc(100vw - 24px))' } as React.CSSProperties}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="pc">
            <div className="top">
              <span className="pav">
                {firstName[0]}
                <i />
              </span>
              <div>
                <h4>{fullName}</h4>
                <small>{grade === 'التأسيس' ? 'التأسيس الشامل من الصفر' : `${grade} · ${curriculumLabel}`}</small>
              </div>
            </div>
            <div className="lvt">
              <span>
                المستوى {lvl.n} · {lvl.t}
              </span>
              <span>{lvl.cur} / 400</span>
            </div>
            <div className="bar">
              <i style={{ width: `${lvl.p}%` }} />
            </div>
            <div className="mini">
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
                  {portal?.metrics?.completedLessonsCount ?? 0}
                </b>
                <span>دروس منجزة</span>
              </div>
            </div>
          </div>
          <div className="pl2">
            {PROFILE_TABS_META.slice(0, 7).map(([k, icName, title, sub], i) => (
              <button
                key={k}
                type="button"
                className="pi"
                style={{ '--i': i } as React.CSSProperties}
                onClick={() => navigate(`/student/profile?tab=${k}`)}
              >
                <span className="bx">
                  <SpIcon name={icName} />
                </span>
                <span>
                  <b>{title}</b>
                  <small>{sub}</small>
                </span>
                <SpIcon name="ch" className="ch" />
              </button>
            ))}
            <div className="psep" />
            <button
              type="button"
              className="pi dgr"
              onClick={() => {
                setDdOpen(null);
                setLogoutModal(true);
              }}
            >
              <span className="bx">
                <SpIcon name="out" />
              </span>
              <span>
                <b>تسجيل الخروج</b>
                <small>إغلاق الجلسة الحالية بأمان</small>
              </span>
            </button>
          </div>
        </div>

        {/* LOGOUT CONFIRMATION MODAL */}
        <div
          className={`mo ${logoutModal ? 'on' : ''}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setLogoutModal(false);
          }}
        >
          <div className="md">
            <button type="button" className="ib2 x" onClick={() => setLogoutModal(false)} aria-label="إغلاق">
              <SpIcon name="x" />
            </button>
            <div className="cfm">
              <span className="mi dgr" style={{ margin: '0 auto 12px' }}>
                <SpIcon name="out" />
              </span>
              <h2>تسجيل الخروج؟</h2>
              <p>سنحفظ تقدمك، ويمكنك العودة في أي وقت لمتابعة رحلتك يا {firstName}.</p>
            </div>
            <div className="ft" style={{ marginTop: '16px', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <button type="button" className="btn sm gh" onClick={() => setLogoutModal(false)}>
                البقاء في المنصة
              </button>
              <button
                type="button"
                className="btn sm rd"
                onClick={() => {
                  setLogoutModal(false);
                  logout.mutate(undefined, {
                    // إعادة تحميل كاملة: لا تبقى بيانات الحساب السابق في الصفحة
                    onSuccess: () => window.location.replace('/login'),
                    onError: () => window.location.replace('/login'),
                  });
                }}
              >
                <SpIcon name="out" /> نعم، تسجيل الخروج
              </button>
            </div>
          </div>
        </div>

        {/* TOASTS */}
        <div id="ts">
          {toasts.map((t) => (
            <div key={t.id} className="toast">
              <SpIcon name={t.icon} />
              <span>{t.msg}</span>
            </div>
          ))}
        </div>
        <StudentFocusDock />
        <PlansAndSupportModal
          open={plansModalMode !== null}
          initialMode={plansModalMode || 'plans'}
          prefill={{
            name: fullName,
            email: (student as any)?.email || '',
            phone: (student as any)?.phone || foundationIntake?.phone || '',
            planName: plansPrefillPlan,
          }}
          onClose={() => setPlansModalMode(null)}
        />
      </div>
    </PortalCtx.Provider>
  );
}
