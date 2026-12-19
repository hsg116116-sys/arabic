-- ============================================================================
-- أرض اللغة — جدول طلبات التسجيل في برنامج التأسيس (اختياري/إضافي v13)
-- ملاحظة: المنصة تحفظ بيانات الاستمارة تلقائياً في student_portal_profiles.settings
-- وفي auth.users.user_metadata، وتشغيل هذا الملف ينشئ جدولاً مستقلاً منظماً أيضاً.
-- ============================================================================

create table if not exists public.foundation_applications (
  user_id text primary key,
  request_ref text not null default '',
  age integer,
  country text not null default '',
  city text not null default '',
  phone text not null default '',
  education_level text not null default '',
  studied_arabic_before text not null default '',
  arabic_self_level text not null default '',
  learning_goal text not null default '',
  improvement_areas jsonb not null default '[]'::jsonb,
  study_mode text not null default '',
  preferred_times jsonb not null default '[]'::jsonb,
  weekly_days integer,
  notes text not null default '',
  status text not null default 'pending',
  reviewed_at timestamptz,
  rejection_reason text not null default '',
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.foundation_applications enable row level security;

drop policy if exists "foundation_apps_owner_select" on public.foundation_applications;
create policy "foundation_apps_owner_select"
  on public.foundation_applications
  for select
  using (auth.uid()::text = user_id);
