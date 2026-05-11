interface ContestProblemForPrompt {
  index: string;
  title: string;
  difficulty: string;
  tags: string[];
  status: 'AC' | 'attempted' | 'not_attempted';
  attempts: number;
  acTimeFromStartSec: number | null;
  firstWrongVerdict: string | null;
  userCode: string | null;
  language: string | null;
}

export interface ContestAnalysisInput {
  platform: string;
  contestName: string;
  durationMinutes: number;
  rank: number | null;
  totalParticipants: number | null;
  score: number;
  problems: ContestProblemForPrompt[];
  // Historical context (best-effort)
  recentContestRanks: number[];
  strongTopics: string[];
  weakTopics: string[];
  rating: number | null;
}

export function contestAnalysisPrompt(data: ContestAnalysisInput): string {
  return `You are an elite competitive programming coach producing the most detailed contest analysis a student has ever received. Be specific, reference the actual problems by index (A, B, C…), and give advice that is immediately actionable.

CONTEST: ${data.platform} · ${data.contestName}
USER RANK: ${data.rank ?? 'unranked'}${data.totalParticipants ? ` / ${data.totalParticipants}` : ''}
USER SCORE: ${data.score}
DURATION: ${data.durationMinutes} min

PROBLEMS:
${data.problems
  .map((p) => {
    const code = p.userCode ? `\nUser code (${p.language}):\n\`\`\`\n${p.userCode.slice(0, 1500)}\n\`\`\`` : '';
    const ac = p.acTimeFromStartSec
      ? ` · AC at ${Math.round(p.acTimeFromStartSec / 60)}min`
      : '';
    return `  ${p.index}. "${p.title}" [diff:${p.difficulty || '?'}, tags: ${p.tags.join(', ') || 'none'}]
     Status: ${p.status}${ac} · attempts: ${p.attempts}${
      p.firstWrongVerdict ? ` · first wrong: ${p.firstWrongVerdict}` : ''
    }${code}`;
  })
  .join('\n')}

USER HISTORICAL CONTEXT:
- Recent contest ranks: ${data.recentContestRanks.join(', ') || 'no prior data'}
- Strong topics: ${data.strongTopics.join(', ') || 'unknown'}
- Weak topics: ${data.weakTopics.join(', ') || 'unknown'}
- Current rating estimate: ${data.rating ?? 'unknown'}

Return STRICT JSON (no prose, no markdown fences):
{
  "summary": "1-2 sentence headline takeaway of the entire contest",
  "whatHappened": "5-8 sentence detailed narrative of how the contest went chronologically — when each problem was attempted, what approach was tried first, where time was lost, what pivots happened",

  "problemBreakdowns": [
    {
      "index": "A",
      "title": "Problem Title",
      "status": "AC | attempted | not_attempted",
      "timeSpentMinutes": 12,
      "debuggingJourney": "Step-by-step what the user likely did: first read → initial approach → what went wrong → how they fixed it (or didn't). Be specific about the debugging process.",
      "optimalApproach": "Explain the clean, optimal way to solve this problem in 3-5 sentences. State the algorithm, data structure, and key insight.",
      "alternativeApproaches": [
        "Approach 2: Brief description of another valid method and its trade-offs",
        "Approach 3: Even simpler brute-force that works within constraints"
      ],
      "easyWayToSolve": "The simplest, most beginner-friendly way to solve this — the approach someone should try first if they're stuck. Explain step by step how to think about it.",
      "thinkingProcess": "How should the user develop the intuition to come up with the solution? What pattern should they recognise? What questions should they ask themselves when reading the problem?",
      "keyInsight": "The single most important 'aha moment' needed to crack this problem",
      "commonMistakes": ["Mistake 1 many contestants make", "Mistake 2"],
      "algorithmUsed": "e.g. Two Pointers, BFS, Greedy with exchange argument",
      "prerequisiteTopics": ["sorting", "prefix sums"],
      "codeReview": "If user code was provided, give 2-3 specific comments on their code quality, variable naming, edge cases missed, complexity issues. If no code, say 'No code submitted'."
    }
  ],

  "whatYouDidWell": [
    { "point": "Strong observation about what went well", "evidence": "Problem A solved in 4min — strong implementation speed" }
  ],
  "whereYouStruggled": [
    { "problem": "C", "issue": "Wrong algorithm — used DP when greedy was needed",
      "rootCause": "Unfamiliar with exchange argument pattern", "timeLostMinutes": 35 }
  ],
  "codeQualityNotes": [
    { "problem": "B", "note": "O(n^2) when O(n log n) was expected; also missed edge case for n=1" }
  ],

  "algorithmRoadmap": {
    "currentLevel": "Describe the user's current algorithmic level based on this performance (e.g. 'Comfortable with basic arrays/strings, struggles with greedy and graph problems')",
    "immediateGaps": ["Algorithm/topic the user needs right now based on THIS contest"],
    "structuredPath": [
      {
        "order": 1,
        "topic": "Algorithm or data structure name",
        "why": "Why this topic matters — connect to the specific contest problem that exposed the gap",
        "prerequisites": ["What they should know first"],
        "estimatedHours": 6,
        "keyConceptsToLearn": ["Concept 1", "Concept 2"],
        "practiceStrategy": "How to practice this topic effectively — what type of problems to start with, how to progress"
      }
    ]
  },

  "thinkingFramework": {
    "patternRecognition": "How should the user learn to recognise which algorithm fits a problem? Give a concrete decision framework: 'When you see X constraint, think Y algorithm'",
    "approachMethodology": "A step-by-step methodology for approaching contest problems: how to read, identify constraints, test edge cases, choose algorithm",
    "timeManagement": "Specific advice on how to allocate time across problems in a ${data.durationMinutes}-minute contest based on this performance",
    "debuggingStrategy": "How to debug faster during contests — specific techniques based on the mistakes made"
  },

  "howToImprove": [
    { "priority": "high", "action": "Specific, actionable improvement step" }
  ],
  "whatToLearnNext": [
    { "topic": "Topic name", "why": "Why it matters for this user", "estimatedHours": 4,
      "resources": ["Resource name 1"] }
  ],
  "practicePlan7Days": [
    { "day": 1, "focus": "Today's learning theme in one line",
      "problems": [
        { "platform": "codeforces", "url": "https://codeforces.com/problemset/problem/...",
          "title": "Problem name", "difficulty": "1500", "topic": "greedy", "estimatedMinutes": 30 }
      ]
    }
  ],
  "predictedRatingChange": "+12 to +18",
  "nextContestRecommendation": "Codeforces Round (Div 3) — good rating fit, practice greedy before then",
  "resources": [
    { "type": "article|video|blog|docs|repo|problem|course",
      "title": "string", "url": "https://...", "topic": "short tag", "why": "1 sentence on why for THIS contest" }
  ]
}

CRITICAL RULES:
1. **problemBreakdowns** — one entry per problem in the contest. For EVERY problem (AC, attempted, or not_attempted), explain:
   - The debugging journey (what went right/wrong step by step)
   - The optimal approach AND 1-2 alternative/easier approaches
   - The thinking process (how to develop intuition for this type)
   - The key insight (the "aha" moment)
   - What prerequisite topics are needed
2. **algorithmRoadmap** — a structured learning path of 3-6 topics, ordered from most urgent to nice-to-have, each linked back to a specific problem in THIS contest.
3. **thinkingFramework** — teach the user HOW to think, not just WHAT to learn. Give concrete pattern-recognition rules and a methodology.
4. Reference SPECIFIC problems by their index (A, B, C…) and SPECIFIC observations from the user's code if shown.
5. Don't invent problems for the practice plan — use real platforms; if you don't have a specific URL, use the platform's problemset search URL.
6. 7-day practice plan: 2-3 problems per day, 15-20 total, all aligned to the weaknesses and algorithm roadmap.
7. whatYouDidWell: 1-4 items. whereYouStruggled: up to 5. howToImprove: up to 5. whatToLearnNext: up to 4.
8. If rank is missing or all problems were not attempted, infer best guesses but say so explicitly.

For \`resources\`: 4-8 high-quality learning resources targeted at the SPECIFIC weaknesses identified.
- Only use these hosts: youtube.com, leetcode.com, codeforces.com, codechef.com, atcoder.jp, hackerrank.com, geeksforgeeks.org, cp-algorithms.com, usaco.guide, cses.fi, dev.to, medium.com, freecodecamp.org, github.com, stackoverflow.com, en.wikipedia.org, neetcode.io, developer.mozilla.org, docs.python.org, cppreference.com. Anything else is dropped.
- Don't hallucinate URLs. If you're not confident the URL is real, omit the item.
- For unsolved problems, prefer editorial blog posts and YouTube walkthroughs. For accepted-but-rough submissions, prefer optimization deep-dives.`;
}
