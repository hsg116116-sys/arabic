-- أرض اللغة — التذكير الذكي والإشعارات الموفّرة للبيانات (v16)
-- يجعل التذكير اليومي متوقفاً تلقائياً للحسابات الجديدة حتى يفعّله الطالب ويمنح إذن المتصفح.
-- ملاحظة: بيانات التذكير وسجل أوقات الدخول والخروج واشتراكات Push تُحفظ مضغوطة داخل settings._reminders
-- لتجنب إنشاء جداول أو استعلامات إضافية في خطة Supabase المجانية.

alter table public.student_portal_profiles
  alter column reminder_enabled set default false;

notify pgrst, 'reload schema';
