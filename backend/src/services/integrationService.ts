import { Types } from 'mongoose';
import {
  Integration,
  integrationToJSON,
  PLATFORM_LABELS,
  type Platform,
} from '../models/Integration.js';
import { ExtractedSubmission, extractedToJSON } from '../models/ExtractedSubmission.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../config/logger.js';
import { invalidateAnalyzerCache } from './analyzerService.js';
import {
  fetchLeetCodeProfile,
  fetchLeetCodeRecentSubmissions,
} from '../extractors/leetcode.js';
import {
  fetchCodeforcesProfile,
  fetchCodeforcesSubmissions,
} from '../extractors/codeforces.js';
import {
  fetchCodeChefProfile,
  fetchCodeChefRecent,
} from '../extractors/codechef.js';
import {
  fetchHackerRankProfile,
  fetchHackerRankRecent,
} from '../extractors/hackerrank.js';
import {
  fetchAtCoderProfile,
  fetchAtCoderSubmissions,
} from '../extractors/atcoder.js';
import { fetchGfgProfile, fetchGfgRecent } from '../extractors/gfg.js';
import {
  fetchHackerEarthProfile,
  fetchHackerEarthRecent,
} from '../extractors/hackerearth.js';
import { emitNotification } from './notificationService.js';

const SYNC_COOLDOWN_MS = 5 * 60 * 1000; // 1 manual sync per platform every 5 minutes per user

export async function listIntegrations(userId: string) {
  const docs = await Integration.find({ userId }).sort({ createdAt: 1 }).lean();
  return docs.map(integrationToJSON);
}

export async function connect(
  userId: string,
  platform: Platform,
  handle: string
) {
  const trimmed = handle.trim();
  if (!trimmed) throw ApiError.badRequest('Handle is required');

  // Verify the handle exists by fetching profile (errors if user not found)
  const profile = await fetchProfile(platform, trimmed);

  const now = new Date();

  // Upsert integration (one per platform per user) and immediately do an initial sync
  const integration = await Integration.findOneAndUpdate(
    { userId, platform },
    {
      $set: {
        handle: profile.handle,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
        rating: profile.rating,
        rank: profile.rank,
        extra: profile.extra ?? {},
        isActive: true,
      },
      $setOnInsert: { userId, platform, syncCount: 0, submissionCount: 0 },
    },
    { upsert: true, new: true }
  );

  // Initial sync — wrap in try so connect still succeeds if sync fails (we'll surface the error)
  try {
    const result = await runSync(integration._id, platform, profile.handle, userId);
    integration.lastSyncAt = now;
    integration.lastSyncStatus = 'ok';
    integration.lastSyncError = '';
    integration.syncCount = (integration.syncCount ?? 0) + 1;
    integration.submissionCount = result.totalAfterSync;
    integration.solvedCount = result.solvedCount;
    await integration.save();
  } catch (err) {
    integration.lastSyncStatus = 'failed';
    integration.lastSyncError = (err as Error).message ?? 'sync failed';
    await integration.save();
  }

  return integrationToJSON(integration.toObject());
}

export async function disconnect(userId: string, platform: Platform) {
  const integration = await Integration.findOne({ userId, platform });
  if (!integration) throw ApiError.notFound('Integration not found');
  await ExtractedSubmission.deleteMany({ integrationId: integration._id });
  await Integration.deleteOne({ _id: integration._id });
}

export async function manualSync(userId: string, platform: Platform) {
  const integration = await Integration.findOne({ userId, platform });
  if (!integration) throw ApiError.notFound('Integration not found');

  if (integration.lastSyncAt) {
    const elapsed = Date.now() - new Date(integration.lastSyncAt).getTime();
    if (elapsed < SYNC_COOLDOWN_MS) {
      const wait = Math.ceil((SYNC_COOLDOWN_MS - elapsed) / 1000);
      throw ApiError.tooMany(
        `Synced recently — wait ${wait}s before syncing this platform again`
      );
    }
  }

  try {
    const result = await runSync(integration._id, platform, integration.handle, userId);
    integration.lastSyncAt = new Date();
    integration.lastSyncStatus = 'ok';
    integration.lastSyncError = '';
    integration.syncCount = (integration.syncCount ?? 0) + 1;
    integration.submissionCount = result.totalAfterSync;
    integration.solvedCount = result.solvedCount;
    await integration.save();

    // Notify only when there's actually something new
    if (result.inserted > 0) {
      void emitNotification({
        userId,
        type: 'sync_complete',
        title: `${platformDisplayName(platform)} sync — +${result.inserted} new`,
        message: `${result.totalAfterSync} submissions cached for @${integration.handle}`,
        icon: '🌐',
        link: `/integrations`,
        priority: 'low',
        metadata: { platform, handle: integration.handle, newSubmissions: result.inserted },
      });
    }

    return {
      integration: integrationToJSON(integration.toObject()),
      newSubmissions: result.inserted,
      total: result.totalAfterSync,
      solvedCount: result.solvedCount,
    };
  } catch (err) {
    integration.lastSyncAt = new Date();
    integration.lastSyncStatus = 'failed';
    integration.lastSyncError = (err as Error).message ?? 'sync failed';
    await integration.save();
    void emitNotification({
      userId,
      type: 'sync_failed',
      title: `${platformDisplayName(platform)} sync failed`,
      message: integration.lastSyncError.slice(0, 200),
      icon: '⚠️',
      link: `/integrations`,
      priority: 'high',
      metadata: { platform, handle: integration.handle },
    });
    throw err;
  }
}

function platformDisplayName(p: Platform): string {
  return PLATFORM_LABELS[p] ?? p;
}

async function runSync(
  integrationId: Types.ObjectId,
  platform: Platform,
  handle: string,
  userId: string
): Promise<{ inserted: number; totalAfterSync: number; solvedCount: number }> {
  const submissions = await fetchSubmissions(platform, handle);
  if (submissions.length === 0) {
    const total = await ExtractedSubmission.countDocuments({ integrationId });
    const solvedCount = await computeSolvedCount(integrationId, platform, handle);
    return { inserted: 0, totalAfterSync: total, solvedCount };
  }

  // Bulk upsert by (userId, platform, externalId)
  const userObjId = new Types.ObjectId(userId);
  const ops = submissions.map((s) => ({
    updateOne: {
      filter: { userId: userObjId, platform, externalId: s.externalId },
      update: {
        $set: {
          userId: userObjId,
          integrationId,
          platform,
          externalId: s.externalId,
          problemId: s.problemId,
          problemTitle: s.problemTitle,
          problemUrl: s.problemUrl,
          topics: s.topics,
          difficulty: s.difficulty,
          rating: 'rating' in s ? (s as any).rating : null,
          status: s.status,
          language: s.language,
          submittedAt: s.submittedAt,
          // Per-day aggregate rows (e.g. LeetCode calendar fallback) carry a
          // submission count > 1; default to 1 for normal per-problem rows.
          count: typeof (s as any).count === 'number' ? (s as any).count : 1,
        },
      },
      upsert: true,
    },
  }));

  let inserted = 0;
  try {
    const result = await ExtractedSubmission.bulkWrite(ops as any, { ordered: false });
    inserted = result.upsertedCount ?? 0;
  } catch (err) {
    logger.error({ err, platform, handle }, 'bulk upsert failed');
    throw new ApiError(500, 'Failed to persist extracted submissions');
  }

  if (inserted > 0) invalidateAnalyzerCache(userId);

  const total = await ExtractedSubmission.countDocuments({ integrationId });
  const solvedCount = await computeSolvedCount(integrationId, platform, handle);
  return { inserted, totalAfterSync: total, solvedCount };
}

/**
 * Authoritative count of distinct *solved* problems for an integration.
 *
 * Why two paths:
 *   - Codeforces / CodeChef / AtCoder / HackerEarth expose their full
 *     submission history publicly, so the local cache (count of unique
 *     problemId where status='accepted') is exact and we trust it.
 *   - LeetCode / GFG / HackerRank gate per-problem enumeration behind login
 *     (LC) or have a partial public surface (HR/GFG). Their *profile pages*
 *     however expose the headline "X problems solved" number — we treat that
 *     as the source of truth and use the local distinct count only as a
 *     lower-bound fallback if the profile read failed.
 *
 * Both are computed and we keep the larger — so an integration that has a
 * full local cache AND a profile total will never report less than either.
 */
async function computeSolvedCount(
  integrationId: Types.ObjectId,
  platform: Platform,
  handle: string
): Promise<number> {
  // Local: distinct accepted problemIds in the cache. Aggregation runs in Mongo
  // so we don't pull thousands of docs into Node just to count.
  const localAgg = await ExtractedSubmission.aggregate<{ _id: null; n: number }>([
    { $match: { integrationId, status: 'accepted' } },
    { $group: { _id: '$problemId' } },
    { $count: 'n' },
  ]);
  const localDistinct = localAgg[0]?.n ?? 0;

  // Profile-reported total (best-effort; failures fall through to local).
  let profileTotal = 0;
  try {
    profileTotal = await fetchProfileSolvedTotal(platform, handle);
  } catch (err) {
    logger.debug(
      { err: (err as Error).message, platform, handle },
      'profile-total fetch failed; falling back to local distinct count',
    );
  }

  return Math.max(localDistinct, profileTotal);
}

async function fetchProfileSolvedTotal(platform: Platform, handle: string): Promise<number> {
  switch (platform) {
    case 'leetcode': {
      // `acSubmissionNum.All` (totalSolved) is the headline number on the LC
      // profile — authoritative even when recentAcSubmissionList is hidden.
      const p = await fetchLeetCodeProfile(handle);
      return p.totalSolved ?? 0;
    }
    case 'gfg': {
      // GFG's Next.js JSON exposes total_problems_solved directly.
      const p = await fetchGfgProfile(handle);
      return p.totalSolved ?? 0;
    }
    case 'hackerrank': {
      // HR doesn't expose a single "solved" total — sum per-track solved
      // counts from the scores endpoint (already fetched on profile read).
      const p = await fetchHackerRankProfile(handle);
      return (p.scores ?? []).reduce(
        (sum, s) => sum + (typeof s.solvedCount === 'number' ? s.solvedCount : 0),
        0,
      );
    }
    case 'hackerearth': {
      const p = await fetchHackerEarthProfile(handle);
      return p.totalSolved ?? 0;
    }
    // For platforms with full enumerable history, the local distinct count IS
    // the authoritative number — return 0 so Math.max picks local.
    case 'codeforces':
    case 'codechef':
    case 'atcoder':
    default:
      return 0;
  }
}

async function fetchProfile(platform: Platform, handle: string) {
  switch (platform) {
    case 'leetcode': {
      const p = await fetchLeetCodeProfile(handle);
      return {
        handle: p.username,
        displayName: p.realName || p.username,
        avatarUrl: p.avatar,
        rating: p.ranking,
        rank: p.ranking ? `Rank #${p.ranking.toLocaleString()}` : '',
        extra: {
          byDifficulty: p.byDifficulty,
          totalSolved: p.totalSolved,
          tagCounts: p.tagCounts,
          activeYears: p.activeYears,
          streak: p.streak,
          totalActiveDays: p.totalActiveDays,
        },
      };
    }
    case 'codeforces': {
      const p = await fetchCodeforcesProfile(handle);
      return {
        handle: p.handle,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        rating: p.rating,
        rank: p.rank,
        extra: { maxRating: p.maxRating },
      };
    }
    case 'codechef': {
      const p = await fetchCodeChefProfile(handle);
      return {
        handle: p.handle,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        rating: p.rating,
        rank: p.rank || p.stars,
        extra: {
          maxRating: p.maxRating,
          stars: p.stars,
          countryRank: p.countryRank,
          globalRank: p.globalRank,
        },
      };
    }
    case 'hackerrank': {
      const p = await fetchHackerRankProfile(handle);
      return {
        handle: p.handle,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        rating: p.rating,
        rank: p.rank,
        extra: {
          totalStars: p.totalStars,
          badges: p.badges,
          scores: p.scores,
          certificationCount: p.certificationCount,
          certifications: p.certifications,
        },
      };
    }
    case 'atcoder': {
      const p = await fetchAtCoderProfile(handle);
      return {
        handle: p.handle,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        rating: p.rating,
        rank: p.rank,
        extra: {},
      };
    }
    case 'gfg': {
      const p = await fetchGfgProfile(handle);
      return {
        handle: p.handle,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        rating: p.rating,
        rank: p.rank,
        extra: { totalSolved: p.totalSolved },
      };
    }
    case 'hackerearth': {
      const p = await fetchHackerEarthProfile(handle);
      return {
        handle: p.handle,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        rating: p.rating,
        rank: p.rank,
        extra: { totalSolved: p.totalSolved },
      };
    }
    default: {
      const _exhaustive: never = platform;
      throw ApiError.badRequest(`Unsupported platform: ${_exhaustive}`);
    }
  }
}

async function fetchSubmissions(platform: Platform, handle: string) {
  switch (platform) {
    case 'leetcode':
      // The recent-AC list caps at 15 entries; the calendar fallback returns
      // every active day. Either way the per-call limit isn't the bottleneck.
      return fetchLeetCodeRecentSubmissions(handle, 50);
    case 'codeforces':
      // CF API permits ~10k entries per call; we page internally in 1000s and
      // early-stop on a short page. 50000 covers anyone alive — only the very
      // top of the rating curve has more than that, and the loop terminates
      // long before the cap for everyone else.
      return fetchCodeforcesSubmissions(handle, 50000);
    case 'codechef':
      // 1000 pages × ~10 rows each. CodeChef self-reports `max_page` and the
      // loop early-stops there, so this is a high safety ceiling rather than
      // an actual fetch volume — typical users finish in 10–30 pages.
      return fetchCodeChefRecent(handle, 1000);
    case 'hackerrank':
      // 5000 paginated via offset; HR deprecated the deep submission feed
      // for many handles, so the loop usually terminates well before the cap.
      // Per-track scores + badges still populate via fetchProfile regardless.
      return fetchHackerRankRecent(handle, 5000);
    case 'atcoder':
      // AtCoder via Kenkoooo returns one row per submission. 50k beats the
      // deepest known competitive-programmer histories.
      return fetchAtCoderSubmissions(handle, 50000);
    case 'gfg':
      return fetchGfgRecent(handle);
    case 'hackerearth':
      return fetchHackerEarthRecent(handle);
    default: {
      const _exhaustive: never = platform;
      throw ApiError.badRequest(`Unsupported platform: ${_exhaustive}`);
    }
  }
}

/**
 * One row per connected platform showing the most recent submission. Drives
 * the "what's the latest pulse on each site?" widget on the recommendations
 * page — distinct from `listIntegrations` (which only knows when we last
 * *synced* the account, not when the user last *did* anything).
 */
// Re-export analytics functions so existing imports keep working
export {
  getLastSubmissionPerPlatform,
  getCrossPlatformHeatmap,
  listSubmissions,
  getPlatformDashboard,
  getExtractionStats,
  type PlatformDashboardEntry,
  type ExtractionStats,
} from './integrationAnalytics.js';

