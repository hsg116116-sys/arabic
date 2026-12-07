export type DailyGoalMinutes = 0 | 10 | 20 | 30 | 45 | 60;
export type FocusTimerMinutes = 15 | 25 | 45;

export interface DailyGoalTier {
  minutes: DailyGoalMinutes;
  label: string;
  unit: string;
  xp: number;
  recommendedTimer: FocusTimerMinutes;
  description: string;
}

export interface FocusTimerTier {
  minutes: FocusTimerMinutes;
  label: string;
  xp: number;
  bonusLabel: string;
}

export interface DailyGoalXpMeta {
  date: string;
  awardedXp: number;
  claimedMinutes: number;
  awardedAt: string | null;
}

export interface DailyGoalStatus {
  date: string;
  goalMinutes: number;
  todayMinutes: number;
  goalXp: number;
  awardedXpToday: number;
  remainingXpForGoal: number;
  isGoalMet: boolean;
  isRewardClaimed: boolean;
  claimedMinutesToday: number;
}

export const VALID_DAILY_GOAL_MINUTES: readonly DailyGoalMinutes[] = [0, 10, 20, 30, 45, 60];
export const VALID_FOCUS_TIMER_MINUTES: readonly FocusTimerMinutes[] = [15, 25, 45];

/**
 * أوزان الأهداف اليومية المتوازنة:
 * مكافأة تصاعدية تشجع الالتزام الأطول بعائد أعلى لكل دقيقة،
 * متناغمة مع مقياس المستويات (400 نقطة لكل مستوى).
 */
export const DAILY_GOAL_TIERS: readonly DailyGoalTier[] = [
  { minutes: 0, label: "لا يوجد هدف", unit: "اختياري", xp: 0, recommendedTimer: 25, description: "وضع حر بدون مكافأة هدف يومي" },
  { minutes: 10, label: "خفيف", unit: "دقيقة", xp: 20, recommendedTimer: 15, description: "بداية يومية سريعة (2.0 XP/د)" },
  { minutes: 20, label: "متوازن", unit: "دقيقة", xp: 45, recommendedTimer: 25, description: "توازن ممتاز (+5 بونص التزام)" },
  { minutes: 30, label: "جاد", unit: "دقيقة", xp: 75, recommendedTimer: 25, description: "التزام دراسي جاد (2.5 XP/د)" },
  { minutes: 45, label: "قوي", unit: "دقيقة", xp: 120, recommendedTimer: 45, description: "تركيز وإنجاز قوي (+10 بونص)" },
  { minutes: 60, label: "استثنائي", unit: "دقيقة", xp: 175, recommendedTimer: 45, description: "قمة الانضباط اليومي (+25 بونص)" },
];

/**
 * أوزان جلسات مؤقت التركيز:
 * الجلسات الأطول تحصل على بونص تركيز عميق إضافي.
 */
export const FOCUS_TIMER_TIERS: readonly FocusTimerTier[] = [
  { minutes: 15, label: "جلسة سريعة", xp: 30, bonusLabel: "2.0 XP/د" },
  { minutes: 25, label: "بومودورو قياسية", xp: 55, bonusLabel: "+5 بونص تركيز" },
  { minutes: 45, label: "تركيز عميق", xp: 110, bonusLabel: "+20 بونص عمق" },
];

export function cairoDateKey(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value || "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function cairoDayIndex(date = new Date()): number {
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Cairo",
    weekday: "short",
  }).format(date);
  const map: Record<string, number> = {
    Sat: 0,
    Sun: 1,
    Mon: 2,
    Tue: 3,
    Wed: 4,
    Thu: 5,
    Fri: 6,
  };
  return map[weekday] ?? (date.getDay() + 1) % 7;
}

export function getDailyGoalTier(minutes: number): DailyGoalTier {
  const n = Math.floor(Number(minutes) || 0);
  return DAILY_GOAL_TIERS.find((t) => t.minutes === n) ?? DAILY_GOAL_TIERS[0];
}

export function getDailyGoalXp(minutes: number): number {
  return getDailyGoalTier(minutes).xp;
}

export function getFocusTimerTier(minutes: number): FocusTimerTier {
  const n = Math.floor(Number(minutes) || 0);
  return FOCUS_TIMER_TIERS.find((t) => t.minutes === n) ?? FOCUS_TIMER_TIERS[1];
}

export function getFocusTimerXp(minutes: number): number {
  const tier = FOCUS_TIMER_TIERS.find((t) => t.minutes === Math.floor(Number(minutes) || 0));
  if (tier) return tier.xp;
  return Math.max(0, Math.round(Number(minutes) || 0) * 2);
}

export function recommendFocusTimerMinutes(dailyGoalMinutes: number, todayMinutes: number): FocusTimerMinutes {
  const goal = Math.max(0, Math.floor(Number(dailyGoalMinutes) || 0));
  const today = Math.max(0, Math.floor(Number(todayMinutes) || 0));
  if (goal > 0 && today < goal) {
    const remaining = goal - today;
    if (remaining <= 15) return 15;
    if (remaining <= 30) return 25;
    return 45;
  }
  return getDailyGoalTier(goal).recommendedTimer;
}

export function normalizeGoalXpMeta(raw: unknown, today: string): DailyGoalXpMeta {
  if (!raw || typeof raw !== "object") {
    return { date: today, awardedXp: 0, claimedMinutes: 0, awardedAt: null };
  }
  const obj = raw as Record<string, unknown>;
  if (String(obj.date || "") !== today) {
    return { date: today, awardedXp: 0, claimedMinutes: 0, awardedAt: null };
  }
  return {
    date: today,
    awardedXp: Math.max(0, Math.floor(Number(obj.awardedXp) || 0)),
    claimedMinutes: Math.max(0, Math.floor(Number(obj.claimedMinutes) || 0)),
    awardedAt: typeof obj.awardedAt === "string" ? obj.awardedAt : null,
  };
}

export function computeDailyGoalStatus(params: {
  date: string;
  goalMinutes: number;
  todayMinutes: number;
  awardedXpToday: number;
  claimedMinutesToday: number;
}): DailyGoalStatus {
  const goalMinutes = Math.max(0, Math.floor(Number(params.goalMinutes) || 0));
  const todayMinutes = Math.max(0, Math.floor(Number(params.todayMinutes) || 0));
  const goalXp = getDailyGoalXp(goalMinutes);
  const awardedXpToday = Math.max(0, Math.floor(Number(params.awardedXpToday) || 0));
  const claimedMinutesToday = Math.max(0, Math.floor(Number(params.claimedMinutesToday) || 0));
  const isGoalMet = goalMinutes > 0 && todayMinutes >= goalMinutes;
  const isRewardClaimed = goalMinutes > 0 && awardedXpToday >= goalXp;
  const remainingXpForGoal = goalMinutes > 0 ? Math.max(0, goalXp - awardedXpToday) : 0;

  return {
    date: params.date,
    goalMinutes,
    todayMinutes,
    goalXp,
    awardedXpToday,
    remainingXpForGoal,
    isGoalMet,
    isRewardClaimed,
    claimedMinutesToday,
  };
}
