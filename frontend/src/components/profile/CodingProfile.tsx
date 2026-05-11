'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Award,
  BarChart3,
  Globe,
  Loader2,
  TrendingUp,
} from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/* ── Types ─────────────────────────────────────────────────────── */

interface PlatformStat {
  platform: string;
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

interface PlatformData {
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

/* ── Constants ─────────────────────────────────────────────────── */

const PLATFORM_META: Record<string, { name: string; icon: string; color: string; accent: string }> = {
  leetcode: { name: 'LeetCode', icon: '🟧', color: 'border-amber-500/40', accent: 'text-amber-300' },
  codeforces: { name: 'Codeforces', icon: '🔴', color: 'border-red-500/40', accent: 'text-red-300' },
  codechef: { name: 'CodeChef', icon: '🟫', color: 'border-amber-700/40', accent: 'text-amber-200' },
  hackerrank: { name: 'HackerRank', icon: '🟢', color: 'border-emerald-500/40', accent: 'text-emerald-300' },
  atcoder: { name: 'AtCoder', icon: '⚫', color: 'border-zinc-400/40', accent: 'text-zinc-300' },
  gfg: { name: 'GFG', icon: '🟩', color: 'border-green-600/40', accent: 'text-green-300' },
  hackerearth: { name: 'HackerEarth', icon: '🔵', color: 'border-cyan-500/40', accent: 'text-cyan-300' },
};

const LANG_LABEL: Record<string, string> = {
  python: 'Python', javascript: 'JavaScript', java: 'Java',
  cpp: 'C++', c: 'C', go: 'Go', rust: 'Rust', kotlin: 'Kotlin',
  typescript: 'TypeScript', ruby: 'Ruby', swift: 'Swift', php: 'PHP',
  scala: 'Scala', dart: 'Dart', sql: 'SQL', bash: 'Bash',
};

/* ── Main Component ────────────────────────────────────────────── */

export function CodingProfile({ username }: { username: string }) {
  const [data, setData] = useState<PlatformData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    api<PlatformData>(`/profile/${username}/platforms`, { auth: true })
      .then((r) => !cancelled && setData(r))
      .catch(() => {})
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [username]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-accent-violet" />
      </div>
    );
  }

  if (!data || data.platforms.length === 0) {
    return (
      <section className="glass p-8 text-center">
        <Globe className="mx-auto h-10 w-10 text-zinc-600" />
        <h3 className="mt-3 font-display text-lg font-semibold">No platforms connected</h3>
        <p className="mt-1 text-sm text-zinc-400">
          Connect coding platforms in{' '}
          <a href="/integrations" className="text-accent-violet hover:underline">
            Sync
          </a>{' '}
          to see comprehensive stats here.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Platform Cards Grid */}
      <section>
        <h3 className="mb-4 font-display text-lg font-semibold">Platform Stats</h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.platforms.map((p, i) => (
            <PlatformCard key={p.platform} stat={p} index={i} contestCount={data.contestsByPlatform[p.platform]} />
          ))}
        </div>
      </section>

      {/* Contest Rankings */}
      {data.platforms.some((p) => p.rating) && (
        <section className="glass p-6">
          <h3 className="mb-4 font-display text-lg font-semibold flex items-center gap-2">
            <Award className="h-5 w-5 text-accent-violet" />
            Contest Rankings
          </h3>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {data.platforms
              .filter((p) => p.rating)
              .map((p) => {
                const meta = PLATFORM_META[p.platform] ?? { name: p.platform, icon: '⚪', color: 'border-white/10', accent: 'text-zinc-300' };
                return (
                  <motion.div
                    key={p.platform}
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className={cn('glass text-center p-5 border-t-2', meta.color)}
                  >
                    <div className="text-xs uppercase tracking-wider text-zinc-500">{meta.name}</div>
                    <div className={cn('mt-2 font-display text-3xl font-bold tabular-nums', meta.accent)}>
                      {p.rating}
                    </div>
                    {p.rank && (
                      <div className="mt-1 text-xs text-zinc-400">{p.rank}</div>
                    )}
                    <div className="mt-1 text-[10px] text-zinc-500">@{p.handle}</div>
                  </motion.div>
                );
              })}
          </div>
        </section>
      )}

      {/* Problems Solved - Difficulty Distribution */}
      <section className="glass p-6">
        <h3 className="mb-4 font-display text-lg font-semibold flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-accent-emerald" />
          Problems Solved
        </h3>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Per-platform solved donut */}
          <div>
            <h4 className="mb-3 text-sm font-medium text-zinc-400">By Platform</h4>
            <div className="space-y-3">
              {data.platforms.map((p) => {
                const meta = PLATFORM_META[p.platform] ?? { name: p.platform, icon: '⚪', accent: 'text-zinc-300' };
                return (
                  <div key={p.platform} className="flex items-center gap-3">
                    <span className="w-5 text-center text-lg">{meta.icon}</span>
                    <span className="w-28 text-sm text-zinc-300">{meta.name}</span>
                    <div className="flex-1">
                      <div className="h-2.5 overflow-hidden rounded-full bg-white/5">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-accent-violet to-accent-cyan"
                          style={{
                            width: `${Math.min(100, (p.solvedCount / Math.max(data.totalSolved, 1)) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                    <span className="w-12 text-right font-mono text-sm font-semibold tabular-nums text-zinc-100">
                      {p.solvedCount}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Difficulty breakdown */}
          <div>
            <h4 className="mb-3 text-sm font-medium text-zinc-400">By Difficulty</h4>
            {(() => {
              const totals = { easy: 0, medium: 0, hard: 0 };
              for (const p of data.platforms) {
                totals.easy += p.difficulty.easy;
                totals.medium += p.difficulty.medium;
                totals.hard += p.difficulty.hard;
              }
              const total = totals.easy + totals.medium + totals.hard;
              return (
                <div className="flex items-center gap-6">
                  {/* Circular display */}
                  <div className="relative flex h-32 w-32 items-center justify-center">
                    <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                      <circle cx="50" cy="50" r="40" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="12" />
                      {total > 0 && (
                        <>
                          <circle
                            cx="50" cy="50" r="40" fill="none"
                            stroke="#6ee7b7" strokeWidth="12"
                            strokeDasharray={`${(totals.easy / total) * 251.3} 251.3`}
                            strokeLinecap="round"
                          />
                          <circle
                            cx="50" cy="50" r="40" fill="none"
                            stroke="#fbbf24" strokeWidth="12"
                            strokeDasharray={`${(totals.medium / total) * 251.3} 251.3`}
                            strokeDashoffset={`${-(totals.easy / total) * 251.3}`}
                            strokeLinecap="round"
                          />
                          <circle
                            cx="50" cy="50" r="40" fill="none"
                            stroke="#f87171" strokeWidth="12"
                            strokeDasharray={`${(totals.hard / total) * 251.3} 251.3`}
                            strokeDashoffset={`${-((totals.easy + totals.medium) / total) * 251.3}`}
                            strokeLinecap="round"
                          />
                        </>
                      )}
                    </svg>
                    <div className="absolute font-display text-2xl font-bold">{total}</div>
                  </div>
                  <div className="space-y-3">
                    <DiffRow color="bg-accent-emerald" label="Easy" count={totals.easy} />
                    <DiffRow color="bg-amber-400" label="Medium" count={totals.medium} />
                    <DiffRow color="bg-red-400" label="Hard" count={totals.hard} />
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </section>

      {/* DSA Topic Analysis */}
      {data.topTopics.length > 0 && (
        <section className="glass p-6">
          <h3 className="mb-4 font-display text-lg font-semibold flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-accent-cyan" />
            Topic Analysis
          </h3>
          <div className="space-y-2.5">
            {data.topTopics.map((t) => {
              const maxCount = data.topTopics[0].count;
              return (
                <div key={t.topic} className="flex items-center gap-3">
                  <span className="w-36 truncate text-sm text-zinc-300 capitalize">{t.topic}</span>
                  <div className="flex-1">
                    <div className="h-6 overflow-hidden rounded-md bg-white/5">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${(t.count / maxCount) * 100}%` }}
                        transition={{ delay: 0.1, duration: 0.6 }}
                        className="flex h-full items-center rounded-md bg-gradient-to-r from-accent-cyan/80 to-accent-violet/80 px-2"
                      >
                        <span className="text-xs font-semibold text-white">{t.count}</span>
                      </motion.div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Languages */}
      {data.byLanguage.length > 0 && (
        <section className="glass p-6">
          <h3 className="mb-4 font-display text-lg font-semibold">Languages</h3>
          <div className="flex flex-wrap gap-2">
            {data.byLanguage.slice(0, 10).map((l) => {
              const total = data.byLanguage.reduce((s, x) => s + x.count, 0);
              const pct = Math.round((l.count / total) * 100);
              return (
                <div
                  key={l.language}
                  className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
                >
                  <span className="text-sm font-medium text-zinc-200">
                    {LANG_LABEL[l.language] ?? l.language}
                  </span>
                  <span className="rounded-full bg-accent-violet/20 px-2 py-0.5 text-[10px] font-semibold text-accent-violet">
                    {pct}%
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

    </div>
  );
}

/* ── Sub-components ──────────────────────────────────────────── */

function PlatformCard({
  stat,
  index,
  contestCount,
}: {
  stat: PlatformStat;
  index: number;
  contestCount?: number;
}) {
  const meta = PLATFORM_META[stat.platform] ?? { name: stat.platform, icon: '⚪', color: 'border-white/10', accent: 'text-zinc-300' };
  const total = stat.difficulty.easy + stat.difficulty.medium + stat.difficulty.hard;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05 }}
      className={cn('glass overflow-hidden border-l-2 p-5', meta.color)}
    >
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <div className="text-2xl">{meta.icon}</div>
          <div>
            <div className="font-display text-base font-semibold">{meta.name}</div>
            <div className="text-[11px] text-zinc-500">@{stat.handle}</div>
          </div>
        </div>
        <div className="text-right">
          <div className={cn('font-display text-2xl font-bold tabular-nums', meta.accent)}>
            {stat.solvedCount.toLocaleString()}
          </div>
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">solved</div>
        </div>
      </div>

      {/* Rating + Rank */}
      {stat.rating && (
        <div className="mt-3 flex items-center gap-2">
          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-xs font-semibold tabular-nums">
            Rating: {stat.rating}
          </span>
          {stat.rank && (
            <span className="text-xs text-zinc-400">{stat.rank}</span>
          )}
        </div>
      )}

      {/* Difficulty Bar */}
      {total > 0 && (
        <div className="mt-3">
          <div className="flex items-center justify-between text-[10px] text-zinc-500">
            <span>Difficulty</span>
            <span className="font-mono tabular-nums">
              E:{stat.difficulty.easy} M:{stat.difficulty.medium} H:{stat.difficulty.hard}
            </span>
          </div>
          <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-white/5">
            <div className="bg-accent-emerald" style={{ width: `${(stat.difficulty.easy / total) * 100}%` }} />
            <div className="bg-amber-400" style={{ width: `${(stat.difficulty.medium / total) * 100}%` }} />
            <div className="bg-red-400" style={{ width: `${(stat.difficulty.hard / total) * 100}%` }} />
          </div>
        </div>
      )}

      {/* Stats footer */}
      <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/5 pt-3 text-center">
        <MiniStat label="Streak" value={stat.currentStreak > 0 ? `${stat.currentStreak}d` : '—'} />
        <MiniStat label="Submissions" value={stat.submissions.toLocaleString()} />
        <MiniStat label="Contests" value={contestCount ? String(contestCount) : '—'} />
      </div>

      {/* Top Topics */}
      {stat.topTopics.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1">
          {stat.topTopics.slice(0, 5).map((t) => (
            <span
              key={t.topic}
              className="rounded-full border border-white/5 bg-white/[0.03] px-2 py-0.5 text-[10px] text-zinc-400 capitalize"
            >
              {t.topic}
            </span>
          ))}
        </div>
      )}
    </motion.div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="font-mono text-sm font-semibold tabular-nums text-zinc-100">{value}</div>
      <div className="text-[9px] uppercase tracking-wider text-zinc-500">{label}</div>
    </div>
  );
}

function DiffRow({ color, label, count }: { color: string; label: string; count: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className={cn('h-3 w-3 rounded-sm', color)} />
      <span className="w-16 text-sm text-zinc-400">{label}</span>
      <span className="font-mono text-sm font-semibold tabular-nums text-zinc-100">{count}</span>
    </div>
  );
}
