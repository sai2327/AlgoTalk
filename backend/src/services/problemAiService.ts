import { Types } from 'mongoose';
import { Problem } from '../models/Problem.js';
import { Submission } from '../models/Submission.js';
import { ApiError } from '../utils/ApiError.js';
import { geminiJSON, proModel } from './gemini.js';
import {
  hintPrompt,
  explainProblemPrompt,
  explainCodePrompt,
  optimizePrompt,
} from '../prompts/problem.js';
import {
  buildUpsolvedFeedbackPrompt,
  type UpsolvedFeedbackResponse,
} from '../prompts/upsolvedFeedback.js';
import { computeOverview } from './analyzerService.js';

/* ── AI Dependency Reduction ──────────────────────────────────────
 * Progressive hint system that gates AI assistance based on user effort:
 * - Level 1 (gentle nudge): available after ≥1 submission attempt
 * - Level 2 (approach hint): available after ≥2 attempts
 * - Level 3 (detailed hint): available after ≥3 attempts
 * - Full explanation/optimize: available after ≥2 attempts
 * This ensures users ATTEMPT problems themselves before leaning on AI.
 * ─────────────────────────────────────────────────────────────────── */

const MIN_ATTEMPTS_FOR_HINT = 1;
const MIN_ATTEMPTS_FOR_EXPLAIN = 2;
const MIN_ATTEMPTS_FOR_OPTIMIZE = 2;

/** In-memory progressive hint level tracker: userId:slug → highest level used */
const hintLevelTracker = new Map<string, number>();

async function loadProblem(slug: string) {
  const p = await Problem.findOne({ slug }).lean();
  if (!p) throw ApiError.notFound('Problem not found');
  return p;
}

const ctxFromProblem = (p: any) => ({
  title: p.title,
  description: p.description,
  difficulty: p.difficulty,
  tags: p.tags ?? [],
});

export async function generateHint(slug: string, code?: string, userId?: string) {
  const p = await loadProblem(slug);

  // AI dependency reduction: require submission attempts before granting hints
  const attemptCount = userId ? await countAttempts(userId, p._id) : 0;
  if (userId && attemptCount < MIN_ATTEMPTS_FOR_HINT) {
    throw ApiError.badRequest(
      `Submit at least ${MIN_ATTEMPTS_FOR_HINT} attempt${MIN_ATTEMPTS_FOR_HINT > 1 ? 's' : ''} before requesting AI hints. Try solving it yourself first!`
    );
  }

  // Progressive hint levels: each hint request escalates
  const key = userId ? `${userId}:${slug}` : slug;
  const currentLevel = hintLevelTracker.get(key) ?? 0;
  const nextLevel = Math.min(currentLevel + 1, 3);
  hintLevelTracker.set(key, nextLevel);

  const levelPrefix = nextLevel === 1
    ? 'Give a very gentle nudge — mention the general category of algorithm or data structure without naming the specific approach. Do NOT reveal the solution strategy.'
    : nextLevel === 2
    ? 'Describe the general approach and which data structure/algorithm family to consider, but do NOT provide pseudocode or implementation details.'
    : 'Provide a detailed hint including the approach and key steps, but still do NOT write the complete solution code.';

  const enhancedPrompt = `${levelPrefix}\n\nHint level: ${nextLevel}/3 (progressive)\n\n`;
  const out = await geminiJSON<{ hint: string; level: number }>(
    hintPrompt(ctxFromProblem(p), code, enhancedPrompt)
  );
  return { ...out, level: nextLevel, maxLevel: 3, attemptsUsed: attemptCount };
}

export async function generateExplanation(slug: string, userId?: string) {
  const p = await loadProblem(slug);

  // AI dependency reduction: require attempts before full explanation
  if (userId) {
    const attemptCount = await countAttempts(userId, p._id);
    if (attemptCount < MIN_ATTEMPTS_FOR_EXPLAIN) {
      throw ApiError.badRequest(
        `Submit at least ${MIN_ATTEMPTS_FOR_EXPLAIN} attempts before requesting a full explanation. This helps you build problem-solving skills independently.`
      );
    }
  }

  const out = await geminiJSON<{ explanation: string }>(explainProblemPrompt(ctxFromProblem(p)));
  return out;
}

export async function generateCodeExplanation(slug: string, code: string, language: string, userId?: string) {
  const p = await loadProblem(slug);

  if (userId) {
    const attemptCount = await countAttempts(userId, p._id);
    if (attemptCount < MIN_ATTEMPTS_FOR_EXPLAIN) {
      throw ApiError.badRequest(
        `Submit at least ${MIN_ATTEMPTS_FOR_EXPLAIN} attempts before requesting code explanations.`
      );
    }
  }

  const out = await geminiJSON<{ explanation: string }>(
    explainCodePrompt(ctxFromProblem(p), code, language)
  );
  return out;
}

export async function generateOptimization(slug: string, code: string, language: string, userId?: string) {
  const p = await loadProblem(slug);

  if (userId) {
    const attemptCount = await countAttempts(userId, p._id);
    if (attemptCount < MIN_ATTEMPTS_FOR_OPTIMIZE) {
      throw ApiError.badRequest(
        `Submit at least ${MIN_ATTEMPTS_FOR_OPTIMIZE} attempts before requesting AI optimization. Try optimizing your solution yourself first.`
      );
    }
  }

  const out = await geminiJSON<{
    currentComplexity: { time: string; space: string };
    targetComplexity: { time: string; space: string };
    suggestions: string[];
    optimizedCode: string;
  }>(optimizePrompt(ctxFromProblem(p), code, language), { model: proModel() });
  return out;
}

/** Count how many submission attempts a user has made for a problem */
async function countAttempts(userId: string, problemId: any): Promise<number> {
  return Submission.countDocuments({
    userId: new Types.ObjectId(userId),
    problemId,
  });
}

/**
 * Structured 7-section "upsolve" feedback (see prompts/upsolvedFeedback.ts).
 * Pulled together from the user's last failing submission unless the caller
 * provides their own code (e.g. from the editor before they hit submit).
 */
export async function generateUpsolvedFeedback(
  userId: string,
  slug: string,
  opts: { code?: string; language?: string } = {}
): Promise<UpsolvedFeedbackResponse> {
  const p = await loadProblem(slug);

  let code = opts.code;
  let language = opts.language ?? 'python';
  let attemptCount = 0;
  let failureSummary = 'User chose to upsolve before/without submitting';

  if (!code) {
    const last = await Submission.find({
      userId: new Types.ObjectId(userId),
      problemId: p._id,
    })
      .sort({ createdAt: -1 })
      .limit(20)
      .select('code language status passedCount totalCount stderrSnippet failedTestSnippet createdAt')
      .lean();
    if (last.length === 0) {
      throw ApiError.badRequest(
        'No prior submissions for this problem. Submit at least once or pass code in the request.'
      );
    }
    attemptCount = last.length;
    const lastFailing = last.find((s) => s.status !== 'accepted') ?? last[0];
    code = lastFailing.code;
    language = lastFailing.language;
    failureSummary =
      lastFailing.status === 'accepted'
        ? `Eventually accepted after ${attemptCount} attempts — the user wants a deeper review`
        : `Last verdict: ${lastFailing.status} (${lastFailing.passedCount}/${lastFailing.totalCount} cases passed)` +
          (lastFailing.failedTestSnippet ? ` · failing input: ${lastFailing.failedTestSnippet.slice(0, 200)}` : '') +
          (lastFailing.stderrSnippet ? ` · stderr: ${lastFailing.stderrSnippet.slice(0, 200)}` : '');
  }

  const overview = await computeOverview(userId).catch(() => null);
  const weakTopics =
    overview?.topicMastery
      .filter((t) => t.attempted >= 2 && t.mastery < 50)
      .map((t) => t.topic)
      .slice(0, 5) ?? [];
  const recentAccepted = await Submission.find({
    userId: new Types.ObjectId(userId),
    status: 'accepted',
  })
    .sort({ createdAt: -1 })
    .limit(8)
    .populate({ path: 'problemId', select: 'title slug' })
    .lean();
  const recentSolved = recentAccepted
    .map((s: any) => s.problemId?.title)
    .filter(Boolean)
    .slice(0, 8);

  const out = await geminiJSON<UpsolvedFeedbackResponse>(
    buildUpsolvedFeedbackPrompt({
      problemTitle: p.title,
      problemSlug: p.slug,
      problemDescription: p.description,
      difficulty: p.difficulty,
      tags: p.tags ?? [],
      userCode: code!,
      userLanguage: language,
      failureSummary,
      attemptCount,
      userLevel: inferLevel(overview?.totals.distinctSolved ?? 0),
      weakTopics,
      recentSolved,
    }),
    { model: proModel() }
  );
  return out;
}

function inferLevel(solved: number): string {
  if (solved >= 500) return 'Master';
  if (solved >= 200) return 'Advanced';
  if (solved >= 50) return 'Intermediate';
  return 'Beginner';
}
