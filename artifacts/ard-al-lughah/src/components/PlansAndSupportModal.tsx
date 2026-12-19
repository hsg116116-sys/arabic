import { type FormEvent, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Crown,
  Headphones,
  Lock,
  Mail,
  MessageCircle,
  Send,
  Sparkles,
  X,
} from 'lucide-react';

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

export type PlansConfigData = {
  directSubscriptionEnabled: boolean;
  unavailableNotice: string;
  supportTitle: string;
  supportIntro: string;
  supportWhatsapp: string;
  supportEmail: string;
  supportHours: string;
  supportButtonLabel: string;
  plans: MonthlyPlanItem[];
};

const FALLBACK_CONFIG: PlansConfigData = {
  directSubscriptionEnabled: false,
  unavailableNotice:
    'الاشتراك الإلكتروني المباشر غير متاح حالياً؛ لتفعيل باقتك المناسبة أو الاستفسار عن المواعيد يرجى التحدّث مع الدعم الفني مباشرة.',
  supportTitle: 'فريق الدعم الفني والاستشارات',
  supportIntro:
    'يسعدنا مساعدتك في اختيار الخطة الشهرية الأنسب لمستواك وتفعيل اشتراكك في برنامج التأسيس بأسرع وقت.',
  supportWhatsapp: '',
  supportEmail: '',
  supportHours: 'يومياً من ٩:٠٠ صباحاً حتى ٩:٠٠ مساءً',
  supportButtonLabel: 'تحدّث مع الدعم الفني',
  plans: [],
};

export function PlansAndSupportModal({
  open,
  initialMode,
  prefill,
  onClose,
}: {
  open: boolean;
  initialMode: 'plans' | 'support';
  prefill?: { name?: string; email?: string; phone?: string; planName?: string };
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'plans' | 'support'>(initialMode);
  const [config, setConfig] = useState<PlansConfigData>(FALLBACK_CONFIG);
  const [loading, setLoading] = useState(false);

  const [selectedPlan, setSelectedPlan] = useState(prefill?.planName || '');
  const [senderName, setSenderName] = useState(prefill?.name || '');
  const [senderEmail, setSenderEmail] = useState(prefill?.email || '');
  const [senderPhone, setSenderPhone] = useState(prefill?.phone || '');
  const [subject, setSubject] = useState('طلب تفعيل باقة / استفسار الدعم الفني');
  const [messageBody, setMessageBody] = useState('');
  const [sending, setSending] = useState(false);
  const [sentMsg, setSentMsg] = useState('');
  const [sendErr, setSendErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setTab(initialMode);
    setSelectedPlan(prefill?.planName || '');
    if (prefill?.name) setSenderName(prefill.name);
    if (prefill?.email) setSenderEmail(prefill.email);
    if (prefill?.phone) setSenderPhone(prefill.phone);
    setSentMsg('');
    setSendErr('');
  }, [open, initialMode, prefill?.planName, prefill?.name, prefill?.email, prefill?.phone]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoading(true);
    fetch('/api/plans', { credentials: 'include' })
      .then((r) => r.json())
      .then((d) => {
        if (live && d && Array.isArray(d.plans)) setConfig(d);
      })
      .catch(() => undefined)
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [open]);

  if (!open) return null;

  const cleanWhatsapp = config.supportWhatsapp.replace(/[^\d+]/g, '');
  const whatsappUrl = cleanWhatsapp
    ? `https://wa.me/${cleanWhatsapp.replace(/^\+/, '')}?text=${encodeURIComponent(
        selectedPlan
          ? `مرحباً، أرغب في الاستفسار وتفعيل باقة (${selectedPlan}) في منصة أرض اللغة.${senderName ? ` الاسم: ${senderName}` : ''}`
          : `مرحباً فريق الدعم الفني في منصة أرض اللغة، أحتاج مساعدة بخصوص التسجيل والخطط الشهرية.`,
      )}`
    : '';

  const openSupportForPlan = (planName: string) => {
    setSelectedPlan(planName);
    setSubject(`طلب اشتراك: ${planName}`);
    setMessageBody(
      `السلام عليكم، أرغب في معرفة التفاصيل وتفعيل (${planName}) لحسابي في برنامج التأسيس.`,
    );
    setSentMsg('');
    setSendErr('');
    setTab('support');
  };

  const handleSubmitTicket = async (e: FormEvent) => {
    e.preventDefault();
    if (sending) return;
    if (!messageBody.trim()) {
      setSendErr('اكتب رسالتك أو استفسارك أولاً.');
      return;
    }
    setSending(true);
    setSendErr('');
    setSentMsg('');
    try {
      const r = await fetch('/api/support/ticket', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: senderName,
          email: senderEmail,
          phone: senderPhone,
          planName: selectedPlan,
          subject,
          body: messageBody,
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        setSendErr(data.error || 'تعذر إرسال الرسالة الآن.');
        return;
      }
      setSentMsg(data.message || 'تم إرسال رسالتك إلى فريق الدعم الفني بنجاح.');
      setMessageBody('');
    } catch {
      setSendErr('تعذر الاتصال بالخادم، حاول مرة أخرى.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[260] flex items-center justify-center overflow-y-auto p-3 sm:p-6"
      style={{ background: 'rgba(5, 12, 36, 0.82)', backdropFilter: 'blur(10px)' }}
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label={tab === 'plans' ? 'الخطط الشهرية' : 'الدعم الفني'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="relative my-auto w-full max-w-5xl overflow-hidden rounded-[28px] border-2 border-[#d9a521] bg-[#fbf6e9] text-[#0c1a3d] shadow-[0_32px_90px_-20px_rgba(0,0,0,0.85)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="relative flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-white sm:px-7 sm:py-5"
          style={{ background: 'radial-gradient(circle at 85% 0%, #17398f, #0a1f5c 50%, #050c24 100%)' }}
        >
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-[#f7d774]/60 bg-[#071538] text-[#f7d774] shadow-lg">
              {tab === 'plans' ? <Crown size={22} /> : <Headphones size={22} />}
            </span>
            <div>
              <p className="text-[11px] font-extrabold tracking-wide text-[#f7d774]">أكاديمية أرض اللغة · التأسيس الشامل</p>
              <h3 className="text-lg font-black text-white sm:text-xl">
                {tab === 'plans' ? 'الخطط الشهرية والبرامج المعتمدة' : config.supportTitle}
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-full border border-[#f7d774]/35 bg-[#050c24]/70 p-1">
              <button
                type="button"
                onClick={() => setTab('plans')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                  tab === 'plans'
                    ? 'bg-gradient-to-b from-[#f7d774] to-[#d9a521] text-[#2b1f00] shadow'
                    : 'text-[#cfdcff] hover:text-white'
                }`}
              >
                <Crown size={14} /> الخطط الشهرية
              </button>
              <button
                type="button"
                onClick={() => setTab('support')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                  tab === 'support'
                    ? 'bg-gradient-to-b from-[#f7d774] to-[#d9a521] text-[#2b1f00] shadow'
                    : 'text-[#cfdcff] hover:text-white'
                }`}
              >
                <Headphones size={14} /> الدعم الفني
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="grid h-10 w-10 place-items-center rounded-full border border-white/25 bg-white/10 text-white transition hover:bg-white/20"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="max-h-[calc(100dvh-140px)] overflow-y-auto p-5 sm:p-7">
          {loading ? (
            <div className="py-12 text-center text-sm font-bold text-[#4a5578]">جارٍ تحميل أحدث الخطط ومعلومات الدعم...</div>
          ) : tab === 'plans' ? (
            <div className="space-y-5">
              {!config.directSubscriptionEnabled && (
                <div className="flex flex-col gap-3 rounded-2xl border-2 border-[#d9a521] bg-gradient-to-l from-[#fff8dc] to-[#fef3c7] p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#071538] text-[#f7d774]">
                      <Lock size={18} />
                    </span>
                    <div>
                      <p className="text-sm font-black text-[#071538]">تنويه هام حول الاشتراك الشهري</p>
                      <p className="mt-0.5 text-xs font-bold leading-6 text-[#4b3804]">
                        {config.unavailableNotice}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('support')}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#071538] px-4 py-2.5 text-xs font-black text-[#f7d774] shadow transition hover:bg-[#0a1f5c]"
                  >
                    <Headphones size={15} /> {config.supportButtonLabel} ←
                  </button>
                </div>
              )}

              <div className="grid gap-4 md:grid-cols-3">
                {config.plans.map((plan) => (
                  <article
                    key={plan.id}
                    className={`relative flex flex-col rounded-3xl border-2 p-5 transition-all ${
                      plan.featured
                        ? 'border-[#d9a521] bg-gradient-to-b from-[#0a1f5c] via-[#071538] to-[#050c24] text-white shadow-[0_20px_46px_-18px_rgba(7,21,56,0.9)]'
                        : 'border-[#e1d6b8] bg-white text-[#0c1a3d] shadow-sm'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-3 py-1 text-[11px] font-black ${
                          plan.featured
                            ? 'bg-gradient-to-b from-[#f7d774] to-[#d9a521] text-[#2b1f00]'
                            : 'bg-[#f6efd6] text-[#7a5804]'
                        }`}
                      >
                        {plan.badge || 'باقة شهرية'}
                      </span>
                      {plan.featured && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#f7d774]">
                          <Sparkles size={13} /> الأفضل قيمة
                        </span>
                      )}
                    </div>

                    <h4 className={`mt-3 text-lg font-black ${plan.featured ? 'text-white' : 'text-[#071538]'}`}>
                      {plan.name}
                    </h4>
                    <p className={`mt-1 text-xs font-semibold leading-5 ${plan.featured ? 'text-[#cfdcff]' : 'text-[#5b6788]'}`}>
                      {plan.subtitle}
                    </p>

                    <div className="my-4 flex items-baseline gap-2 border-y border-current/10 py-3">
                      <strong className={`text-3xl font-black ${plan.featured ? 'text-[#f7d774]' : 'text-[#0a1f5c]'}`}>
                        {plan.priceMonthly}
                      </strong>
                      <span className={`text-xs font-extrabold ${plan.featured ? 'text-[#fde68a]' : 'text-[#5b6788]'}`}>
                        {plan.currency} / {plan.durationLabel}
                      </span>
                      {plan.oldPriceMonthly ? (
                        <del className="mr-auto text-xs font-bold opacity-60">
                          {plan.oldPriceMonthly} {plan.currency}
                        </del>
                      ) : null}
                    </div>

                    <ul className="flex-1 space-y-2 text-xs font-bold">
                      {plan.features.map((feat, i) => (
                        <li key={i} className="flex items-start gap-2 leading-5">
                          <CheckCircle2
                            size={15}
                            className={`mt-0.5 shrink-0 ${plan.featured ? 'text-[#f7d774]' : 'text-[#17398f]'}`}
                          />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>

                    <button
                      type="button"
                      onClick={() => openSupportForPlan(plan.name)}
                      className={`mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs font-black transition ${
                        plan.featured
                          ? 'bg-gradient-to-b from-[#f7d774] to-[#d9a521] text-[#2b1f00] shadow-lg hover:brightness-105'
                          : 'bg-[#071538] text-[#f7d774] hover:bg-[#0a1f5c]'
                      }`}
                    >
                      <Headphones size={15} />
                      {config.directSubscriptionEnabled ? plan.ctaLabel : 'التحدث مع الدعم للاشتراك ←'}
                    </button>
                  </article>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
              <div className="space-y-4 rounded-3xl border border-[#e1d6b8] bg-white p-5 shadow-sm">
                <div className="rounded-2xl bg-[#071538] p-4 text-white">
                  <p className="text-xs font-extrabold text-[#f7d774]">تواصل مباشر وسريع</p>
                  <p className="mt-1.5 text-xs font-semibold leading-6 text-[#cfdcff]">
                    {config.supportIntro}
                  </p>
                </div>

                <div className="space-y-2.5 text-xs font-bold">
                  <div className="flex items-center gap-3 rounded-2xl border border-[#efe7d0] bg-[#fffdf6] p-3">
                    <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f6efd6] text-[#8a6508]">
                      <Clock size={17} />
                    </span>
                    <div>
                      <p className="text-[11px] text-[#5b6788]">ساعات العمل</p>
                      <p className="text-[#071538]">{config.supportHours}</p>
                    </div>
                  </div>

                  {whatsappUrl && (
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between gap-3 rounded-2xl border-2 border-[#16a34a]/30 bg-[#16a34a]/10 p-3.5 text-[#14532d] transition hover:bg-[#16a34a]/15"
                    >
                      <span className="flex items-center gap-2.5 font-black">
                        <MessageCircle size={19} className="text-[#16a34a]" />
                        مراسلة الدعم الفني عبر واتساب
                      </span>
                      <span className="rounded-full bg-[#16a34a] px-3 py-1 text-[11px] font-black text-white">فتح المحادثة ←</span>
                    </a>
                  )}

                  {config.supportEmail && (
                    <a
                      href={`mailto:${config.supportEmail}`}
                      className="flex items-center gap-3 rounded-2xl border border-[#efe7d0] bg-[#fffdf6] p-3 text-[#071538] hover:border-[#d9a521]"
                    >
                      <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f6efd6] text-[#8a6508]">
                        <Mail size={17} />
                      </span>
                      <div>
                        <p className="text-[11px] text-[#5b6788]">البريد الرسمي للدعم</p>
                        <p dir="ltr">{config.supportEmail}</p>
                      </div>
                    </a>
                  )}
                </div>

                {!config.directSubscriptionEnabled && (
                  <div className="rounded-2xl border border-dashed border-[#d9a521] bg-[#fff8dc] p-3.5 text-xs font-bold leading-6 text-[#5d4200]">
                    💡 <strong>تفعيل الاشتراك:</strong> اختر خطتك أو اكتب رسالتك في النموذج المجاور، وسيقوم فريق الدعم الفني بترتيب الباقة وفتح التأسيس لحسابك مباشرة.
                  </div>
                )}
              </div>

              <form onSubmit={handleSubmitTicket} className="space-y-3.5 rounded-3xl border border-[#e1d6b8] bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-base font-black text-[#071538]">أرسل رسالة فورية للدعم الفني</h4>
                  {selectedPlan && (
                    <span className="rounded-full bg-[#071538] px-3 py-1 text-[11px] font-extrabold text-[#f7d774]">
                      الباقة المختارة: {selectedPlan}
                    </span>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-extrabold text-[#071538]">الاسم</label>
                    <input
                      type="text"
                      value={senderName}
                      onChange={(e) => setSenderName(e.target.value)}
                      placeholder="اسمك الكامل"
                      className="w-full rounded-xl border-2 border-[#ddd2b3] bg-[#fffdf6] px-3 py-2.5 text-xs font-bold outline-none focus:border-[#d9a521]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-extrabold text-[#071538]">رقم الهاتف / الواتساب</label>
                    <input
                      type="tel"
                      dir="ltr"
                      value={senderPhone}
                      onChange={(e) => setSenderPhone(e.target.value)}
                      placeholder="+970 59 ..."
                      className="w-full rounded-xl border-2 border-[#ddd2b3] bg-[#fffdf6] px-3 py-2.5 text-right text-xs font-bold outline-none focus:border-[#d9a521]"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-extrabold text-[#071538]">البريد الإلكتروني</label>
                    <input
                      type="email"
                      dir="ltr"
                      value={senderEmail}
                      onChange={(e) => setSenderEmail(e.target.value)}
                      placeholder="name@gmail.com"
                      className="w-full rounded-xl border-2 border-[#ddd2b3] bg-[#fffdf6] px-3 py-2.5 text-right text-xs font-bold outline-none focus:border-[#d9a521]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-extrabold text-[#071538]">الموضوع</label>
                    <input
                      type="text"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      className="w-full rounded-xl border-2 border-[#ddd2b3] bg-[#fffdf6] px-3 py-2.5 text-xs font-bold outline-none focus:border-[#d9a521]"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-extrabold text-[#071538]">رسالتك للدعم الفني والأستاذ</label>
                  <textarea
                    rows={4}
                    value={messageBody}
                    onChange={(e) => setMessageBody(e.target.value)}
                    placeholder="اكتب استفسارك أو الباقة التي تود الاشتراك بها وأوقاتك المناسبة..."
                    className="w-full rounded-xl border-2 border-[#ddd2b3] bg-[#fffdf6] p-3 text-xs font-bold leading-6 outline-none focus:border-[#d9a521]"
                  />
                </div>

                {sendErr && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-700">{sendErr}</p>}
                {sentMsg && <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">✓ {sentMsg}</p>}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setTab('plans')}
                    className="rounded-xl border border-[#cfc39f] px-4 py-2.5 text-xs font-extrabold text-[#071538] hover:bg-[#f6efd6]"
                  >
                    استعراض الخطط الشهرية
                  </button>
                  <button
                    type="submit"
                    disabled={sending}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-b from-[#f7d774] to-[#d9a521] px-5 py-2.5 text-xs font-black text-[#2b1f00] shadow-md transition hover:brightness-105 disabled:opacity-60"
                  >
                    <Send size={14} /> {sending ? 'جارٍ الإرسال...' : 'إرسال للدعم الفني ←'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
