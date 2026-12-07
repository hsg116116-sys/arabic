import { useCallback, useEffect, useState } from 'react';
import { Award, CheckCircle2, MessageSquare, Plus, Send, Trash2, Trophy } from 'lucide-react';

export function TeacherMessagesPanel() {
  const [messages, setMessages] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/teacher/messages', { credentials: 'include' });
      if (r.ok) {
        const d = await r.json();
        setMessages(Array.isArray(d) ? d : []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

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

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold text-primary">رسائل الطلاب والدعم الفني</h2>
          <p className="text-sm text-muted-foreground">الرسائل الواردة من تبويب «المساعدة» في بوابة الطالب — رد عليها لتظهر للطالب فوراً.</p>
        </div>
        <span className="rounded-full bg-secondary px-3 py-1 text-xs font-bold text-primary">
          {messages.filter((m) => m.status === 'open').length} بانتظار الرد
        </span>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">جارٍ تحميل الرسائل...</div>
      ) : messages.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">لا توجد رسائل من الطلاب حالياً.</div>
      ) : (
        <div className="grid gap-4">
          {messages.map((m) => (
            <div key={m.id} className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquare size={17} className="text-primary" />
                  <span className="font-bold text-primary">{m.student_name || 'طالب'}</span>
                  {m.student_grade && <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-primary">{m.student_grade}</span>}
                  <span className="rounded-full bg-accent/20 px-2.5 py-0.5 text-xs font-bold text-accent-foreground">{m.subject}</span>
                </div>
                <span className={`rounded-full px-3 py-0.5 text-xs font-bold ${m.status === 'replied' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                  {m.status === 'replied' ? 'تم الرد' : 'جديدة'}
                </span>
              </div>
              <p className="mt-3 text-sm leading-7 text-foreground">{m.body}</p>
              {m.teacher_reply && (
                <div className="mt-3 rounded-xl bg-secondary/70 p-3 text-sm">
                  <strong className="text-primary">ردّك السابق:</strong> {m.teacher_reply}
                </div>
              )}
              <div className="mt-4 flex gap-2">
                <input
                  type="text"
                  className="flex-1 rounded-xl border border-input bg-background px-3 py-2 text-sm"
                  placeholder="اكتب ردك للطالب هنا..."
                  value={replyText[m.id] ?? ''}
                  onChange={(e) => setReplyText((p) => ({ ...p, [m.id]: e.target.value }))}
                />
                <button
                  type="button"
                  disabled={savingId === m.id}
                  onClick={() => void sendReply(m.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground"
                >
                  <Send size={15} /> {savingId === m.id ? 'جارٍ الإرسال...' : 'إرسال الرد'}
                </button>
              </div>
            </div>
          ))}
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
