import { z } from 'zod';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import * as svc from '../services/peerMentorService.js';

export const getProfile = asyncHandler(async (req, res) => {
  if (!req.userId) throw ApiError.unauthorized();
  const profile = await svc.getOrCreateProfile(req.userId);
  res.json({ profile });
});

export const updateProfileSchema = z.object({
  mentorTopics: z.array(z.string().max(80)).max(20).optional(),
  seekingTopics: z.array(z.string().max(80)).max(20).optional(),
  mentorDifficulty: z.array(z.enum(['Beginner', 'Intermediate', 'Advanced'])).optional(),
  availableHoursPerWeek: z.number().min(0).max(40).optional(),
  isActive: z.boolean().optional(),
});

export const updateProfile = asyncHandler(async (req, res) => {
  if (!req.userId) throw ApiError.unauthorized();
  const profile = await svc.updateProfile(req.userId, req.body);
  res.json({ profile });
});

export const findMentors = asyncHandler(async (req, res) => {
  if (!req.userId) throw ApiError.unauthorized();
  const topic = req.query.topic as string;
  if (!topic) throw ApiError.badRequest('topic query param is required');
  const mentors = await svc.findMentors(req.userId, topic);
  res.json({ mentors });
});

export const autoMatch = asyncHandler(async (req, res) => {
  if (!req.userId) throw ApiError.unauthorized();
  const result = await svc.autoMatch(req.userId);
  res.json(result);
});

export const requestSessionSchema = z.object({
  mentorUserId: z.string().min(1),
  topic: z.string().min(1).max(200),
});

export const requestSession = asyncHandler(async (req, res) => {
  if (!req.userId) throw ApiError.unauthorized();
  const session = await svc.requestSession(req.userId, req.body.mentorUserId, req.body.topic);
  res.status(201).json({ session });
});

export const respondSessionSchema = z.object({
  action: z.enum(['accept', 'cancel']),
});

export const respondToSession = asyncHandler(async (req, res) => {
  if (!req.userId) throw ApiError.unauthorized();
  const session = await svc.respondToSession(req.userId, req.params.sessionId, req.body.action);
  res.json({ session });
});

export const completeSessionSchema = z.object({
  rating: z.number().int().min(1).max(5).optional(),
  feedback: z.string().max(500).optional(),
});

export const completeSession = asyncHandler(async (req, res) => {
  if (!req.userId) throw ApiError.unauthorized();
  const session = await svc.completeSession(req.userId, req.params.sessionId, req.body);
  res.json({ session });
});

export const listSessions = asyncHandler(async (req, res) => {
  if (!req.userId) throw ApiError.unauthorized();
  const sessions = await svc.listSessions(req.userId, {
    role: req.query.role as 'mentor' | 'mentee' | undefined,
    status: req.query.status as string | undefined,
  });
  res.json({ sessions });
});
