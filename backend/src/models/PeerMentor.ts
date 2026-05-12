import { Schema, model, type InferSchemaType, type Model, Types } from 'mongoose';

/**
 * PeerMentor — tracks peer mentorship availability and matchings.
 *
 * Users can register as mentors for topics they're strong in, and request
 * mentorship for topics they're weak in. The system matches mentors to
 * mentees based on skill complementarity.
 */

const peerMentorSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },

    // Topics this user can mentor others on (strong areas)
    mentorTopics: {
      type: [String],
      default: [],
      validate: [(v: string[]) => v.length <= 20, 'Maximum 20 mentor topics'],
    },

    // Topics this user wants mentorship in (weak areas)
    seekingTopics: {
      type: [String],
      default: [],
      validate: [(v: string[]) => v.length <= 20, 'Maximum 20 seeking topics'],
    },

    // Difficulty levels the user is comfortable mentoring
    mentorDifficulty: {
      type: [String],
      enum: ['Beginner', 'Intermediate', 'Advanced'],
      default: ['Beginner', 'Intermediate'],
    },

    // Availability: hours per week for mentoring
    availableHoursPerWeek: { type: Number, default: 2, min: 0, max: 40 },

    // Whether the user is actively available for mentoring
    isActive: { type: Boolean, default: true, index: true },

    // Stats
    sessionsCompleted: { type: Number, default: 0 },
    averageRating: { type: Number, default: 0, min: 0, max: 5 },
    totalRatings: { type: Number, default: 0 },
  },
  { timestamps: true }
);

peerMentorSchema.index({ mentorTopics: 1, isActive: 1 });
peerMentorSchema.index({ seekingTopics: 1, isActive: 1 });
peerMentorSchema.index({ userId: 1 }, { unique: true });

export type PeerMentorDoc = InferSchemaType<typeof peerMentorSchema> & {
  _id: Types.ObjectId;
};

export const PeerMentor: Model<PeerMentorDoc> = model<PeerMentorDoc>(
  'PeerMentor',
  peerMentorSchema
);

/* ── Peer Mentorship Session ──────────────────────────────────────── */

const peerSessionSchema = new Schema(
  {
    mentorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    menteeId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    topic: { type: String, required: true },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'active', 'completed', 'cancelled'],
      default: 'pending',
      index: true,
    },
    scheduledAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    // Room ID for collaborative coding session (links to existing room system)
    roomId: { type: String, default: null },
    notes: { type: String, default: '', maxlength: 2000 },
    // Rating given by mentee after session
    rating: { type: Number, default: null, min: 1, max: 5 },
    feedback: { type: String, default: '', maxlength: 500 },
  },
  { timestamps: true }
);

peerSessionSchema.index({ mentorId: 1, status: 1 });
peerSessionSchema.index({ menteeId: 1, status: 1 });

export type PeerSessionDoc = InferSchemaType<typeof peerSessionSchema> & {
  _id: Types.ObjectId;
};

export const PeerSession: Model<PeerSessionDoc> = model<PeerSessionDoc>(
  'PeerSession',
  peerSessionSchema
);

export const peerMentorToJSON = (p: any) => ({
  id: String(p._id),
  userId: String(p.userId),
  mentorTopics: p.mentorTopics ?? [],
  seekingTopics: p.seekingTopics ?? [],
  mentorDifficulty: p.mentorDifficulty ?? [],
  availableHoursPerWeek: p.availableHoursPerWeek ?? 2,
  isActive: p.isActive ?? true,
  sessionsCompleted: p.sessionsCompleted ?? 0,
  averageRating: p.averageRating ?? 0,
  totalRatings: p.totalRatings ?? 0,
  createdAt: p.createdAt,
});

export const peerSessionToJSON = (s: any) => ({
  id: String(s._id),
  mentorId: String(s.mentorId),
  menteeId: String(s.menteeId),
  topic: s.topic,
  status: s.status,
  scheduledAt: s.scheduledAt,
  completedAt: s.completedAt,
  roomId: s.roomId,
  notes: s.notes,
  rating: s.rating,
  feedback: s.feedback,
  createdAt: s.createdAt,
});
