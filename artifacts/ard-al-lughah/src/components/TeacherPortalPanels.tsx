import { useCallback, useEffect, useState } from 'react';
import { Award, CheckCircle2, ChevronDown, ChevronUp, Clock3, Mail, MessageSquare, Phone, Plus, Search, Send, Trash2, Trophy, UserRound } from 'lucide-react';

function parseMessageMeta(rawBody: string) {
  let text = String(rawBody || '');
  const emailMatch = text.match(/\[البريد:\s*([^\]]+)\]/);
  const phoneMatch = text.match(/\[الهاتف:\s*([^\]]+)\]/);
  text = text
    .replace(/\[البريد:\s*[^\]]+\]/g, '')
    .replace(/\[الهاتف:\s*[^\]]+\]/g, '')
    .trim();
  return {
    email: emailMatch?.[1]?.trim() || '',
    phone: phoneMatch?.[1]?.trim() || '',
    cleanBody: text,
  };
}

export function TeacherMessagesPanel({ workspace = 'pal' }: { workspace?: 'pal' | 'gulf' | 'foundation' }) {
  const [messages, setMessages] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'replied'>('all');
  const [search, setSearch] = useState('');
  const [expandedProfileId, setExpandedProfileId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/teacher/messages?workspace=${encodeURIComponent(workspace)}`, { credentials: 'include' });
      if (r.ok) {
        const d = await r.json();
        setMessages(Array.isArray(d) ? d : []);
      }
    } finally {
      setLoading(false);
    }
  }, [workspace]);

  useEffect(() => {
    void load();
  }, [load]);

  const sendReply = async (id: string) => {
    const text = (replyText[id] ?? '').trim();
    if (!text) return;
    setSavingId(id);
    try {
      const r = await fetch(`/api/teacher/messages/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teacherReply: text, status: 'replied' }),
      });
      if (r.ok) {
        setReplyText((p) => ({ ...p, [id]: '' }));
        await load();
      }
    } finally {
      setSavingId(null);
    }
  };

  const deleteMsg = async (id: string) => {
    if (!window.confirm('هل تريد حذف هذه الرسالة نهائياً؟')) return;
    setDeletingId(id);
    try {
      const r = await fetch(`/api/teacher/messages/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (r.ok) await load();
    } finally {
      setDeletingId(null);
    }
  };

  const meta = workspace === 'foundation'
    ? {
        eyebrow: 'الدعم الفني للتأسيس',
        title: 'الدعم الفني ورسائل طلاب التأسيس',
        desc: 'متابعة استفسارات وطلبات تفعيل الباقات الواردة من طلاب التأسيس الشامل والرد عليها مباشرة.',
        empty: 'لا توجد رسائل دعم فني من طلاب التأسيس حالياً.',
        quickReplies: [
          'أهلاً بك! تم استلام طلبك وسيتواصل معك فريق الدعم الفني قريباً.',
          'تم تفعيل حسابك في مسار التأسيس بنجاح، يمكنك البدء الآن.',
          'يرجى تحديد الباقة الشهرية المطلوبة لإتمام التفعيل.',
        ],
      }
    : workspace === 'gulf'
      ? {
          eyebrow: 'تواصل المنهج الخليجي',
          title: 'رسائل واستفسارات طلاب الخليج',
          desc: 'الرسائل الواردة من طلبة المنهج الخليجي — رد عليها لتظهر للطالب فوراً في بوابته.',
          empty: 'لا توجد رسائل من طلبة المنهج الخليجي حالياً.',
          quickReplies: [
            'أهلاً بك! تم الاطلاع على رسالتك وسنرد عليك بالتفصيل.',
            'تم فتح المحتوى المطلوب، بالتوفيق في دراستك.',
          ],
        }
      : {
          eyebrow: 'تواصل المنهج الفلسطيني',
          title: 'رسائل طلاب المنهج الفلسطيني',
          desc: 'الرسائل الواردة من طلبة المنهج الفلسطيني — رد عليها لتظهر للطالب فوراً.',
          empty: 'لا توجد رسائل من طلبة المنهج الفلسطيني حالياً.',
          quickReplies: [
            'أهلاً بك! تم استلام استفسارك بنجاح.',
            'أحسنت، واصل التقدم في دروسك واختباراتك.',
          ],
        };

  const openCount = messages.filter((m) => m.status === 'open').length;
  const repliedCount = messages.filter((m) => m.status === 'replied').length;
  const q = search.trim().toLowerCase();
  const visibleMessages = messages.filter((m) => {
    if (statusFilter === 'open' && m.status !== 'open') return false;
    if (statusFilter === 'replied' && m.status !== 'replied') return false;
    if (!q) return true;
    const parsed = parseMessageMeta(m.body);
    const hay = `${m.student_name || ''} ${m.student_email || ''} ${parsed.email} ${parsed.phone} ${m.subject || ''} ${parsed.cleanBody}`.toLowerCase();
    return hay.includes(q);
  });

  return (
    <div className="space-y-6">
      <section className="ta-hero">
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#eab308] px-3.5 py-1 text-xs font-black text-[#071538] shadow-sm">
              <MessageSquare size={13} /> {meta.eyebrow}
            </span>
            <h2 className="mt-3 font-display text-2xl font-extrabold text-white sm:text-3xl">{meta.title}</h2>
            <p className="mt-1.5 text-sm leading-6 text-white/80">{meta.desc}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <div className="rounded-2xl bg-white/10 px-4 py-2.5 text-center ring-1 ring-white/15 backdrop-blur-md">
              <p className="font-display text-xl font-extrabold text-[#fde68a]">{openCount}</p>
              <p className="text-[11px] font-bold text-white/75">بانتظار الرد</p>
            </div>
            <div className="rounded-2xl bg-white/10 px-4 py-2.5 text-center ring-1 ring-white/15 backdrop-blur-md">
              <p className="font-display text-xl font-extrabold text-white">{repliedCount}</p>
              <p className="text-[11px] font-bold text-white/75">تم الرد</p>
            </div>
          </div>
        </div>
      </section>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'all' as const, label: `الكل (${messages.length})` },
            { id: 'open' as const, label: `بانتظار الرد (${openCount})` },
            { id: 'replied' as const, label: `تم الرد (${repliedCount})` },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                statusFilter === f.id
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'border border-border bg-card text-muted-foreground hover:text-primary'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2 sm:w-72">
          <Search size={15} className="shrink-0 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم أو البريد أو الهاتف..."
            className="w-full bg-transparent text-xs font-semibold outline-none"
          />
        </div>
      </div>

      {loading ? (
        <div className="ta-card p-10 text-center text-sm font-bold text-muted-foreground">جارٍ تحميل الرسائل...</div>
      ) : visibleMessages.length === 0 ? (
        <div className="ta-card p-10 text-center text-sm font-bold text-muted-foreground">{meta.empty}</div>
      ) : (
        <div className="grid gap-4">
          {visibleMessages.map((m) => {
            const parsed = parseMessageMeta(m.body);
            const prof = m.student_profile;
            const email = prof?.email || m.student_email || parsed.email;
            const phone = prof?.phone || m.student_phone || parsed.phone;
            const isExpanded = expandedProfileId === m.id;
            const intake = prof?.foundationIntake;
            const waDigits = phone.replace(/[^\d]/g, '');

            return (
              <div key={m.id} className="ta-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary">
                      <MessageSquare size={18} />
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-extrabold text-primary">{m.student_name || 'طالب'}</span>
                        {m.student_grade && <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-bold text-primary">{m.student_grade}</span>}
                        <span className="rounded-full bg-accent/20 px-2.5 py-0.5 text-[11px] font-bold text-accent-foreground">{m.subject}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] font-semibold text-muted-foreground">
                        {m.created_at && (
                          <span className="inline-flex items-center gap-1">
                            <Clock3 size={11} />
                            {new Date(m.created_at).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })}
                          </span>
                        )}
                        {email && (
                          <span className="inline-flex items-center gap-1" dir="ltr">
                            <Mail size={11} /> {email}
                          </span>
                        )}
                        {phone && (
                          <span className="inline-flex items-center gap-1" dir="ltr">
                            <Phone size={11} /> {phone}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setExpandedProfileId(isExpanded ? null : m.id)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition ${
                        isExpanded
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-secondary/60 text-primary hover:bg-secondary'
                      }`}
                    >
                      <UserRound size={13} />
                      <span>عرض بيانات الشخص كاملة</span>
                      {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </button>
                    {waDigits && (
                      <a
                        href={`https://wa.me/${waDigits}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/15 px-3 py-1.5 text-xs font-extrabold text-emerald-700 transition hover:bg-emerald-500/25 dark:text-emerald-300"
                      >
                        واتساب
                      </a>
                    )}
                    <span className={`rounded-full px-3 py-1 text-xs font-extrabold ${m.status === 'replied' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}`}>
                      {m.status === 'replied' ? 'تم الرد ✓' : 'جديدة'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void deleteMsg(m.id)}
                      disabled={deletingId === m.id}
                      title="حذف الرسالة"
                      className="grid h-8 w-8 place-items-center rounded-xl text-destructive/75 transition hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-4 rounded-2xl border border-primary/15 bg-secondary/40 p-4 text-xs">
                    <p className="mb-3 flex items-center gap-1.5 text-sm font-extrabold text-primary">
                      <UserRound size={15} /> البيانات الكاملة للطالب
                    </p>
                    <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                      <div className="rounded-xl bg-card px-3 py-2">
                        <span className="text-[11px] text-muted-foreground">الاسم الكامل</span>
                        <p className="mt-0.5 font-extrabold text-foreground">{prof?.name || m.student_name || '—'}</p>
                      </div>
                      <div className="rounded-xl bg-card px-3 py-2">
                        <span className="text-[11px] text-muted-foreground">البريد الإلكتروني</span>
                        <p className="mt-0.5 font-bold text-foreground" dir="ltr">{email || '—'}</p>
                      </div>
                      <div className="rounded-xl bg-card px-3 py-2">
                        <span className="text-[11px] text-muted-foreground">رقم الهاتف</span>
                        <p className="mt-0.5 font-bold text-foreground" dir="ltr">{phone || '—'}</p>
                      </div>
                      <div className="rounded-xl bg-card px-3 py-2">
                        <span className="text-[11px] text-muted-foreground">المسار / المنهج</span>
                        <p className="mt-0.5 font-extrabold text-foreground">{prof?.branch || m.student_branch || m.student_grade || '—'}</p>
                      </div>
                      <div className="rounded-xl bg-card px-3 py-2">
                        <span className="text-[11px] text-muted-foreground">الدولة / المدرسة</span>
                        <p className="mt-0.5 font-bold text-foreground">
                          {intake?.country ? `${intake.country}${intake.city ? ` · ${intake.city}` : ''}` : (prof?.school || m.student_school || '—')}
                        </p>
                      </div>
                      <div className="rounded-xl bg-card px-3 py-2">
                        <span className="text-[11px] text-muted-foreground">حالة الحساب</span>
                        <p className="mt-0.5 font-extrabold text-foreground">
                          {intake?.status === 'pending' ? 'بانتظار موافقة المعلم' : intake?.status === 'approved' ? 'معتمد ومفعّل' : prof?.status === 'active' ? 'نشط' : (prof?.status || '—')}
                        </p>
                      </div>
                    </div>
                    {intake && (
                      <div className="mt-3 grid gap-2.5 border-t border-border/70 pt-3 sm:grid-cols-2 lg:grid-cols-4">
                        {intake.age && (
                          <div className="rounded-xl bg-card px-3 py-2">
                            <span className="text-[11px] text-muted-foreground">العمر</span>
                            <p className="mt-0.5 font-bold text-foreground">{intake.age}</p>
                          </div>
                        )}
                        {intake.arabicLevel && (
                          <div className="rounded-xl bg-card px-3 py-2">
                            <span className="text-[11px] text-muted-foreground">المستوى بالعربية</span>
                            <p className="mt-0.5 font-bold text-foreground">{intake.arabicLevel}</p>
                          </div>
                        )}
                        {intake.focusArea && (
                          <div className="rounded-xl bg-card px-3 py-2">
                            <span className="text-[11px] text-muted-foreground">الهدف الأهم</span>
                            <p className="mt-0.5 font-bold text-foreground">{intake.focusArea}</p>
                          </div>
                        )}
                        {intake.studyMode && (
                          <div className="rounded-xl bg-card px-3 py-2">
                            <span className="text-[11px] text-muted-foreground">طريقة الدراسة</span>
                            <p className="mt-0.5 font-bold text-foreground">{intake.studyMode} {intake.preferredTime ? `· ${intake.preferredTime}` : ''}</p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-3 rounded-2xl border border-border/70 bg-background/60 px-4 py-3 text-sm leading-7 text-foreground">
                  {parsed.cleanBody || 'رسالة تواصل مع الدعم الفني'}
                </div>

                {m.teacher_reply && (
                  <div className="mt-3 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm">
                    <strong className="text-emerald-800 dark:text-emerald-300">ردّك السابق:</strong> {m.teacher_reply}
                  </div>
                )}

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {meta.quickReplies.map((qr, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setReplyText((p) => ({ ...p, [m.id]: qr }))}
                      className="rounded-lg border border-border bg-secondary/40 px-2.5 py-1 text-[11px] font-bold text-muted-foreground transition hover:border-primary/40 hover:text-primary"
                    >
                      + {qr}
                    </button>
                  ))}
                </div>

                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    className="flex-1 rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm outline-none focus:border-primary"
                    placeholder="اكتب ردك للطالب هنا..."
                    value={replyText[m.id] ?? ''}
                    onChange={(e) => setReplyText((p) => ({ ...p, [m.id]: e.target.value }))}
                  />
                  <button
                    type="button"
                    disabled={savingId === m.id}
                    onClick={() => void sendReply(m.id)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-5 py-2.5 text-sm font-extrabold text-primary-foreground shadow-sm transition hover:opacity-95"
                  >
                    <Send size={15} /> {savingId === m.id ? 'جارٍ الإرسال...' : 'إرسال الرد'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function TeacherChallengesPanel({ students }: { students: Array<{ id: string; name: string; grade: string }> }) {
  const [challenges, setChallenges] = useState<any[]>([]);
  const [title, setTitle] = useState('');
  const [targetCount, setTargetCount] = useState(3);
  const [xpReward, setXpReward] = useState(60);
  const [metricKey, setMetricKey] = useState('lessons');

  const [awardStudentId, setAwardStudentId] = useState(students[0]?.id ?? '');
  const [awardXp, setAwardXp] = useState(50);
  const [awardReason, setAwardReason] = useState('تميز ومشاركة فعّالة');
  const [awardMsg, setAwardMsg] = useState('');

  const load = useCallback(async () => {
    const r = await fetch('/api/teacher/challenges', { credentials: 'include' });
    if (r.ok) {
      const d = await r.json();
      setChallenges(Array.isArray(d) ? d : []);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const addChallenge = async () => {
    if (!title.trim()) return;
    const r = await fetch('/api/teacher/challenges', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: title.trim(), target_count: targetCount, xp_reward: xpReward, metric_key: metricKey }),
    });
    if (r.ok) {
      setTitle('');
      await load();
    }
  };

  const toggleChallenge = async (c: any) => {
    await fetch(`/api/teacher/challenges/${encodeURIComponent(c.id)}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: !c.is_active }),
    });
    await load();
  };

  const deleteChallenge = async (id: string) => {
    await fetch(`/api/teacher/challenges/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'include' });
    await load();
  };

  const awardBonusXp = async () => {
    if (!awardStudentId) return;
    setAwardMsg('');
    const r = await fetch('/api/teacher/award-xp', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentId: awardStudentId, xp: awardXp, reason: awardReason }),
    });
    if (r.ok) {
      setAwardMsg('تم منح نقاط الخبرة للطالب بنجاح وتحديث لوحة الشرف!');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-primary">التحديات الأسبوعية ونقاط الخبرة</h2>
        <p className="text-sm text-muted-foreground">أنشئ تحديات لطلابك أو امنح نقاط خبرة تحفيزية تظهر في لوحة الشرف وملف الطالب.</p>
      </div>

      {/* Award Bonus XP */}
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h3 className="flex items-center gap-2 font-bold text-primary">
          <Award size={18} className="text-accent-foreground" /> منح نقاط خبرة تحفيزية لطالب
        </h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <select
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
            value={awardStudentId}
            onChange={(e) => setAwardStudentId(e.target.value)}
          >
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.grade})
              </option>
            ))}
          </select>
          <input
            type="number"
            min={10}
            max={1000}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
            value={awardXp}
            onChange={(e) => setAwardXp(Number(e.target.value))}
            placeholder="النقاط"
          />
          <input
            type="text"
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
            value={awardReason}
            onChange={(e) => setAwardReason(e.target.value)}
            placeholder="السبب"
          />
          <button
            type="button"
            onClick={() => void awardBonusXp()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-extrabold text-[#3a2c07]"
          >
            <Trophy size={16} /> منح النقاط
          </button>
        </div>
        {awardMsg && (
          <p className="mt-3 flex items-center gap-1.5 text-xs font-bold text-emerald-700">
            <CheckCircle2 size={14} /> {awardMsg}
          </p>
        )}
      </div>

      {/* Add Weekly Challenge */}
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h3 className="flex items-center gap-2 font-bold text-primary">
          <Plus size={18} /> إضافة تحدٍ أسبوعي جديد
        </h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-5">
          <input
            type="text"
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm sm:col-span-2"
            placeholder="عنوان التحدي (مثال: أكمل ٥ دروس)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <select
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
            value={metricKey}
            onChange={(e) => setMetricKey(e.target.value)}
          >
            <option value="lessons">الدروس المنجزة</option>
            <option value="exams">الاختبارات (≥80%)</option>
            <option value="assignments">الواجبات المسلّمة</option>
            <option value="focus">جلسات التركيز</option>
            <option value="streak">أيام السلسلة</option>
          </select>
          <input
            type="number"
            min={1}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
            value={targetCount}
            onChange={(e) => setTargetCount(Number(e.target.value))}
            placeholder="الهدف"
          />
          <button
            type="button"
            onClick={() => void addChallenge()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground"
          >
            <Plus size={16} /> إضافة (+{xpReward} XP)
          </button>
        </div>

        <div className="mt-5 space-y-2">
          {challenges.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-4 py-3">
              <div>
                <p className="font-bold text-primary">{c.title}</p>
                <p className="text-xs text-muted-foreground">
                  الهدف: {c.target_count} · المكافأة: +{c.xp_reward} نقطة خبرة
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void toggleChallenge(c)}
                  className={`rounded-full px-3 py-1 text-xs font-bold ${c.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground'}`}
                >
                  {c.is_active ? 'مفعّل' : 'متوقف'}
                </button>
                <button type="button" onClick={() => void deleteChallenge(c.id)} className="text-destructive">
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
