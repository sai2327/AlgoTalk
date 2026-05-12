import { Types } from 'mongoose';
import { DailyFocus } from '../models/DailyFocus.js';
import { User } from '../models/User.js';

/* ── Defaults ────────────────────────────────────────────────────── */
const DEFAULT_BURNOUT_DAILY_THRESHOLD = 240; // minutes (4 hours)
const DEFAULT_BURNOUT_CONSECUTIVE_DAYS = 5;
const WINDOW_DAYS = 14;

/**
 * Optional per-user overrides stored in `User.preferences.burnoutThresholds`.
 * If the user has not configured any, we fall back to defaults. Additionally
 * when no user overrides exist we compute a **data-driven** threshold based on
 * the user's own recent average: 1.5× their trailing-14-day average (clamped
 * between 120–480 min) so light users get warned earlier and power users aren't
 * nagged every day.
 */
interface BurnoutThresholds {
  dailyMinutes: number;
  consecutiveDays: number;
}

export interface BurnoutStatus {
  burnout: boolean;
  consecutiveHighDays: number;
  totalMinutesLast7: number;
  averageDailyMinutesLast7: number;
  threshold: BurnoutThresholds;
  adaptive: boolean; // true when threshold was computed from user data
  recommendations: string[];
  daily: Array<{ date: string; minutes: number }>;
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export async function getBurnoutStatus(userId: string): Promise<BurnoutStatus> {
  const userObjId = new Types.ObjectId(userId);
  const since = new Date();
  since.setDate(since.getDate() - WINDOW_DAYS + 1);
  const sinceStr = ymd(since);

  const rows = await DailyFocus.find({ userId: userObjId, date: { $gte: sinceStr } })
    .select('date minutes')
    .sort({ date: 1 })
    .lean();

  const byDate = new Map(rows.map((r: any) => [r.date as string, r.minutes as number]));

  // Build a contiguous daily array covering the full window (gaps = 0).
  const daily: Array<{ date: string; minutes: number }> = [];
  for (let i = WINDOW_DAYS - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const k = ymd(d);
    daily.push({ date: k, minutes: byDate.get(k) ?? 0 });
  }

  // ── Resolve thresholds (user config → data-driven → default) ───
  const thresholds = await resolveThresholds(userId, daily);

  // Walk newest → oldest, count consecutive days where minutes ≥ threshold.
  let consecutive = 0;
  for (let i = daily.length - 1; i >= 0; i--) {
    if (daily[i].minutes >= thresholds.dailyMinutes) consecutive++;
    else break;
  }

  // Last 7 days totals
  const last7 = daily.slice(-7);
  const totalLast7 = last7.reduce((s, d) => s + d.minutes, 0);

  const burnout = consecutive >= thresholds.consecutiveDays;

  // Generate actionable recommendations based on burnout state
  const recommendations = buildRecommendations(burnout, consecutive, thresholds, totalLast7);

  return {
    burnout,
    consecutiveHighDays: consecutive,
    totalMinutesLast7: totalLast7,
    averageDailyMinutesLast7: Math.round(totalLast7 / 7),
    threshold: thresholds,
    adaptive: thresholds.dailyMinutes !== DEFAULT_BURNOUT_DAILY_THRESHOLD,
    recommendations,
    daily,
  };
}

/**
 * Resolve burnout thresholds for a user:
 * 1. If user has `preferences.burnoutThresholds`, use those.
 * 2. Otherwise compute a data-driven threshold at 1.5× their trailing average
 *    (clamped 120–480 min, min 3–7 consecutive days).
 * 3. Fall back to system defaults if no data available.
 */
async function resolveThresholds(
  userId: string,
  daily: Array<{ date: string; minutes: number }>
): Promise<BurnoutThresholds & { adaptive?: boolean }> {
  // Check user preferences for explicit overrides
  const user = await User.findById(userId).select('preferences').lean();
  const prefs = (user?.preferences as any)?.burnoutThresholds;
  if (prefs?.dailyMinutes && prefs?.consecutiveDays) {
    return {
      dailyMinutes: Math.max(60, Math.min(720, prefs.dailyMinutes)),
      consecutiveDays: Math.max(2, Math.min(14, prefs.consecutiveDays)),
    };
  }

  // Data-driven: use 1.5× the user's own trailing average
  const activeDays = daily.filter((d) => d.minutes > 0);
  if (activeDays.length >= 5) {
    const avg = activeDays.reduce((s, d) => s + d.minutes, 0) / activeDays.length;
    const adaptive = Math.round(avg * 1.5);
    return {
      dailyMinutes: Math.max(120, Math.min(480, adaptive)),
      consecutiveDays: adaptive > 300 ? 4 : DEFAULT_BURNOUT_CONSECUTIVE_DAYS,
    };
  }

  // System defaults
  return {
    dailyMinutes: DEFAULT_BURNOUT_DAILY_THRESHOLD,
    consecutiveDays: DEFAULT_BURNOUT_CONSECUTIVE_DAYS,
  };
}

function buildRecommendations(
  burnout: boolean,
  consecutiveHighDays: number,
  thresholds: BurnoutThresholds,
  totalLast7: number
): string[] {
  const recs: string[] = [];

  if (burnout) {
    recs.push('Take a rest day — sustained high-intensity study reduces retention.');
    recs.push('Consider switching to lighter review (flashcards, reading) instead of problem-solving.');
    recs.push('Try the Pomodoro technique with longer breaks to reduce cognitive fatigue.');
  } else if (consecutiveHighDays >= thresholds.consecutiveDays - 1) {
    recs.push('You\'re approaching burnout territory — plan a lighter day tomorrow.');
  }

  const avgDaily = totalLast7 / 7;
  if (avgDaily > thresholds.dailyMinutes * 0.8 && !burnout) {
    recs.push('Your weekly average is high — mix in some physical activity or social time.');
  }

  return recs;
}
