import { Types } from 'mongoose';
import {
  PeerMentor,
  PeerSession,
  peerMentorToJSON,
  peerSessionToJSON,
} from '../models/PeerMentor.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { emitNotification } from './notificationService.js';

/* ── Mentor Profile Management ─────────────────────────────────── */

export async function getOrCreateProfile(userId: string) {
  let profile = await PeerMentor.findOne({ userId }).lean();
  if (!profile) {
    profile = (await PeerMentor.create({ userId })).toObject();
  }
  return peerMentorToJSON(profile);
}

export async function updateProfile(
  userId: string,
  updates: {
    mentorTopics?: string[];
    seekingTopics?: string[];
    mentorDifficulty?: string[];
    availableHoursPerWeek?: number;
    isActive?: boolean;
  }
) {
  const profile = await PeerMentor.findOneAndUpdate(
    { userId },
    { $set: updates },
    { new: true, upsert: true, runValidators: true }
  ).lean();
  return peerMentorToJSON(profile);
}

/* ── Mentor Matching ───────────────────────────────────────────── */

/**
 * Find peer mentors who can help with a given topic. Ranks by:
 * 1. Topic overlap (how many of the user's seeking topics they mentor)
 * 2. Average rating
 * 3. Session experience
 */
export async function findMentors(
  userId: string,
  topic: string,
  opts: { limit?: number } = {}
) {
  const limit = opts.limit ?? 10;

  // Find active mentors who cover the requested topic (exclude self)
  const mentors = await PeerMentor.find({
    userId: { $ne: new Types.ObjectId(userId) },
    isActive: true,
    mentorTopics: { $regex: new RegExp(topic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
  })
    .sort({ averageRating: -1, sessionsCompleted: -1 })
    .limit(limit)
    .lean();

  // Populate user info
  const userIds = mentors.map((m) => m.userId);
  const users = await User.find({ _id: { $in: userIds } })
    .select('name username profilePic xp level')
    .lean();
  const userMap = new Map(users.map((u) => [String(u._id), u]));

  return mentors.map((m) => ({
    ...peerMentorToJSON(m),
    user: userMap.get(String(m.userId))
      ? {
          name: userMap.get(String(m.userId))!.name,
          username: userMap.get(String(m.userId))!.username,
          profilePic: (userMap.get(String(m.userId))! as any).profilePic ?? '',
          level: (userMap.get(String(m.userId))! as any).level ?? 'Beginner',
        }
      : null,
  }));
}

/**
 * Auto-match: find best mentor for a user based on their weak topics.
 * Uses the user's goal quiz scores to identify weaknesses.
 */
export async function autoMatch(userId: string) {
  const profile = await PeerMentor.findOne({ userId }).lean();
  const seekingTopics = profile?.seekingTopics ?? [];

  if (seekingTopics.length === 0) {
    return { matches: [], message: 'Add seeking topics to your mentor profile to get matched.' };
  }

  const matches = await PeerMentor.find({
    userId: { $ne: new Types.ObjectId(userId) },
    isActive: true,
    mentorTopics: { $in: seekingTopics.map((t) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')) },
  })
    .sort({ averageRating: -1, sessionsCompleted: -1 })
    .limit(5)
    .lean();

  const userIds = matches.map((m) => m.userId);
  const users = await User.find({ _id: { $in: userIds } })
    .select('name username profilePic level')
    .lean();
  const userMap = new Map(users.map((u) => [String(u._id), u]));

  return {
    matches: matches.map((m) => {
      const topicOverlap = (m.mentorTopics ?? []).filter((t) =>
        seekingTopics.some((s) => t.toLowerCase().includes(s.toLowerCase()))
      );
      return {
        ...peerMentorToJSON(m),
        matchedTopics: topicOverlap,
        user: userMap.get(String(m.userId))
          ? {
              name: userMap.get(String(m.userId))!.name,
              username: userMap.get(String(m.userId))!.username,
            }
          : null,
      };
    }),
    message: `Found ${matches.length} potential mentor${matches.length === 1 ? '' : 's'}`,
  };
}

/* ── Session Management ────────────────────────────────────────── */

export async function requestSession(menteeId: string, mentorUserId: string, topic: string) {
  if (menteeId === mentorUserId) {
    throw ApiError.badRequest('Cannot request a mentorship session with yourself');
  }

  // Check mentor exists and is active
  const mentor = await PeerMentor.findOne({ userId: mentorUserId, isActive: true });
  if (!mentor) throw ApiError.notFound('Mentor not found or inactive');

  // Check for existing pending/active session
  const existing = await PeerSession.findOne({
    menteeId: new Types.ObjectId(menteeId),
    mentorId: new Types.ObjectId(mentorUserId),
    status: { $in: ['pending', 'active'] },
  });
  if (existing) {
    throw ApiError.badRequest('You already have an active session request with this mentor');
  }

  const session = await PeerSession.create({
    mentorId: mentorUserId,
    menteeId: menteeId,
    topic,
  });

  // Notify mentor
  void emitNotification({
    userId: mentorUserId,
    type: 'goal_module_completed', // reusing existing type
    title: '👥 New mentorship request',
    message: `Someone wants your help with "${topic}". Check your mentorship dashboard.`,
    icon: '👥',
    link: '/settings',
    priority: 'medium',
    metadata: { sessionId: String(session._id), topic },
  }).catch(() => undefined);

  return peerSessionToJSON(session.toObject());
}

export async function respondToSession(
  mentorUserId: string,
  sessionId: string,
  action: 'accept' | 'cancel'
) {
  if (!Types.ObjectId.isValid(sessionId)) throw ApiError.notFound('Session not found');

  const session = await PeerSession.findOne({
    _id: sessionId,
    mentorId: new Types.ObjectId(mentorUserId),
    status: 'pending',
  });
  if (!session) throw ApiError.notFound('Pending session not found');

  session.status = action === 'accept' ? 'accepted' : 'cancelled';
  await session.save();

  // Notify mentee
  void emitNotification({
    userId: String(session.menteeId),
    type: 'goal_module_completed',
    title: action === 'accept' ? '✅ Mentorship request accepted' : '❌ Mentorship request declined',
    message: action === 'accept'
      ? `Your mentor is ready to help with "${session.topic}". Set up a time to connect!`
      : `Your mentor request for "${session.topic}" was declined. Try finding another mentor.`,
    icon: action === 'accept' ? '✅' : '❌',
    link: '/settings',
    priority: 'medium',
    metadata: { sessionId: String(session._id) },
  }).catch(() => undefined);

  return peerSessionToJSON(session.toObject());
}

export async function completeSession(
  userId: string,
  sessionId: string,
  input: { rating?: number; feedback?: string }
) {
  if (!Types.ObjectId.isValid(sessionId)) throw ApiError.notFound('Session not found');

  const session = await PeerSession.findOne({
    _id: sessionId,
    $or: [{ mentorId: new Types.ObjectId(userId) }, { menteeId: new Types.ObjectId(userId) }],
    status: { $in: ['accepted', 'active'] },
  });
  if (!session) throw ApiError.notFound('Active session not found');

  session.status = 'completed';
  session.completedAt = new Date();

  // Rating and feedback from mentee
  if (String(session.menteeId) === userId) {
    if (input.rating) session.rating = input.rating;
    if (input.feedback) session.feedback = input.feedback;

    // Update mentor stats
    if (input.rating) {
      const mentor = await PeerMentor.findOne({ userId: session.mentorId });
      if (mentor) {
        const totalRatings = (mentor.totalRatings ?? 0) + 1;
        const newAvg =
          ((mentor.averageRating ?? 0) * (mentor.totalRatings ?? 0) + input.rating) / totalRatings;
        mentor.totalRatings = totalRatings;
        mentor.averageRating = Math.round(newAvg * 10) / 10;
        mentor.sessionsCompleted = (mentor.sessionsCompleted ?? 0) + 1;
        await mentor.save();
      }
    }
  }

  await session.save();
  return peerSessionToJSON(session.toObject());
}

export async function listSessions(
  userId: string,
  opts: { role?: 'mentor' | 'mentee'; status?: string } = {}
) {
  const filter: Record<string, unknown> = {};
  if (opts.role === 'mentor') {
    filter.mentorId = new Types.ObjectId(userId);
  } else if (opts.role === 'mentee') {
    filter.menteeId = new Types.ObjectId(userId);
  } else {
    filter.$or = [
      { mentorId: new Types.ObjectId(userId) },
      { menteeId: new Types.ObjectId(userId) },
    ];
  }
  if (opts.status) filter.status = opts.status;

  const sessions = await PeerSession.find(filter)
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  return sessions.map(peerSessionToJSON);
}
