-- أرض اللغة — هدف ومؤقت التركيز المحفوظان لكل طالب (v13)
-- شغّل هذا الملف مرة واحدة في Supabase SQL Editor قبل نشر تغييرات الخادم.

alter table public.student_portal_profiles
  alter column daily_goal_minutes set default 0;

-- 0 يعني «لا يوجد هدف». تبقى الأهداف القديمة كما اختارها الطالب.
do $$
declare
  v_constraint text;
begin
  for v_constraint in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.student_portal_profiles'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%daily_goal_minutes%'
  loop
    execute format('alter table public.student_portal_profiles drop constraint %I', v_constraint);
  end loop;
end;
$$;

alter table public.student_portal_profiles
  add constraint student_portal_profiles_daily_goal_minutes_check
  check (daily_goal_minutes in (0, 10, 20, 30, 45, 60));

alter table public.student_focus_sessions
  alter column completed_at drop not null;
alter table public.student_focus_sessions
  alter column completed_at drop default;
alter table public.student_focus_sessions
  add column if not exists planned_minutes integer;
alter table public.student_focus_sessions
  add column if not exists active_seconds integer not null default 0;
alter table public.student_focus_sessions
  add column if not exists started_at timestamptz;
alter table public.student_focus_sessions
  add column if not exists segment_started_at timestamptz;
alter table public.student_focus_sessions
  add column if not exists ended_at timestamptz;
alter table public.student_focus_sessions
  add column if not exists status text not null default 'completed';

update public.student_focus_sessions
set planned_minutes = duration_minutes,
    active_seconds = greatest(active_seconds, duration_minutes * 60),
    started_at = coalesce(started_at, completed_at - make_interval(mins => duration_minutes)),
    ended_at = coalesce(ended_at, completed_at),
    status = 'completed'
where planned_minutes is null or started_at is null or status is null or status = '';

alter table public.student_focus_sessions
  alter column planned_minutes set not null;
alter table public.student_focus_sessions
  alter column started_at set not null;

alter table public.student_focus_sessions
  drop constraint if exists student_focus_sessions_status_check;
alter table public.student_focus_sessions
  add constraint student_focus_sessions_status_check
  check (status in ('running', 'paused', 'completed', 'cancelled'));

create index if not exists idx_student_focus_sessions_status
  on public.student_focus_sessions(student_id, status, started_at desc);

-- الإكمال مرة واحدة وبشكل ذري: تحديث الجلسة والنقاط والهدف اليومي وسجل النشاط
-- ضمن معاملة واحدة، دون أي كتابة دورية أثناء العدّ التنازلي.
create or replace function public.complete_student_focus_session(
  p_student_id text,
  p_session_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.student_focus_sessions%rowtype;
  v_profile public.student_portal_profiles%rowtype;
  v_now timestamptz := now();
  v_today text := to_char(now() at time zone 'Africa/Cairo', 'YYYY-MM-DD');
  v_day_index integer := ((extract(dow from (now() at time zone 'Africa/Cairo'))::integer + 1) % 7);
  v_active_seconds integer;
  v_minutes integer;
  v_xp integer;
  v_today_before integer;
  v_today_after integer;
  v_week jsonb;
  v_total_xp integer;
  v_goal_completed boolean := false;
begin
  select * into v_session
  from public.student_focus_sessions
  where id = p_session_id and student_id = p_student_id
  for update;

  if not found then
    raise exception 'focus_session_not_found';
  end if;

  if v_session.status = 'completed' then
    select * into v_profile from public.student_portal_profiles where student_id = p_student_id;
    return jsonb_build_object(
      'ok', true, 'alreadyCompleted', true,
      'session', to_jsonb(v_session),
      'todayMinutes', coalesce(v_profile.today_minutes, 0),
      'dailyGoalMinutes', coalesce(v_profile.daily_goal_minutes, 0),
      'totalXp', coalesce(v_profile.xp, 0),
      'goalCompleted', false
    );
  end if;

  if v_session.status not in ('running', 'paused') then
    raise exception 'focus_session_not_active';
  end if;

  v_active_seconds := greatest(0, coalesce(v_session.active_seconds, 0));
  if v_session.status = 'running' and v_session.segment_started_at is not null then
    v_active_seconds := v_active_seconds + greatest(0, floor(extract(epoch from (v_now - v_session.segment_started_at)))::integer);
  end if;
  if v_active_seconds < (v_session.planned_minutes * 60) - 5 then
    raise exception 'focus_session_not_finished';
  end if;

  v_minutes := v_session.planned_minutes;
  v_active_seconds := least(v_active_seconds, v_minutes * 60);
  v_xp := v_minutes * 2;
  update public.student_focus_sessions
  set status = 'completed',
      active_seconds = v_active_seconds,
      duration_minutes = v_minutes,
      xp_earned = v_xp,
      segment_started_at = null,
      ended_at = v_now,
      completed_at = v_now
  where id = p_session_id
  returning * into v_session;

  insert into public.student_portal_profiles (student_id, last_active_date)
  values (p_student_id, v_today)
  on conflict (student_id) do nothing;
  select * into v_profile from public.student_portal_profiles where student_id = p_student_id for update;

  v_today_before := case when v_profile.last_active_date = v_today then coalesce(v_profile.today_minutes, 0) else 0 end;
  v_today_after := v_today_before + v_minutes;
  v_week := coalesce(v_profile.weekly_minutes, '[0,0,0,0,0,0,0]'::jsonb);
  v_week := jsonb_set(
    v_week,
    array[v_day_index::text],
    to_jsonb(coalesce((v_week ->> v_day_index)::integer, 0) + v_minutes),
    true
  );
  v_total_xp := coalesce(v_profile.xp, 0) + v_xp;
  v_goal_completed := coalesce(v_profile.daily_goal_minutes, 0) > 0
    and v_today_before < v_profile.daily_goal_minutes
    and v_today_after >= v_profile.daily_goal_minutes;

  update public.student_portal_profiles
  set xp = v_total_xp,
      today_minutes = v_today_after,
      weekly_minutes = v_week,
      last_active_date = v_today,
      updated_at = v_now
  where student_id = p_student_id;

  insert into public.student_activity_log (student_id, title, icon, xp_delta)
  values (p_student_id, 'أكملت ' || v_minutes || ' دقيقة تركيز (+' || v_xp || ' نقطة)', 'timer', v_xp);

  return jsonb_build_object(
    'ok', true,
    'alreadyCompleted', false,
    'session', to_jsonb(v_session),
    'durationMinutes', v_minutes,
    'activeSeconds', v_active_seconds,
    'xpEarned', v_xp,
    'totalXp', v_total_xp,
    'todayMinutes', v_today_after,
    'dailyGoalMinutes', coalesce(v_profile.daily_goal_minutes, 0),
    'goalCompleted', v_goal_completed,
    'weeklyMinutes', v_week
  );
end;
$$;

revoke all on function public.complete_student_focus_session(text, uuid) from public;
grant execute on function public.complete_student_focus_session(text, uuid) to service_role;
