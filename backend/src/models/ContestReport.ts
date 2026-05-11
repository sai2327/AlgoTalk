import { Schema, model, type InferSchemaType, type Model, Types } from 'mongoose';

const practiceProblemSchema = new Schema(
  {
    platform: String,
    url: String,
    title: String,
    difficulty: String,
    topic: String,
    estimatedMinutes: Number,
  },
  { _id: false }
);

const practiceDaySchema = new Schema(
  {
    day: { type: Number, required: true },
    focus: { type: String, default: '' },
    problems: { type: [practiceProblemSchema], default: [] },
  },
  { _id: false }
);

const resourceSchema = new Schema(
  {
    type: {
      type: String,
      enum: ['article', 'video', 'blog', 'docs', 'repo', 'problem', 'course'],
      required: true,
    },
    title: { type: String, required: true, maxlength: 300 },
    url: { type: String, required: true, maxlength: 500 },
    topic: { type: String, default: '', maxlength: 80 },
    why: { type: String, default: '', maxlength: 240 },
  },
  { _id: false }
);

const problemBreakdownSchema = new Schema(
  {
    index: { type: String, required: true },
    title: { type: String, default: '' },
    status: { type: String, default: 'not_attempted' },
    timeSpentMinutes: { type: Number, default: 0 },
    debuggingJourney: { type: String, default: '' },
    optimalApproach: { type: String, default: '' },
    alternativeApproaches: { type: [String], default: [] },
    easyWayToSolve: { type: String, default: '' },
    thinkingProcess: { type: String, default: '' },
    keyInsight: { type: String, default: '' },
    commonMistakes: { type: [String], default: [] },
    algorithmUsed: { type: String, default: '' },
    prerequisiteTopics: { type: [String], default: [] },
    codeReview: { type: String, default: '' },
  },
  { _id: false }
);

const roadmapStepSchema = new Schema(
  {
    order: { type: Number, required: true },
    topic: { type: String, required: true },
    why: { type: String, default: '' },
    prerequisites: { type: [String], default: [] },
    estimatedHours: { type: Number, default: 4 },
    keyConceptsToLearn: { type: [String], default: [] },
    practiceStrategy: { type: String, default: '' },
  },
  { _id: false }
);

const algorithmRoadmapSchema = new Schema(
  {
    currentLevel: { type: String, default: '' },
    immediateGaps: { type: [String], default: [] },
    structuredPath: { type: [roadmapStepSchema], default: [] },
  },
  { _id: false }
);

const thinkingFrameworkSchema = new Schema(
  {
    patternRecognition: { type: String, default: '' },
    approachMethodology: { type: String, default: '' },
    timeManagement: { type: String, default: '' },
    debuggingStrategy: { type: String, default: '' },
  },
  { _id: false }
);

const contestReportSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    contestId: { type: Schema.Types.ObjectId, ref: 'Contest', required: true, index: true },
    userContestId: { type: Schema.Types.ObjectId, ref: 'UserContest', required: true, index: true },

    summary: { type: String, default: '' },
    whatHappened: { type: String, default: '' },
    whatYouDidWell: {
      type: [{ point: String, evidence: String }],
      default: [],
    },
    whereYouStruggled: {
      type: [{ problem: String, issue: String, rootCause: String, timeLostMinutes: Number }],
      default: [],
    },
    codeQualityNotes: {
      type: [{ problem: String, note: String }],
      default: [],
    },
    howToImprove: {
      type: [{ priority: String, action: String }],
      default: [],
    },
    whatToLearnNext: {
      type: [{ topic: String, why: String, estimatedHours: Number, resources: [String] }],
      default: [],
    },
    practicePlan7Days: { type: [practiceDaySchema], default: [] },
    predictedRatingChange: { type: String, default: '' },
    nextContestRecommendation: { type: String, default: '' },
    resources: { type: [resourceSchema], default: [] },

    // Deep analysis fields
    problemBreakdowns: { type: [problemBreakdownSchema], default: [] },
    algorithmRoadmap: { type: algorithmRoadmapSchema, default: () => ({}) },
    thinkingFramework: { type: thinkingFrameworkSchema, default: () => ({}) },

    generatedBy: { type: String, default: 'gemini-2.5-flash' },
  },
  { timestamps: true }
);

contestReportSchema.index({ userId: 1, contestId: 1 }, { unique: true });

export type ContestReportDoc = InferSchemaType<typeof contestReportSchema> & {
  _id: Types.ObjectId;
};
export const ContestReport: Model<ContestReportDoc> = model<ContestReportDoc>(
  'ContestReport',
  contestReportSchema
);

export const contestReportToJSON = (r: any) => ({
  id: String(r._id),
  contestId: String(r.contestId),
  summary: r.summary,
  whatHappened: r.whatHappened,
  whatYouDidWell: r.whatYouDidWell ?? [],
  whereYouStruggled: r.whereYouStruggled ?? [],
  codeQualityNotes: r.codeQualityNotes ?? [],
  howToImprove: r.howToImprove ?? [],
  whatToLearnNext: r.whatToLearnNext ?? [],
  practicePlan7Days: (r.practicePlan7Days ?? []).map((d: any) => ({
    day: d.day,
    focus: d.focus ?? '',
    problems: d.problems ?? [],
  })),
  predictedRatingChange: r.predictedRatingChange,
  nextContestRecommendation: r.nextContestRecommendation,
  resources: (r.resources ?? []).map((res: any) => ({
    type: res.type,
    title: res.title,
    url: res.url,
    topic: res.topic ?? '',
    why: res.why ?? '',
  })),
  problemBreakdowns: (r.problemBreakdowns ?? []).map((pb: any) => ({
    index: pb.index,
    title: pb.title ?? '',
    status: pb.status ?? 'not_attempted',
    timeSpentMinutes: pb.timeSpentMinutes ?? 0,
    debuggingJourney: pb.debuggingJourney ?? '',
    optimalApproach: pb.optimalApproach ?? '',
    alternativeApproaches: pb.alternativeApproaches ?? [],
    easyWayToSolve: pb.easyWayToSolve ?? '',
    thinkingProcess: pb.thinkingProcess ?? '',
    keyInsight: pb.keyInsight ?? '',
    commonMistakes: pb.commonMistakes ?? [],
    algorithmUsed: pb.algorithmUsed ?? '',
    prerequisiteTopics: pb.prerequisiteTopics ?? [],
    codeReview: pb.codeReview ?? '',
  })),
  algorithmRoadmap: r.algorithmRoadmap
    ? {
        currentLevel: r.algorithmRoadmap.currentLevel ?? '',
        immediateGaps: r.algorithmRoadmap.immediateGaps ?? [],
        structuredPath: (r.algorithmRoadmap.structuredPath ?? []).map((s: any) => ({
          order: s.order,
          topic: s.topic,
          why: s.why ?? '',
          prerequisites: s.prerequisites ?? [],
          estimatedHours: s.estimatedHours ?? 4,
          keyConceptsToLearn: s.keyConceptsToLearn ?? [],
          practiceStrategy: s.practiceStrategy ?? '',
        })),
      }
    : null,
  thinkingFramework: r.thinkingFramework
    ? {
        patternRecognition: r.thinkingFramework.patternRecognition ?? '',
        approachMethodology: r.thinkingFramework.approachMethodology ?? '',
        timeManagement: r.thinkingFramework.timeManagement ?? '',
        debuggingStrategy: r.thinkingFramework.debuggingStrategy ?? '',
      }
    : null,
  generatedBy: r.generatedBy,
  createdAt: r.createdAt,
});
