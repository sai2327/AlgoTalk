/**
 * Public platform statistics for a user profile.
 * Returns platform-level data (ratings, solved counts, topics, contests)
 * that can be viewed by anyone on the profile page — Codolio-style.
 */
import { Types } from 'mongoose';
import { User } from '../models/User.js';
import { Integration, type Platform } from '../models/Integration.js';
import { ExtractedSubmission } from '../models/ExtractedSubmission.js';
import { ApiError } from '../utils/ApiError.js';

export interface PlatformStat {
  platform: Platform;
  handle: string;
  rating: number | null;
  rank: string;
  solvedCount: number;
  submissions: number;
  difficulty: { easy: number; medium: number; hard: number; unknown: number };
  topTopics: Array<{ topic: string; count: number }>;
  recentRatings: Array<{ date: string; rating: number }>;
  currentStreak: number;
}

export interface PublicPlatformData {
  totalSolved: number;
  totalSubmissions: number;
  totalActiveDays: number;
  currentStreak: number;
  maxStreak: number;
  totalContests: number;
  contestsByPlatform: Record<string, number>;
  platforms: PlatformStat[];
  topTopics: Array<{ topic: string; count: number }>;
  byLanguage: Array<{ language: string; count: number }>;
  heatmap: Array<{ date: string; count: number }>;
}

export async function getPublicPlatformStats(username: string): Promise<PublicPlatformData> {
  const user = await User.findOne({ username }).select('_id').lean();
  if (!user) throw ApiError.notFound('User not found');
  const userId = String(user._id);
  const userObjId = new Types.ObjectId(userId);

  const integrations = await Integration.find({ userId, isActive: true }).lean();
  if (integrations.length === 0) {
    return {
      totalSolved: 0,
      totalSubmissions: 0,
      totalActiveDays: 0,
      currentStreak: 0,
      maxStreak: 0,
      totalContests: 0,
      contestsByPlatform: {},
      platforms: [],
      topTopics: [],
      byLanguage: [],
      heatmap: [],
    };
  }

  // Fetch all extracted submissions
  const docs = await ExtractedSubmission.find({ userId: userObjId })
    .select('platform status difficulty topics language submittedAt problemId rating count')
    .lean();

  // Group by platform
  const byPlatform = new Map<string, typeof docs>();
  for (const d of docs) {
    const arr = byPlatform.get(d.platform) ?? [];
    arr.push(d);
    byPlatform.set(d.platform, arr);
  }

  // Build per-platform stats
  const platformStats: PlatformStat[] = [];
  const globalTopics = new Map<string, number>();
  const globalLangs = new Map<string, number>();
  const daySet = new Set<string>();
  const dayCount = new Map<string, number>();
  let totalSolved = 0;
  let totalSubmissions = 0;

  for (const integ of integrations as any[]) {
    const platform = integ.platform as Platform;
    const list = byPlatform.get(platform) ?? [];
    const distinctAccepted = new Set<string>();
    const difficulty = { easy: 0, medium: 0, hard: 0, unknown: 0 };
    const topicCounts = new Map<string, number>();
    const recentRatings: Array<{ date: string; rating: number }> = [];
    let submissions = 0;

    for (const d of list as any[]) {
      const n = typeof d.count === 'number' && d.count > 0 ? d.count : 1;
      submissions += n;
      totalSubmissions += n;

      const ymd = new Date(d.submittedAt).toISOString().slice(0, 10);
      daySet.add(ymd);
      dayCount.set(ymd, (dayCount.get(ymd) ?? 0) + n);

      if (d.language) globalLangs.set(d.language, (globalLangs.get(d.language) ?? 0) + 1);

      if (d.status === 'accepted') {
        if (!distinctAccepted.has(d.problemId)) {
          distinctAccepted.add(d.problemId);
          const key = (d.difficulty as 'easy' | 'medium' | 'hard') ?? 'unknown';
          if (key in difficulty) difficulty[key as keyof typeof difficulty] += 1;
          else difficulty.unknown += 1;
        }
        for (const t of d.topics ?? []) {
          topicCounts.set(t, (topicCounts.get(t) ?? 0) + 1);
          globalTopics.set(t, (globalTopics.get(t) ?? 0) + 1);
        }
        if (typeof d.rating === 'number') {
          recentRatings.push({ date: new Date(d.submittedAt).toISOString(), rating: d.rating });
        }
      }
    }

    // Platform streak
    const acceptedDays = new Set<string>();
    for (const d of list as any[]) {
      if (d.status !== 'accepted') continue;
      acceptedDays.add(new Date(d.submittedAt).toISOString().slice(0, 10));
    }
    let streak = 0;
    const cursor = new Date();
    for (let i = 0; i < 400; i++) {
      const ymd = cursor.toISOString().slice(0, 10);
      if (i === 0 && !acceptedDays.has(ymd)) { cursor.setUTCDate(cursor.getUTCDate() - 1); continue; }
      if (acceptedDays.has(ymd)) { streak++; cursor.setUTCDate(cursor.getUTCDate() - 1); }
      else break;
    }

    const solved = Math.max(distinctAccepted.size, integ.solvedCount ?? 0);
    totalSolved += solved;

    platformStats.push({
      platform,
      handle: integ.handle,
      rating: integ.rating ?? null,
      rank: integ.rank ?? '',
      solvedCount: solved,
      submissions,
      difficulty,
      topTopics: Array.from(topicCounts.entries())
        .map(([topic, count]) => ({ topic, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10),
      recentRatings: recentRatings.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30),
      currentStreak: streak,
    });
  }

  // Global streaks
  const sortedDays = Array.from(daySet).sort();
  let currentStreak = 0;
  const today = new Date();
  for (let i = 0; i < 400; i++) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - i);
    const ymd = d.toISOString().slice(0, 10);
    if (i === 0 && !daySet.has(ymd)) continue;
    if (daySet.has(ymd)) currentStreak++;
    else break;
  }

  let maxStreak = 0;
  let run = 0;
  let prev: Date | null = null;
  for (const ymd of sortedDays) {
    const d = new Date(`${ymd}T00:00:00Z`);
    if (prev && d.getTime() - prev.getTime() === 86_400_000) run++;
    else run = 1;
    if (run > maxStreak) maxStreak = run;
    prev = d;
  }

  // Heatmap (last 365 days)
  const heatmap: Array<{ date: string; count: number }> = [];
  const heatStart = new Date();
  heatStart.setUTCDate(heatStart.getUTCDate() - 364);
  for (let i = 0; i < 365; i++) {
    const d = new Date(heatStart);
    d.setUTCDate(d.getUTCDate() + i);
    const ymd = d.toISOString().slice(0, 10);
    heatmap.push({ date: ymd, count: dayCount.get(ymd) ?? 0 });
  }

  // Contest count from integration.extra or estimate from contest-rated submissions
  const contestsByPlatform: Record<string, number> = {};
  for (const integ of integrations as any[]) {
    const ct = integ.extra?.contestCount ?? integ.extra?.contests ?? 0;
    if (ct > 0) contestsByPlatform[integ.platform] = ct;
  }
  const totalContests = Object.values(contestsByPlatform).reduce((s, n) => s + n, 0);

  return {
    totalSolved,
    totalSubmissions,
    totalActiveDays: daySet.size,
    currentStreak,
    maxStreak,
    totalContests,
    contestsByPlatform,
    platforms: platformStats.sort((a, b) => b.solvedCount - a.solvedCount),
    topTopics: Array.from(globalTopics.entries())
      .map(([topic, count]) => ({ topic, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 15),
    byLanguage: Array.from(globalLangs.entries())
      .map(([language, count]) => ({ language, count }))
      .sort((a, b) => b.count - a.count),
    heatmap,
  };
}
