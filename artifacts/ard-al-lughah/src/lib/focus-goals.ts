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

export const DAILY_GOAL_TIERS: readonly DailyGoalTier[] = [
  { minutes: 0, label: 'لا يوجد هدف', unit: 'اختياري', xp: 0, recommendedTimer: 25, description: 'وضع حر بدون مكافأة هدف يومي' },
  { minutes: 10, label: 'خفيف', unit: 'دقيقة', xp: 20, recommendedTimer: 15, description: 'بداية يومية سريعة' },
  { minutes: 20, label: 'متوازن', unit: 'دقيقة', xp: 45, recommendedTimer: 25, description: 'توازن ممتاز (+5 بونص)' },
  { minutes: 30, label: 'جاد', unit: 'دقيقة', xp: 75, recommendedTimer: 25, description: 'التزام دراسي جاد' },
  { minutes: 45, label: 'قوي', unit: 'دقيقة', xp: 120, recommendedTimer: 45, description: 'تركيز وإنجاز قوي' },
  { minutes: 60, label: 'استثنائي', unit: 'دقيقة', xp: 175, recommendedTimer: 45, description: 'قمة الانضباط اليومي' },
];

export const FOCUS_TIMER_TIERS: readonly FocusTimerTier[] = [
  { minutes: 15, label: 'جلسة سريعة', xp: 30, bonusLabel: 'تركيز سريع' },
  { minutes: 25, label: 'بومودورو قياسية', xp: 55, bonusLabel: '+5 بونص تركيز' },
  { minutes: 45, label: 'تركيز عميق', xp: 110, bonusLabel: '+20 بونص عمق' },
];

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

export function getNextDailyGoalUpgrade(dailyGoalMinutes: number, awardedXpToday: number): {
  tier: DailyGoalTier;
  incrementalXp: number;
} | null {
  const current = Math.max(0, Math.floor(Number(dailyGoalMinutes) || 0));
  const awarded = Math.max(0, Math.floor(Number(awardedXpToday) || 0));
  const next = DAILY_GOAL_TIERS.find((t) => t.minutes > current && t.xp > awarded);
  if (!next) return null;
  return {
    tier: next,
    incrementalXp: Math.max(0, next.xp - awarded),
  };
}

export function getCairoDayIndex(date = new Date()): number {
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo',
    weekday: 'short',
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
