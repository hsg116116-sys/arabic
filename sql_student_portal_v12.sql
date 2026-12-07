-- ============================================================================
-- أرض اللغة — بوابة الطالب المتكاملة + إدارة رسائل الطلاب والتحديات (v12)
-- شغّل هذا الملف كاملاً في Supabase SQL Editor مرة واحدة (آمن للتكرار - Idempotent)
-- ============================================================================

-- 1) ملف بوابة الطالب (النقاط، السلسلة، الهدف اليومي، الإعدادات، التفضيلات)
create table if not exists public.student_portal_profiles (
  student_id text primary key,
  xp integer not null default 0,
  streak integer not null default 0,
  longest_streak integer not null default 0,
  last_active_date text not null default '',
  daily_goal_minutes integer not null default 0,
  today_minutes integer not null default 0,
  weekly_minutes jsonb not null default '[0,0,0,0,0,0,0]'::jsonb,
  study_days jsonb not null default '[0,1,2,3,4]'::jsonb,
  reminder_enabled boolean not null default true,
  reminder_time text not null default '18:00',
  avatar_color_idx integer not null default 0,
  bio text not null default '',
  privacy_leaderboard boolean not null default true,
  privacy_level boolean not null default true,
  settings jsonb not null default '{"anim":1,"fs":16,"nt":1,"na":1,"nc":1,"dark":0}'::jsonb,
  claimed_challenges jsonb not null default '[]'::jsonb,
  earned_badges jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- 2) ملاحظات الطالب السريعة
create table if not exists public.student_quick_notes (
  id uuid primary key default gen_random_uuid(),
  student_id text not null,
  content text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_student_quick_notes_sid on public.student_quick_notes(student_id, created_at desc);

-- 3) جلسات التركيز (بومودورو)
create table if not exists public.student_focus_sessions (
  id uuid primary key default gen_random_uuid(),
  student_id text not null,
  duration_minutes integer not null,
  xp_earned integer not null default 0,
  completed_at timestamptz not null default now()
);
create index if not exists idx_student_focus_sessions_sid on public.student_focus_sessions(student_id, completed_at desc);

-- 4) سجل نشاط الطالب ونقاط الخبرة
create table if not exists public.student_activity_log (
  id uuid primary key default gen_random_uuid(),
  student_id text not null,
  title text not null,
  icon text not null default 'bolt',
  xp_delta integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_student_activity_log_sid on public.student_activity_log(student_id, created_at desc);

-- 5) رسائل الطلاب إلى المعلم / الدعم الفني (تظهر في لوحة المعلم للرد عليها)
create table if not exists public.student_messages (
  id uuid primary key default gen_random_uuid(),
  student_id text not null,
  student_name text not null default '',
  student_grade text not null default '',
  subject text not null default 'سؤال دراسي',
  body text not null,
  teacher_reply text not null default '',
  status text not null default 'open', -- open | replied | closed
  created_at timestamptz not null default now(),
  replied_at timestamptz
);
create index if not exists idx_student_messages_sid on public.student_messages(student_id, created_at desc);
create index if not exists idx_student_messages_status on public.student_messages(status, created_at desc);

-- 6) التحديات الأسبوعية (يديرها المعلم وتظهر للطلاب مع استلام نقاط الخبرة)
create table if not exists public.weekly_challenges (
  id text primary key,
  title text not null,
  icon text not null default 'trophy',
  target_count integer not null default 1,
  xp_reward integer not null default 50,
  metric_key text not null default 'lessons', -- lessons | exams | assignments | streak | notes | focus
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- بذور التحديات الافتراضية (لا تكرر إذا كانت موجودة)
insert into public.weekly_challenges (id, title, icon, target_count, xp_reward, metric_key, is_active) values
  ('ch-lessons-3', 'أنجز ٣ دروس', 'book', 3, 60, 'lessons', true),
  ('ch-exam-80', 'حلّ اختباراً بنتيجة ٨٠٪ أو أكثر', 'tg', 1, 80, 'exams', true),
  ('ch-assign-1', 'سلّم واجباً في موعده', 'ck', 1, 50, 'assignments', true),
  ('ch-streak-7', 'حافظ على سلسلة ٧ أيام', 'flame', 7, 120, 'streak', true),
  ('ch-focus-2', 'أكمل جلستَي تركيز', 'timer', 2, 40, 'focus', true)
on conflict (id) do nothing;

-- 7) صلاحيات Row Level Security (وصول كامل عبر service_role / الخادم)
alter table public.student_portal_profiles enable row level security;
alter table public.student_quick_notes enable row level security;
alter table public.student_focus_sessions enable row level security;
alter table public.student_activity_log enable row level security;
alter table public.student_messages enable row level security;
alter table public.weekly_challenges enable row level security;

drop policy if exists "service_all_portal_profiles" on public.student_portal_profiles;
create policy "service_all_portal_profiles" on public.student_portal_profiles for all using (true) with check (true);

drop policy if exists "service_all_quick_notes" on public.student_quick_notes;
create policy "service_all_quick_notes" on public.student_quick_notes for all using (true) with check (true);

drop policy if exists "service_all_focus_sessions" on public.student_focus_sessions;
create policy "service_all_focus_sessions" on public.student_focus_sessions for all using (true) with check (true);

drop policy if exists "service_all_activity_log" on public.student_activity_log;
create policy "service_all_activity_log" on public.student_activity_log for all using (true) with check (true);

drop policy if exists "service_all_student_messages" on public.student_messages;
create policy "service_all_student_messages" on public.student_messages for all using (true) with check (true);

drop policy if exists "service_all_weekly_challenges" on public.weekly_challenges;
create policy "service_all_weekly_challenges" on public.weekly_challenges for all using (true) with check (true);

-- ============================================================================
-- تتبع التقدم الدقيق في دروس HTML التفاعلية والوحدات
-- ============================================================================
ALTER TABLE public.lesson_progress
  ADD COLUMN IF NOT EXISTS progress_percent integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS completed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS html_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS time_spent_seconds integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS lesson_progress_user_lesson_uidx
  ON public.lesson_progress (user_id, lesson_id);

CREATE UNIQUE INDEX IF NOT EXISTS course_progress_user_course_uidx
  ON public.course_progress (user_id, course_id);
