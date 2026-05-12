import { Goal } from '../models/Goal.js';
import { LearningContent } from '../models/LearningContent.js';
import { logger } from '../config/logger.js';
import { emitNotification } from './notificationService.js';
import { getBurnoutStatus } from './burnoutService.js';

/**
 * Smart Goal Adaptation (MASTER_PROMPT Module 3.13).
 *
 * Runs daily and performs TWO kinds of adaptation:
 *
 * 1. **Deadline extension** — if the user is behind schedule (slack < -0.3),
 *    extend the deadline to bring slack back to -0.1. Capped at one extension
 *    per goal per 7 days.
 *
 * 2. **Difficulty adjustment** — analyses quiz performance across modules:
 *    - If last 2+ quizzes scored < 50%, downgrade upcoming module difficulty
 *      (Hard → Medium, Medium → Easy).
 *    - If last 3+ quizzes scored ≥ 90%, upgrade upcoming module difficulty
 *      (Easy → Medium, Medium → Hard).
 *    - On burnout detection, pause goals automatically and notify the user.
 */

const SLACK_BEHIND_THRESHOLD = -0.3;
const SLACK_TARGET = -0.1; // post-extension slack
const MIN_EXTENSION_DAYS = 3;
const MAX_EXTENSION_DAYS = 21;
const COOLDOWN_DAYS = 7;

const DIFFICULTY_DOWNGRADE_THRESHOLD = 50; // % — below this triggers downgrade
const DIFFICULTY_UPGRADE_THRESHOLD = 90;   // % — above this triggers upgrade
const MIN_QUIZZES_FOR_DOWNGRADE = 2;
const MIN_QUIZZES_FOR_UPGRADE = 3;

const DIFFICULTY_ORDER: Record<string, number> = { Easy: 0, Medium: 1, Hard: 2 };
const DIFFICULTY_LABELS = ['Easy', 'Medium', 'Hard'] as const;

let lastRunAt = 0;

export async function runGoalAdaptation(): Promise<{
  examined: number;
  adapted: number;
  difficultyAdjusted: number;
  burnoutPaused: number;
}> {
  const now = Date.now();
  // Hard rate-limit: don't re-evaluate more than once every 12h even if the
  // scheduler calls us more frequently (the scheduler nominally runs daily).
  if (now - lastRunAt < 12 * 60 * 60 * 1000) {
    return { examined: 0, adapted: 0, difficultyAdjusted: 0, burnoutPaused: 0 };
  }
  lastRunAt = now;

  const goals = await Goal.find({ status: 'active' }).select(
    'userId name startDate deadline progress lastAdaptedAt modules difficulty'
  );
  let adapted = 0;
  let difficultyAdjusted = 0;
  let burnoutPaused = 0;

  // Group goals by user for burnout check (avoid redundant DB lookups)
  const goalsByUser = new Map<string, typeof goals>();
  for (const g of goals) {
    const uid = String(g.userId);
    if (!goalsByUser.has(uid)) goalsByUser.set(uid, []);
    goalsByUser.get(uid)!.push(g);
  }

  for (const [userId, userGoals] of goalsByUser) {
    // ── Burnout check: auto-pause ALL active goals if user is burned out ──
    try {
      const burnout = await getBurnoutStatus(userId);
      if (burnout.burnout) {
        for (const g of userGoals) {
          g.status = 'paused' as any;
          (g as any).isFocus = false;
          await g.save();
          burnoutPaused++;

          void emitNotification({
            userId,
            type: 'goal_module_completed',
            title: `⚠️ Goal paused: ${g.name}`,
            message: `We detected ${burnout.consecutiveHighDays} consecutive high-intensity days. Your goals are paused — resume when you're recharged. ${burnout.recommendations[0] ?? ''}`,
            icon: '⚠️',
            link: `/goals/${String(g._id)}`,
            priority: 'high',
            metadata: { goalId: String(g._id), reason: 'burnout_auto_pause' },
          }).catch(() => undefined);
        }
        continue; // Skip deadline/difficulty adaptation for burned out users
      }
    } catch {
      // Non-critical — continue with adaptation
    }

    for (const g of userGoals) {
      // ── Deadline extension ───────────────────────────────────
      if (g.startDate && g.deadline) {
        const start = new Date(g.startDate).getTime();
        const end = new Date(g.deadline).getTime();
        if (end > start && end > now) {
          const timePct = (now - start) / (end - start);
          const progressFrac = (g.progress ?? 0) / 100;
          const slack = progressFrac - timePct;

          if (slack < SLACK_BEHIND_THRESHOLD) {
            const lastAdapted = (g as any).lastAdaptedAt
              ? new Date((g as any).lastAdaptedAt).getTime()
              : 0;
            if (now - lastAdapted >= COOLDOWN_DAYS * 24 * 60 * 60 * 1000) {
              const denom = progressFrac - SLACK_TARGET;
              if (denom > 0) {
                let proposedEnd = start + (now - start) / denom;
                const minEnd = end + MIN_EXTENSION_DAYS * 24 * 60 * 60 * 1000;
                const maxEnd = end + MAX_EXTENSION_DAYS * 24 * 60 * 60 * 1000;
                proposedEnd = Math.max(minEnd, Math.min(maxEnd, proposedEnd));

                const addedDays = Math.round((proposedEnd - end) / (24 * 60 * 60 * 1000));
                g.deadline = new Date(proposedEnd) as any;
                (g as any).lastAdaptedAt = new Date();
                await g.save();
                adapted++;

                void emitNotification({
                  userId,
                  type: 'goal_module_completed',
                  title: `📅 Deadline auto-extended: ${g.name}`,
                  message: `You were behind schedule — deadline pushed ${addedDays} day${addedDays === 1 ? '' : 's'}. Drag it back on the dashboard if you prefer the original date.`,
                  icon: '📅',
                  link: `/goals/${String(g._id)}`,
                  priority: 'low',
                  metadata: { goalId: String(g._id), addedDays, oldDeadline: new Date(end).toISOString() },
                }).catch(() => undefined);
              }
            }
          }
        }
      }

      // ── Difficulty adaptation based on quiz scores ───────────
      try {
        const adjusted = await adaptModuleDifficulty(userId, g);
        if (adjusted) difficultyAdjusted++;
      } catch {
        // Non-critical
      }
    }
  }

  if (goals.length > 0) {
    logger.info(
      { examined: goals.length, adapted, difficultyAdjusted, burnoutPaused },
      'goal adaptation tick'
    );
  }
  return { examined: goals.length, adapted, difficultyAdjusted, burnoutPaused };
}

/**
 * Analyze quiz performance for completed modules in a goal and adjust
 * difficulty of upcoming (not_started) modules accordingly.
 */
async function adaptModuleDifficulty(userId: string, goal: any): Promise<boolean> {
  const modules = goal.modules ?? [];
  const completedModuleIds = modules
    .filter((m: any) => m.status === 'completed' && m.quizScore != null)
    .map((m: any) => m.moduleId);

  if (completedModuleIds.length < MIN_QUIZZES_FOR_DOWNGRADE) return false;

  // Fetch quiz scores for completed modules
  const contents = await LearningContent.find({
    userId,
    goalId: String(goal._id),
    moduleId: { $in: completedModuleIds },
  })
    .select('moduleId bestPercentage')
    .lean();

  if (contents.length < MIN_QUIZZES_FOR_DOWNGRADE) return false;

  // Sort by most recent (by matching module order)
  const moduleOrder = new Map<string, number>(modules.map((m: any, i: number) => [m.moduleId as string, i]));
  contents.sort((a, b) => (moduleOrder.get(String(b.moduleId)) ?? 0) - (moduleOrder.get(String(a.moduleId)) ?? 0));

  const recentScores = contents.slice(0, Math.max(MIN_QUIZZES_FOR_DOWNGRADE, MIN_QUIZZES_FOR_UPGRADE));

  // Check for downgrade: last N scores all below threshold
  const needsDowngrade =
    recentScores.length >= MIN_QUIZZES_FOR_DOWNGRADE &&
    recentScores.slice(0, MIN_QUIZZES_FOR_DOWNGRADE).every((c) => (c.bestPercentage ?? 0) < DIFFICULTY_DOWNGRADE_THRESHOLD);

  // Check for upgrade: last N scores all above threshold
  const needsUpgrade =
    recentScores.length >= MIN_QUIZZES_FOR_UPGRADE &&
    recentScores.slice(0, MIN_QUIZZES_FOR_UPGRADE).every((c) => (c.bestPercentage ?? 0) >= DIFFICULTY_UPGRADE_THRESHOLD);

  if (!needsDowngrade && !needsUpgrade) return false;

  // Apply to upcoming not_started modules
  let changed = false;
  for (const mod of modules) {
    if (mod.status !== 'not_started') continue;
    const currentLevel = DIFFICULTY_ORDER[mod.difficulty] ?? 1;

    if (needsDowngrade && currentLevel > 0) {
      mod.difficulty = DIFFICULTY_LABELS[currentLevel - 1];
      changed = true;
    } else if (needsUpgrade && currentLevel < 2) {
      mod.difficulty = DIFFICULTY_LABELS[currentLevel + 1];
      changed = true;
    }
  }

  if (changed) {
    await goal.save();
    const direction = needsDowngrade ? 'lowered' : 'raised';
    void emitNotification({
      userId,
      type: 'goal_module_completed',
      title: `🎚️ Difficulty ${direction}: ${goal.name}`,
      message: needsDowngrade
        ? 'Recent quiz scores were below 50% — upcoming modules have been made easier so you can build stronger foundations.'
        : 'Excellent quiz scores (90%+)! Upcoming modules have been made harder to keep you challenged.',
      icon: needsDowngrade ? '📉' : '📈',
      link: `/goals/${String(goal._id)}`,
      priority: 'medium',
      metadata: { goalId: String(goal._id), direction, trigger: 'quiz_performance' },
    }).catch(() => undefined);
  }

  return changed;
}
