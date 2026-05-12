/**
 * Integration analytics — heatmaps, dashboards, submissions listing,
 * and extraction statistics.
 *
 * Extracted from integrationService.ts for maintainability.
 */
import { Types } from 'mongoose';
import {
  Integration,
  type Platform,
} from '../models/Integration.js';
import { ExtractedSubmission, extractedToJSON } from '../models/ExtractedSubmission.js';

/* ── Last Submission Per Platform ─────────────────────────────── */

export async function getLastSubmissionPerPlatform(userId: string) {
  const integrations = await Integration.find({ userId }).lean();
  if (integrations.length === 0) return [];

  const userObjId = new Types.ObjectId(userId);
  const rows = await ExtractedSubmission.aggregate([
    { $match: { userId: userObjId } },
    { $sort: { submittedAt: -1 } },
    {
      $group: {
        _id: '$platform',
        last: { $first: '$$ROOT' },
        totalCount: { $sum: 1 },
        acceptedCount: {
          $sum: { $cond: [{ $eq: ['$status', 'accepted'] }, 1, 0] },
        },
      },
    },
  ]);

  const lastByPlatform = new Map(rows.map((r: any) => [r._id, r]));

  return integrations.map((i: any) => {
    const row = lastByPlatform.get(i.platform);
    const last = row?.last;
    const daysSince = last
      ? Math.floor((Date.now() - new Date(last.submittedAt).getTime()) / 86_400_000)
      : null;
    return {
      platform: i.platform,
      handle: i.handle,
      displayName: i.displayName,
      avatarUrl: i.avatarUrl,
      rating: i.rating,
      rank: i.rank,
      isActive: i.isActive,
      lastSyncAt: i.lastSyncAt ? new Date(i.lastSyncAt).toISOString() : null,
      submissionCount: row?.totalCount ?? 0,
      acceptedCount: row?.acceptedCount ?? 0,
      solvedCount: i.solvedCount ?? 0,
      lastSubmission: last
        ? {
            problemId: last.problemId,
            problemTitle: last.problemTitle,
            problemUrl: last.problemUrl,
            status: last.status,
            difficulty: last.difficulty,
            language: last.language,
            submittedAt: new Date(last.submittedAt).toISOString(),
            daysSince,
          }
        : null,
    };
  });
}

/* ── Cross-Platform Heatmap ──────────────────────────────────── */

export async function getCrossPlatformHeatmap(
  userId: string,
  days = 365
): Promise<{
  days: Array<{
    date: string;
    total: number;
    accepted: number;
    byPlatform: Record<string, number>;
  }>;
  totalSubmissions: number;
  totalAccepted: number;
  activeDays: number;
  longestStreak: number;
  currentStreak: number;
}> {
  const userObjId = new Types.ObjectId(userId);
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (days - 1));

  const docs = await ExtractedSubmission.find({
    userId: userObjId,
    submittedAt: { $gte: since },
  })
    .select('platform status submittedAt count')
    .lean();

  const dayMap = new Map<
    string,
    { total: number; accepted: number; byPlatform: Record<string, number> }
  >();
  for (const d of docs) {
    const dt = new Date(d.submittedAt);
    const ymd = dt.toISOString().slice(0, 10);
    let entry = dayMap.get(ymd);
    if (!entry) {
      entry = { total: 0, accepted: 0, byPlatform: {} };
      dayMap.set(ymd, entry);
    }
    const n = typeof (d as any).count === 'number' && (d as any).count > 0
      ? (d as any).count
      : 1;
    entry.total += n;
    if (d.status === 'accepted') entry.accepted += n;
    entry.byPlatform[d.platform] = (entry.byPlatform[d.platform] ?? 0) + n;
  }

  // Include internal (in-platform) accepted submissions
  const { Submission } = await import('../models/Submission.js');
  const internal = await Submission.find({
    userId: userObjId,
    createdAt: { $gte: since },
  })
    .select('status createdAt')
    .lean();
  for (const s of internal) {
    const ymd = new Date((s as any).createdAt).toISOString().slice(0, 10);
    let entry = dayMap.get(ymd);
    if (!entry) {
      entry = { total: 0, accepted: 0, byPlatform: {} };
      dayMap.set(ymd, entry);
    }
    entry.total++;
    if (s.status === 'accepted') entry.accepted++;
    entry.byPlatform.learnhub = (entry.byPlatform.learnhub ?? 0) + 1;
  }

  // Streak math
  const todayYmd = new Date().toISOString().slice(0, 10);
  let currentStreak = 0;
  for (let i = 0; ; i++) {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - i);
    const ymd = d.toISOString().slice(0, 10);
    if (i === 0 && !dayMap.has(ymd)) continue;
    if (dayMap.has(ymd)) currentStreak++;
    else break;
    if (i > days) break;
  }

  // Longest streak
  const sortedDays = Array.from(dayMap.keys()).sort();
  let longestStreak = 0;
  let run = 0;
  let prev: Date | null = null;
  for (const ymd of sortedDays) {
    const d = new Date(`${ymd}T00:00:00Z`);
    if (prev && (d.getTime() - prev.getTime()) === 86_400_000) run++;
    else run = 1;
    if (run > longestStreak) longestStreak = run;
    prev = d;
  }

  let totalSubmissions = 0;
  let totalAccepted = 0;
  for (const v of dayMap.values()) {
    totalSubmissions += v.total;
    totalAccepted += v.accepted;
  }

  const out: Array<{
    date: string;
    total: number;
    accepted: number;
    byPlatform: Record<string, number>;
  }> = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(since);
    d.setUTCDate(d.getUTCDate() + i);
    const ymd = d.toISOString().slice(0, 10);
    const entry = dayMap.get(ymd) ?? { total: 0, accepted: 0, byPlatform: {} };
    out.push({ date: ymd, ...entry });
  }

  return {
    days: out,
    totalSubmissions,
    totalAccepted,
    activeDays: dayMap.size,
    longestStreak,
    currentStreak,
  };
  void todayYmd;
}

/* ── Submissions Listing ─────────────────────────────────────── */

export async function listSubmissions(
  userId: string,
  opts: { platform?: Platform; limit?: number; status?: string } = {}
) {
  const filter: Record<string, unknown> = { userId };
  if (opts.platform) filter.platform = opts.platform;
  if (opts.status) filter.status = opts.status;
  const limit = Math.min(500, Math.max(1, opts.limit ?? 100));
  const docs = await ExtractedSubmission.find(filter)
    .sort({ submittedAt: -1 })
    .limit(limit)
    .lean();
  return docs.map(extractedToJSON);
}

/* ── Platform Dashboard ──────────────────────────────────────── */

export interface PlatformDashboardEntry {
  platform: Platform;
  handle: string;
  isActive: boolean;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  lastSolvedAt: string | null;
  distinctSolved: number;
  submissions: number;
  difficulty: { easy: number; medium: number; hard: number; unknown: number };
  topTopics: Array<{ topic: string; count: number }>;
  recentRatings: Array<{ submittedAt: string; rating: number; problemId: string }>;
  currentStreakDays: number;
}

export async function getPlatformDashboard(userId: string): Promise<PlatformDashboardEntry[]> {
  const integrations = await Integration.find({ userId }).lean();
  if (integrations.length === 0) return [];

  const docs = await ExtractedSubmission.find({ userId })
    .select('platform status difficulty topics submittedAt problemId rating')
    .lean();

  const byPlatform = new Map<string, typeof docs>();
  for (const d of docs) {
    const arr = byPlatform.get(d.platform) ?? [];
    arr.push(d);
    byPlatform.set(d.platform, arr);
  }

  const out: PlatformDashboardEntry[] = [];
  for (const integ of integrations as any[]) {
    const platform = integ.platform as Platform;
    const list = byPlatform.get(platform) ?? [];
    const distinctAccepted = new Set<string>();
    const difficulty = { easy: 0, medium: 0, hard: 0, unknown: 0 };
    const topicAccepted = new Map<string, number>();
    let lastSolvedAt: Date | null = null;
    const recentRatings: Array<{ submittedAt: string; rating: number; problemId: string }> = [];
    let submissions = 0;

    for (const d of list as any[]) {
      const n = typeof d.count === 'number' && d.count > 0 ? d.count : 1;
      submissions += n;
      if (d.status === 'accepted') {
        if (!distinctAccepted.has(d.problemId)) {
          distinctAccepted.add(d.problemId);
          const key = (d.difficulty as 'easy' | 'medium' | 'hard' | 'unknown') ?? 'unknown';
          difficulty[key] += 1;
        }
        const t = new Date(d.submittedAt);
        if (!lastSolvedAt || t > lastSolvedAt) lastSolvedAt = t;
        for (const tp of d.topics ?? []) {
          topicAccepted.set(tp, (topicAccepted.get(tp) ?? 0) + 1);
        }
        if (typeof d.rating === 'number') {
          recentRatings.push({
            submittedAt: t.toISOString(),
            rating: d.rating,
            problemId: d.problemId,
          });
        }
      }
    }

    // Compute current streak
    const acceptedDays = new Set<string>();
    for (const d of list as any[]) {
      if (d.status !== 'accepted') continue;
      const t = new Date(d.submittedAt);
      acceptedDays.add(
        `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(
          t.getUTCDate()
        ).padStart(2, '0')}`
      );
    }
    let streak = 0;
    const cursor = new Date();
    while (true) {
      const ymd = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}-${String(
        cursor.getUTCDate()
      ).padStart(2, '0')}`;
      if (acceptedDays.has(ymd)) {
        streak += 1;
        cursor.setUTCDate(cursor.getUTCDate() - 1);
      } else {
        break;
      }
      if (streak > 366) break;
    }

    out.push({
      platform,
      handle: integ.handle,
      isActive: !!integ.isActive,
      lastSyncAt: integ.lastSyncAt ? new Date(integ.lastSyncAt).toISOString() : null,
      lastSyncStatus: integ.lastSyncStatus ?? null,
      lastSolvedAt: lastSolvedAt ? lastSolvedAt.toISOString() : null,
      distinctSolved: distinctAccepted.size,
      submissions,
      difficulty,
      topTopics: Array.from(topicAccepted.entries())
        .map(([topic, count]) => ({ topic, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5),
      recentRatings: recentRatings.sort((a, b) => (a.submittedAt < b.submittedAt ? 1 : -1)).slice(0, 50),
      currentStreakDays: streak,
    });
  }
  return out.sort((a, b) => b.distinctSolved - a.distinctSolved);
}

/* ── Extraction Stats ────────────────────────────────────────── */

export interface ExtractionStats {
  byPlatform: Record<string, { submissions: number; accepted: number; distinctSolved: number }>;
  topTopics: Array<{ topic: string; count: number }>;
  byLanguage: Array<{ language: string; count: number }>;
  total: number;
}

export async function getExtractionStats(userId: string): Promise<ExtractionStats> {
  const docs = await ExtractedSubmission.find({ userId })
    .select('platform status topics language problemId count')
    .lean();

  const byPlatform: ExtractionStats['byPlatform'] = {};
  const distinctByPlatform = new Map<string, Set<string>>();
  const topicCount = new Map<string, number>();
  const langCount = new Map<string, number>();

  for (const d of docs) {
    if (!byPlatform[d.platform]) {
      byPlatform[d.platform] = { submissions: 0, accepted: 0, distinctSolved: 0 };
      distinctByPlatform.set(d.platform, new Set());
    }
    const n = typeof (d as any).count === 'number' && (d as any).count > 0
      ? (d as any).count
      : 1;
    byPlatform[d.platform].submissions += n;
    if (d.status === 'accepted') {
      byPlatform[d.platform].accepted += n;
      distinctByPlatform.get(d.platform)!.add(d.problemId);
    }
    for (const t of d.topics ?? []) {
      topicCount.set(t, (topicCount.get(t) ?? 0) + 1);
    }
    if (d.language) langCount.set(d.language, (langCount.get(d.language) ?? 0) + 1);
  }

  for (const [p, set] of distinctByPlatform) {
    byPlatform[p].distinctSolved = set.size;
  }

  return {
    byPlatform,
    topTopics: Array.from(topicCount.entries())
      .map(([topic, count]) => ({ topic, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12),
    byLanguage: Array.from(langCount.entries())
      .map(([language, count]) => ({ language, count }))
      .sort((a, b) => b.count - a.count),
    total: docs.length,
  };
}
