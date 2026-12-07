-- أرض اللغة — أوزان نقاط الخبرة الذكية للأهداف والمؤقتات (v15)
-- اختياري/موصى به في Supabase SQL Editor لتوحيد حساب نقاط جلسات المؤقت داخل قاعدة البيانات مباشرة.
-- ملاحظة: الخادم (student-portal.ts) يضمن احتساب نقاط الأهداف اليومية والمؤقتات الموزونة تلقائياً في كل الأحوال.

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
  v_xp := case v_minutes
    when 15 then 30
    when 25 then 55
    when 45 then 110
    else v_minutes * 2
  end;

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

notify pgrst, 'reload schema';
