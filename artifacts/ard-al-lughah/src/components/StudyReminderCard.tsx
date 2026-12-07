import { useEffect, useState } from 'react';
import { SpIcon } from './StudentPortalIcons';
import { StudyTimeWheel } from './StudyTimeWheel';
import { useStudentPortal } from './StudentPortalShell';
import { getCairoDayIndex } from '../lib/focus-goals';
import {
  REMINDER_PRESETS,
  formatTimeArabic12,
  getNextReminderText,
} from '../lib/reminders';

const DAYS = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];

type ReminderPatch = Record<string, unknown>;

export function StudyReminderCard() {
  const portalCtx = useStudentPortal();
  const portal = portalCtx?.portal;
  const prof = portal?.profile;
  const rem = portalCtx?.reminders;
  const remState = portal?.reminderState;
  const toast = portalCtx?.toast ?? (() => undefined);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [pickerHour, setPickerHour] = useState(12);
  const [pickerMinute, setPickerMinute] = useState(0);
  const [pickerPeriod, setPickerPeriod] = useState<'ص' | 'م'>('م');

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const enabled = Boolean(prof?.reminder_enabled);
  const reminderTime = prof?.reminder_time ?? '18:00';

  useEffect(() => {
    const [h, m] = reminderTime.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return;
    const period: 'ص' | 'م' = h >= 12 ? 'م' : 'ص';
    const hour12 = h % 12 || 12;
    setPickerHour(hour12);
    setPickerMinute(m);
    setPickerPeriod(period);
  }, [reminderTime]);

  const to24h = (hour: number, period: 'ص' | 'م'): number =>
    period === 'ص' ? (hour % 12) : (hour % 12) + 12;

  const format24Time = (hour: number, minute: number, period: 'ص' | 'م'): string => {
    const h24 = to24h(hour, period);
    return `${String(h24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  };

  const livePickerTime = format24Time(pickerHour, pickerMinute, pickerPeriod);
  const hasUnsavedTime = livePickerTime !== reminderTime;

  const handleWheelChange = (next: { hour: number; minute: number; period: 'ص' | 'م' }) => {
    setPickerHour(next.hour);
    setPickerMinute(next.minute);
    setPickerPeriod(next.period);
  };

  const saveWheelTime = () => {
    if (!hasUnsavedTime || busy) return;
    void saveSetting('time', { reminder_time: livePickerTime }, `تم حفظ الموعد: ${formatTimeArabic12(livePickerTime)}`);
  };

  const quickSet = (time: string, label: string) => {
    void saveSetting(`preset-${time}`, { reminder_time: time }, `تم ضبط الموعد على ${label}`);
  };

  const studyDays = Array.isArray(prof?.study_days) ? prof.study_days : [0, 1, 2, 3, 4];
  const cairoDay = getCairoDayIndex(now);
  const isTodayStudyDay = studyDays.includes(cairoDay);
  const habit = remState?.habit;
  const perm = rem?.permission ?? 'default';
  const busy = Boolean(savingKey || rem?.busy);

  const saveSetting = async (key: string, patch: ReminderPatch, successMessage?: string) => {
    if (!portalCtx || savingKey || rem?.busy) return;
    setSavingKey(key);
    try {
      const saved = await portalCtx.updatePortalProfile(patch);
      if (saved && successMessage) toast(successMessage, 'check');
    } finally {
      setSavingKey(null);
    }
  };

  const saveDays = (days: number[], key: string) => {
    void saveSetting(key, { study_days: days }, 'تم حفظ أيام الدراسة');
  };

  const retryPermission = () => {
    const next = rem?.refreshPermission();
    if (next === 'granted') {
      toast('ممتاز! تم السماح بالإشعارات، جارٍ ربط جهازك', 'check');
      void rem?.requestAndSyncPush();
    } else {
      toast('ما زالت الإشعارات محظورة — افتح رمز القفل بجانب الرابط واختر «سماح»', 'rf');
    }
  };

  const options = [
    {
      key: 'habit',
      icon: 'clk',
      title: 'تنبيه الغياب عن وقتك المعتاد',
      description: 'إشعار ذكي إذا لم تدخل بعد ٢٠ دقيقة من وقتك المعتاد.',
      checked: remState?.smartHabitEnabled !== false,
      field: 'smartHabitEnabled',
    },
    {
      key: 'goal',
      icon: 'tg',
      title: 'تخطي التذكير بعد إنجاز الهدف',
      description: 'لن يصلك تذكير الموعد إذا أكملت هدفك اليومي بالفعل.',
      checked: remState?.skipIfGoalMet === true,
      field: 'skipIfGoalMet',
    },
    {
      key: 'streak',
      icon: 'flame',
      title: 'تنبيه حماية السلسلة',
      description: 'تذكير مسائي عند ٩:٠٠ م إذا لم تسجّل أي دراسة اليوم.',
      checked: remState?.streakGuardEnabled !== false,
      field: 'streakGuardEnabled',
    },
    {
      key: 'sound',
      icon: 'bell',
      title: 'صوت التنبيه اللطيف',
      description: 'نغمة خفيفة داخل المنصة عند حلول موعد الدراسة.',
      checked: remState?.soundEnabled !== false,
      field: 'soundEnabled',
    },
  ];

  return (
    <section className="card rv" aria-labelledby="study-reminder-title" dir="rtl" style={{ padding: 0 }}>
      <div className="sp-rem-card">
        <div className="sp-rem-head">
          <h3 id="study-reminder-title">
            <SpIcon name="bell" /> تذكير الدراسة الذكي
          </h3>
          <span className={`bg ${enabled ? 'ok' : ''} ${savingKey ? 'is-saving' : ''}`}>
            <i />
            {savingKey ? 'جارٍ الحفظ…' : enabled ? 'مفعل' : 'متوقف'}
          </span>
        </div>

        <div className="row2">
          <span className="bx">
            <SpIcon name="clk" />
          </span>
          <div>
            <b>ذكّرني في موعدي</b>
            <small>
              {enabled
                ? 'سيصلك تذكير في أيام الدراسة والوقت الذي تختاره.'
                : 'التذكير المجدول متوقف. الوقت والأيام والخيارات بالأسفل قابلة للتعديل وستُحفظ.'}
            </small>
          </div>
          <button
            type="button"
            className={`swt ${enabled ? 'on' : ''}`}
            role="switch"
            disabled={busy}
            aria-busy={rem?.busy}
            aria-label={enabled ? 'إيقاف تذكير الدراسة' : 'تفعيل تذكير الدراسة'}
            aria-checked={enabled}
            onClick={() => void rem?.toggleReminderWithPermission()}
          >
            <i />
          </button>
        </div>

        {!enabled && (
          <div className="sp-rem-off-note">
            <SpIcon name="lock" />
            <span>لن يُرسل أي تذكير أثناء التوقف.</span>
          </div>
        )}

        <div className="sp-rem-body">
          {/* إذن الإشعارات */}
          <div
            className={`sp-perm-box ${perm === 'granted' ? 'is-granted' : perm === 'denied' ? 'is-denied' : 'is-default'}`}
          >
            <div className="sp-perm-box__top">
              <span className="sp-perm-box__title">
                <SpIcon name={perm === 'granted' ? 'check' : perm === 'denied' ? 'x' : 'bell'} />
                {perm === 'granted'
                  ? rem?.pushConnected
                    ? 'الإشعارات جاهزة داخل الموقع وخارجه'
                    : 'إذن الإشعارات مفعّل على هذا الجهاز'
                  : perm === 'denied'
                    ? 'الإشعارات محظورة من المتصفح'
                    : perm === 'unsupported'
                      ? 'المتصفح لا يدعم إشعارات الخلفية'
                      : 'بقيت خطوة واحدة لتفعيل الإشعارات'}
              </span>
              {(perm === 'granted' || perm === 'default') && (
                <button
                  type="button"
                  className="btn sm sp-rem-test"
                  disabled={busy}
                  onClick={() => void (perm === 'granted' ? rem?.sendTestNotification() : rem?.requestAndSyncPush())}
                >
                  {rem?.busy ? 'يرجى الانتظار…' : perm === 'granted' ? 'إرسال اختبار' : 'السماح بالإشعارات'}
                </button>
              )}
              {perm === 'denied' && (
                <button type="button" className="btn sm gh sp-rem-test" disabled={busy} onClick={retryPermission}>
                  <SpIcon name="rf" /> تحقق مجدداً
                </button>
              )}
            </div>
            <div className="sp-perm-box__sub">
              {perm === 'granted' ? (
                rem?.pushConnected
                  ? 'تم ربط جهازك بخدمة الإرسال؛ يصلك التذكير حتى بعد إغلاق الموقع.'
                  : 'يعمل التنبيه داخل الموقع. جرب «إرسال اختبار» للتحقق من وصوله.'
              ) : perm === 'default' ? (
                'اضغط «السماح بالإشعارات» ثم اختر «سماح» من نافذة المتصفح. لن نرسل شيئاً دون اختيارك.'
              ) : perm === 'denied' ? (
                <>
                  افتح رمز القفل بجانب رابط الموقع، ثم الإشعارات، واختر «سماح». afterward اضغط «تحقق مجدداً».
                </>
              ) : (
                'ستظهر التنبيهات الصوتية والمرئية داخل المنصة عند حلول الموعد.'
              )}
            </div>
          </div>

          {/* وقت التذكير — عجلة ثلاثية الأبعاد */}
          <div className="sp-rem-section">
            <div className="sp-rem-section__heading">
              <span className="sp-rem-section__icon"><SpIcon name="clk" /></span>
              <div>
                <b>موعد الدراسة</b>
                <small>اسحب الأرقام لاختيار الوقت المناسب بتوقيت القاهرة</small>
              </div>
              <strong className="sp-rem-time-badge" aria-live="polite">
                {formatTimeArabic12(livePickerTime)}
              </strong>
            </div>

            <StudyTimeWheel
              hour={pickerHour}
              minute={pickerMinute}
              period={pickerPeriod}
              disabled={busy}
              onChange={handleWheelChange}
            />

            <div className="sp-wheel-actions">
              <button
                type="button"
                className={`sp-wheel-save ${hasUnsavedTime ? 'is-dirty' : ''}`}
                disabled={!hasUnsavedTime || busy}
                onClick={saveWheelTime}
              >
                <SpIcon name="check" />
                {savingKey === 'time'
                  ? 'جارٍ الحفظ…'
                  : hasUnsavedTime
                    ? `حفظ الموعد (${formatTimeArabic12(livePickerTime)})`
                    : 'الموعد محفوظ'}
              </button>
            </div>

            <div className="sp-rem-presets" aria-label="أوقات مقترحة">
              <span>اختيار سريع:</span>
              {REMINDER_PRESETS.map((preset) => (
                <button
                  key={preset.time}
                  type="button"
                  disabled={busy}
                  className={reminderTime === preset.time ? 'a' : ''}
                  aria-pressed={reminderTime === preset.time}
                  onClick={() => quickSet(preset.time, preset.label)}
                >
                  {preset.label}
                </button>
              ))}
              {habit?.hasEnoughData && habit.usualEntryTime && (
                <button
                  type="button"
                  disabled={busy}
                  className={reminderTime === habit.usualEntryTime ? 'a' : ''}
                  aria-pressed={reminderTime === habit.usualEntryTime}
                  onClick={() =>
                    habit.usualEntryTime &&
                    quickSet(habit.usualEntryTime, `وقت دخولك المعتاد (${habit.usualEntryLabel ?? ''})`)
                  }
                >
                  وقتي المعتاد ({habit.usualEntryLabel})
                </button>
              )}
            </div>

            <div className="sp-rem-next">
              <span className="sp-rem-next__icon"><SpIcon name="cal" /></span>
              <div>
                <small>الموعد القادم</small>
                <b>{getNextReminderText(reminderTime, studyDays, cairoDay, now).replace('التذكير القادم: ', '')}</b>
              </div>
            </div>
          </div>

          {/* أيام الدراسة */}
          <div className="sp-rem-section">
            <div className="sp-rem-section__heading sp-rem-days-head">
              <span className="sp-rem-section__icon"><SpIcon name="cal" /></span>
              <div>
                <b>أيام الدراسة</b>
                <small>{studyDays.length ? `تم اختيار ${studyDays.length} ${studyDays.length === 1 ? 'يوم' : 'أيام'}` : 'اختر يوماً واحداً على الأقل'}</small>
              </div>
              <span className="sp-rem-day-shortcuts">
                <button type="button" disabled={busy} onClick={() => saveDays([0, 1, 2, 3, 4, 5, 6], 'all-days')}>
                  كل الأيام
                </button>
                <button type="button" disabled={busy} onClick={() => saveDays([0, 1, 2, 3, 4], 'weekdays')}>
                  ٥ أيام
                </button>
              </span>
            </div>
            <div className="dchips sp-rem-days">
              {DAYS.map((day, index) => {
                const active = studyDays.includes(index);
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={busy}
                    className={active ? 'a' : ''}
                    aria-pressed={active}
                    onClick={() => {
                      const next = active ? studyDays.filter((dayIndex) => dayIndex !== index) : [...studyDays, index].sort();
                      saveDays(next, `day-${index}`);
                    }}
                  >
                    {active && <SpIcon name="check" />}
                    {day}
                  </button>
                );
              })}
            </div>
            <div className={`sp-study-today-badge ${isTodayStudyDay ? 'is-today' : ''}`}>
              <SpIcon name={isTodayStudyDay ? 'check' : 'clk'} />
              <span>
                {isTodayStudyDay ? 'اليوم ضمن جدولك الدراسي' : 'اليوم خارج الجدول؛ الدراسة اختيارية وتُحتسب'}
                {!studyDays.length ? ' — اختر يوماً لتفعيل الموعد القادم' : ''}
              </span>
            </div>
          </div>

          {/* عادة الدخول */}
          <div className="sp-habit-card">
            <span className="sp-habit-card__icon"><SpIcon name="bolt" /></span>
            <div>
              <b>
                {habit?.hasEnoughData && habit.usualEntryLabel
                  ? `وقتك المعتاد للدخول: حول ${habit.usualEntryLabel}`
                  : 'نظام التعلّم الذكي لعاداتك'}
              </b>
              <small>
                {habit?.hasEnoughData
                  ? `متوسط بقائك نحو ${habit.avgDurationMinutes} دقيقة يومياً خلال ${habit.daysTracked} أيام مسجلة. إذا تأخرت ولم تدخل، سنذكّرك بلطف.`
                  : `سجّلنا ${habit?.daysTracked ?? 0} يوم حتى الآن. بعد يومين سنتعرّف على وقت دخولك المعتاد تلقائياً.`}
              </small>
            </div>
          </div>

          {/* خيارات ذكية */}
          <div className="sp-rem-features">
            <div className="sp-rem-features__title">
              <b>خيارات أذكى، على طريقتك</b>
              <small>تُحفظ كل إعداداتك حتى عندما يكون التذكير متوقفاً.</small>
            </div>
            <div className="sp-rem-options">
              {options.map((option) => (
                <div className="sp-rem-option" key={option.key}>
                  <span className="sp-rem-option__icon"><SpIcon name={option.icon} /></span>
                  <div>
                    <b>{option.title}</b>
                    <small>{option.description}</small>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    className={`swt ${option.checked ? 'on' : ''}`}
                    role="switch"
                    aria-label={`${option.checked ? 'إيقاف' : 'تفعيل'} ${option.title}`}
                    aria-checked={option.checked}
                    onClick={() =>
                      void saveSetting(
                        `option-${option.key}`,
                        { reminderPrefs: { [option.field]: !option.checked } },
                        option.checked ? `تم إيقاف: ${option.title}` : `تم تفعيل: ${option.title}`,
                      )
                    }
                  >
                    <i />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* سجل التنبيهات */}
          {(remState?.recentDeliveries?.length ?? 0) > 0 && (
            <div className="sp-rem-log">
              <div className="sp-rem-log__head">
                <b>آخر التنبيهات</b>
                <small>يُحتفظ بآخر ٨ عمليات فقط</small>
              </div>
              {remState!.recentDeliveries.slice(0, 3).map((delivery, index) => (
                <div key={`${delivery.at}-${index}`} className="sp-rem-log__item">
                  <span className={`sp-rem-log__state ${delivery.ok ? 'is-ok' : ''}`}>
                    <SpIcon name={delivery.ok ? 'check' : 'x'} />
                  </span>
                  <span>{delivery.title}</span>
                  <time dateTime={delivery.at}>
                    {new Date(delivery.at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                  </time>
                </div>
              ))}
            </div>
          )}

          <div className="sp-rem-footer">
            <span>
              <i className={enabled ? 'is-on' : ''} />
              {enabled ? 'المراقبة التلقائية تعمل' : 'الإرسال المجدول متوقف'}
            </span>
            <span>توقيت القاهرة · تنبيه واحد في الموعد</span>
          </div>
        </div>
      </div>
    </section>
  );
}
