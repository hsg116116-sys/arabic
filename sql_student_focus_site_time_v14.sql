-- أرض اللغة — احتساب وقت وجود الطالب النشط في الموقع (v14)
-- هذا الترحيل يضيف صفاً واحداً لكل جهاز/يوم، وتُحدّث قيمته كل خمس دقائق
-- أو عند مغادرة الصفحة؛ لا تُنشأ كتابة لكل ثانية.

create table if not exists public.student_focus_site_activity_sessions (
  student_id text not null,
  activity_date date not null,
  tracker_id uuid not null,
  active_seconds integer not null default 0 check (active_seconds >= 0),
  updated_at timestamptz not null default now(),
  primary key (student_id, activity_date, tracker_id)
);

create table if not exists public.student_focus_site_activity_days (
  student_id text not null,
  activity_date date not null,
  active_seconds integer not null default 0 check (active_seconds >= 0),
  updated_at timestamptz not null default now(),
  primary key (student_id, activity_date)
);

create index if not exists idx_student_focus_site_activity_student_day
  on public.student_focus_site_activity_days(student_id, activity_date desc);

alter table public.student_focus_site_activity_sessions enable row level security;
alter table public.student_focus_site_activity_days enable row level security;
revoke all on public.student_focus_site_activity_sessions from anon, authenticated, public;
revoke all on public.student_focus_site_activity_days from anon, authenticated, public;
grant all on public.student_focus_site_activity_sessions to service_role;
grant all on public.student_focus_site_activity_days to service_role;

create or replace function public.track_student_site_focus(
  p_student_id text,
  p_tracker_id uuid,
  p_total_seconds integer
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_day_index integer := ((extract(dow from (now() at time zone 'Africa/Cairo'))::integer + 1) % 7);
  v_profile public.student_portal_profiles%rowtype;
  v_saved_seconds integer := 0;
  v_total_before integer := 0;
  v_total_after integer := 0;
  v_next_seconds integer := 0;
  v_added_seconds integer := 0;
  v_added_minutes integer := 0;
  v_today_before integer := 0;
  v_today_after integer := 0;
  v_week jsonb;
  v_goal_completed boolean := false;
begin
  insert into public.student_portal_profiles(student_id, last_active_date)
  values (p_student_id, to_char(v_today, 'YYYY-MM-DD'))
  on conflict (student_id) do nothing;

  select * into v_profile
  from public.student_portal_profiles
  where student_id = p_student_id
  for update;

  insert into public.student_focus_site_activity_sessions(student_id, activity_date, tracker_id)
  values (p_student_id, v_today, p_tracker_id)
  on conflict (student_id, activity_date, tracker_id) do nothing;

  select active_seconds into v_saved_seconds
  from public.student_focus_site_activity_sessions
  where student_id = p_student_id and activity_date = v_today and tracker_id = p_tracker_id
  for update;

  v_next_seconds := greatest(v_saved_seconds, least(greatest(coalesce(p_total_seconds, 0), 0), 86400));
  v_added_seconds := greatest(0, v_next_seconds - v_saved_seconds);
  if v_added_seconds = 0 then
    return jsonb_build_object(
      'ok', true,
      'trackingEnabled', true,
      'todayMinutes', coalesce(v_profile.today_minutes, 0),
      'siteMinutes', floor(coalesce((select active_seconds from public.student_focus_site_activity_days where student_id = p_student_id and activity_date = v_today), 0) / 60.0)
    );
  end if;

  update public.student_focus_site_activity_sessions
  set active_seconds = v_next_seconds, updated_at = now()
  where student_id = p_student_id and activity_date = v_today and tracker_id = p_tracker_id;

  insert into public.student_focus_site_activity_days(student_id, activity_date, active_seconds)
  values (p_student_id, v_today, 0)
  on conflict (student_id, activity_date) do nothing;

  select active_seconds into v_total_before
  from public.student_focus_site_activity_days
  where student_id = p_student_id and activity_date = v_today
  for update;

  v_total_after := v_total_before + v_added_seconds;
  update public.student_focus_site_activity_days
  set active_seconds = v_total_after, updated_at = now()
  where student_id = p_student_id and activity_date = v_today;

  v_added_minutes := floor(v_total_after / 60.0) - floor(v_total_before / 60.0);
  v_today_before := case
    when v_profile.last_active_date = to_char(v_today, 'YYYY-MM-DD') then coalesce(v_profile.today_minutes, 0)
    else 0
  end;
  v_today_after := v_today_before + v_added_minutes;
  v_week := coalesce(v_profile.weekly_minutes, '[0,0,0,0,0,0,0]'::jsonb);

  if v_added_minutes > 0 then
    v_week := jsonb_set(
      v_week,
      array[v_day_index::text],
      to_jsonb(coalesce((v_week ->> v_day_index)::integer, 0) + v_added_minutes),
      true
    );
    v_goal_completed := coalesce(v_profile.daily_goal_minutes, 0) > 0
      and v_today_before < v_profile.daily_goal_minutes
      and v_today_after >= v_profile.daily_goal_minutes;
  else
    v_today_after := coalesce(v_profile.today_minutes, 0);
  end if;

  update public.student_portal_profiles
  set today_minutes = v_today_after,
      weekly_minutes = v_week,
      last_active_date = to_char(v_today, 'YYYY-MM-DD'),
      updated_at = now()
  where student_id = p_student_id;

  return jsonb_build_object(
    'ok', true,
    'trackingEnabled', true,
    'addedSeconds', v_added_seconds,
    'siteMinutes', floor(v_total_after / 60.0),
    'todayMinutes', v_today_after,
    'dailyGoalMinutes', v_profile.daily_goal_minutes,
    'goalCompleted', v_goal_completed,
    'weeklyMinutes', v_week
  );
end;
$$;

revoke all on function public.track_student_site_focus(text, uuid, integer) from public;
grant execute on function public.track_student_site_focus(text, uuid, integer) to service_role;

notify pgrst, 'reload schema';
