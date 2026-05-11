/**
 * AI-powered goal generation — roadmap creation, problem matching, and
 * user-context building for personalized Gemini prompts.
 *
 * Extracted from goalService.ts for maintainability.
 */
import { Types } from 'mongoose';
import { Goal } from '../models/Goal.js';
import { Problem } from '../models/Problem.js';
import { Integration } from '../models/Integration.js';
import { ExtractedSubmission } from '../models/ExtractedSubmission.js';
import { ApiError } from '../utils/ApiError.js';
import { geminiJSON } from './gemini.js';
import {
  roadmapPrompt,
  type GeneratedRoadmap,
  type RoadmapInput,
} from '../prompts/learning.js';

/* ── Roadmap Cache ──────────────────────────────────────────────── */

const ROADMAP_CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours
const roadmapCache = new Map<string, { roadmap: GeneratedRoadmap; ts: number }>();

/* ── Public API ─────────────────────────────────────────────────── */

export async function previewRoadmap(input: RoadmapInput) {
  return generateRoadmap(input);
}

export async function generateRoadmap(input: RoadmapInput): Promise<GeneratedRoadmap> {
  const cacheKey = `${input.topic.trim().toLowerCase().replace(/\s+/g, ' ')}::${input.difficulty}`;

  // Check in-memory cache first
  const cached = roadmapCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < ROADMAP_CACHE_TTL) {
    return structuredClone(cached.roadmap);
  }

  // Check DB: reuse roadmap from another goal with the same topic+difficulty (created within 7 days)
  const recentGoal = await Goal.findOne({
    topic: { $regex: new RegExp(`^${input.topic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
    difficulty: input.difficulty,
    createdAt: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
  })
    .sort({ createdAt: -1 })
    .lean();

  if (recentGoal?.modules?.length) {
    const reused: GeneratedRoadmap = {
      name: recentGoal.name as string,
      icon: (recentGoal.icon as string) ?? '📚',
      description: (recentGoal.description as string) ?? '',
      estimatedHours: (recentGoal.estimatedHours as number) ?? 0,
      modules: (recentGoal.modules as any[]).map((m: any) => ({
        title: m.title,
        description: m.description,
        topics: m.topics ?? [],
        estimatedHours: m.estimatedHours ?? 2,
        difficulty: m.difficulty ?? 'Medium',
      })),
      rationale: (recentGoal.rationale as string) ?? 'Reused from a recent identical roadmap.',
    };
    roadmapCache.set(cacheKey, { roadmap: reused, ts: Date.now() });
    return structuredClone(reused);
  }

  const prompt = roadmapPrompt(input);
  const roadmap = await geminiJSON<GeneratedRoadmap>(prompt);

  if (!roadmap?.modules?.length) {
    throw ApiError.badRequest('AI returned an invalid roadmap — try a more specific topic');
  }
  if (roadmap.modules.length > 12) roadmap.modules = roadmap.modules.slice(0, 12);

  roadmapCache.set(cacheKey, { roadmap: structuredClone(roadmap), ts: Date.now() });
  return roadmap;
}

/* ── Problem Matching ───────────────────────────────────────────── */

/**
 * For each generated module, find matching problems from the Problem DB
 * based on the module's topic tags and difficulty. Returns an array of
 * slug arrays (one per module).
 */
export async function matchProblemsForModules(
  modules: Array<{ topics: string[]; difficulty: string }>
): Promise<string[][]> {
  const allTopics = [...new Set(modules.flatMap((m) => m.topics.map((t) => t.toLowerCase())))];
  if (allTopics.length === 0) return modules.map(() => []);

  const topicRegexes = allTopics.map((t) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  const matchingProblems = await Problem.find({ tags: { $in: topicRegexes } })
    .select('slug tags difficulty')
    .lean();

  if (matchingProblems.length === 0) return modules.map(() => []);

  const usedSlugs = new Set<string>();

  return modules.map((mod) => {
    const modTopics = new Set(mod.topics.map((t) => t.toLowerCase()));

    const scored = matchingProblems
      .filter((p) => !usedSlugs.has(p.slug))
      .map((p) => {
        const pTags = (p.tags as string[]).map((t) => t.toLowerCase());
        const overlap = pTags.filter((t) => modTopics.has(t)).length;
        const diffBonus = p.difficulty === mod.difficulty ? 1 : 0;
        return { slug: p.slug as string, score: overlap + diffBonus };
      })
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score);

    const selected = scored.slice(0, 4).map((s) => s.slug);
    selected.forEach((s) => usedSlugs.add(s));
    return selected;
  });
}

/* ── User Context ───────────────────────────────────────────────── */

/**
 * Build a context string from the user's platform integrations and submission
 * history. This is passed to Gemini to personalise the roadmap based on
 * weaknesses and strengths.
 */
export async function buildUserContext(userId: string): Promise<string | undefined> {
  try {
    const integrations = await Integration.find({ userId, isActive: true }).lean();
    if (integrations.length === 0) return undefined;

    const lines: string[] = ['Connected coding platforms:'];

    for (const integ of integrations) {
      const parts = [`- ${integ.platform}: handle "${integ.handle}"`];
      if (integ.rating) parts.push(`rating ${integ.rating}`);
      if (integ.rank) parts.push(`rank "${integ.rank}"`);
      if (integ.solvedCount) parts.push(`${integ.solvedCount} problems solved`);
      if (integ.submissionCount) parts.push(`${integ.submissionCount} total submissions`);
      lines.push(parts.join(', '));
    }

    // Aggregate topic-level stats from extracted submissions
    const topicStats = await ExtractedSubmission.aggregate([
      { $match: { userId: new Types.ObjectId(userId) } },
      { $unwind: '$topics' },
      { $group: {
        _id: '$topics',
        total: { $sum: 1 },
        accepted: { $sum: { $cond: [{ $eq: ['$status', 'accepted'] }, 1, 0] } },
      }},
      { $sort: { total: -1 } },
      { $limit: 15 },
    ]);

    if (topicStats.length > 0) {
      lines.push('\nTopic-wise performance (from submissions):');
      for (const t of topicStats) {
        const rate = t.total > 0 ? Math.round((t.accepted / t.total) * 100) : 0;
        lines.push(`- ${t._id}: ${t.accepted}/${t.total} accepted (${rate}%)`);
      }
      const weak = topicStats.filter((t) => t.total >= 3 && (t.accepted / t.total) < 0.5);
      if (weak.length > 0) {
        lines.push(`\nIdentified weak areas: ${weak.map((w) => w._id).join(', ')}`);
      }
      const strong = topicStats.filter((t) => t.total >= 5 && (t.accepted / t.total) >= 0.8);
      if (strong.length > 0) {
        lines.push(`Strong areas (can skip basics): ${strong.map((s) => s._id).join(', ')}`);
      }
    }

    // Difficulty distribution
    const diffStats = await ExtractedSubmission.aggregate([
      { $match: { userId: new Types.ObjectId(userId) } },
      { $group: {
        _id: '$difficulty',
        total: { $sum: 1 },
        accepted: { $sum: { $cond: [{ $eq: ['$status', 'accepted'] }, 1, 0] } },
      }},
      { $sort: { _id: 1 } },
    ]);

    if (diffStats.length > 0) {
      lines.push('\nDifficulty distribution:');
      for (const d of diffStats) {
        if (!d._id) continue;
        lines.push(`- ${d._id}: ${d.accepted}/${d.total} accepted`);
      }
    }

    return lines.join('\n');
  } catch {
    // Non-critical — fall back to un-personalized roadmap
    return undefined;
  }
}
