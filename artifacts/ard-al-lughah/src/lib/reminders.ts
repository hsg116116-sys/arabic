export interface HabitInsights {
  daysTracked: number;
  hasEnoughData: boolean;
  usualEntryMinute: number | null;
  usualExitMinute: number | null;
  usualEntryTime: string | null;
  usualEntryLabel: string | null;
  avgDurationMinutes: number;
  enteredToday: boolean;
}

export interface ReminderDeliveryLog {
  t: 'scheduled' | 'habit' | 'streak' | 'test';
  title: string;
  at: string;
  ok: boolean;
}

export interface ReminderClientView {
  smartHabitEnabled: boolean;
  skipIfGoalMet: boolean;
  streakGuardEnabled: boolean;
  soundEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  lastScheduledSentDate: string;
  lastHabitSentDate: string;
  lastStreakSentDate: string;
  pushDevicesCount: number;
  pushEndpoints: string[];
  recentDeliveries: ReminderDeliveryLog[];
  habit: HabitInsights;
}

export const REMINDER_PRESETS: Array<{ time: string; label: string }> = [
  { time: '16:00', label: '٤:٠٠ م' },
  { time: '18:00', label: '٦:٠٠ م' },
  { time: '20:30', label: '٨:٣٠ م' },
];

export function formatTimeArabic12(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return hhmm || '٦:٠٠ م';
  const h24 = Number(m[1]) % 24;
  const min = Number(m[2]) % 60;
  const period = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(min).padStart(2, '0')} ${period}`;
}

export function getCairoMinuteOfDay(date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0) % 60;
  return Math.max(0, Math.min(1439, hour * 60 + minute));
}

export function getNextReminderText(
  reminderTime: string,
  studyDays: number[],
  cairoDayIdx: number,
  now = new Date()
): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(reminderTime || '').trim());
  if (!m || !studyDays.length) return 'حدّد يوماً ووقتاً للتذكير';
  const targetMin = (Number(m[1]) % 24) * 60 + (Number(m[2]) % 60);
  const nowMin = getCairoMinuteOfDay(now);

  for (let offset = 0; offset < 7; offset++) {
    const dIdx = (cairoDayIdx + offset) % 7;
    if (!studyDays.includes(dIdx)) continue;
    if (offset === 0 && targetMin <= nowMin) continue;
    const label = formatTimeArabic12(reminderTime);
    if (offset === 0) {
      const diff = targetMin - nowMin;
      const hrs = Math.floor(diff / 60);
      const mins = diff % 60;
      const wait = hrs > 0 ? `${hrs} س و${mins} د` : `${mins} دقيقة`;
      return `التذكير القادم: اليوم ${label} (بعد ${wait})`;
    }
    if (offset === 1) return `التذكير القادم: غداً ${label}`;
    const dayNames = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
    return `التذكير القادم: ${dayNames[dIdx]} ${label}`;
  }

  return `التذكير القادم: ${formatTimeArabic12(reminderTime)}`;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function showBrowserReminder(
  title: string,
  options: NotificationOptions = {}
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window) || window.Notification.permission !== 'granted') {
    return false;
  }

  const notificationOptions: NotificationOptions = {
    icon: '/favicon.png',
    dir: 'rtl',
    lang: 'ar',
    ...options,
  };

  // إشعارات أندرويد وكروم الحديث تعمل عبر Service Worker، بينما قد يرمي
  // new Notification خطأً على الهاتف حتى عندما يكون الإذن ممنوحاً.
  if ('serviceWorker' in navigator) {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js');
      const readyRegistration = await Promise.race<ServiceWorkerRegistration>([
        navigator.serviceWorker.ready,
        new Promise<ServiceWorkerRegistration>((_, reject) => {
          window.setTimeout(() => reject(new Error('service_worker_ready_timeout')), 5000);
        }),
      ]);
      await (readyRegistration || registration).showNotification(title, notificationOptions);
      return true;
    } catch {
      // نجرّب الإشعار المباشر على المتصفحات المكتبية التي لا تتيح عامل الخدمة.
    }
  }

  try {
    new window.Notification(title, notificationOptions);
    return true;
  } catch {
    return false;
  }
}

export function playSoftReminderChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.11 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.32);
    });
  } catch {
    /* تجاهل إذا منع المتصفح الصوت قبل التفاعل */
  }
}
