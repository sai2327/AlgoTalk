import { Router } from 'express';
import * as c from '../controllers/peerMentorController.js';
import { validateBody } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.use(requireAuth);

// Profile management
router.get('/profile', c.getProfile);
router.patch('/profile', validateBody(c.updateProfileSchema), c.updateProfile);

// Find and match mentors
router.get('/find', c.findMentors);
router.get('/auto-match', c.autoMatch);

// Session management
router.get('/sessions', c.listSessions);
router.post('/sessions', validateBody(c.requestSessionSchema), c.requestSession);
router.patch('/sessions/:sessionId/respond', validateBody(c.respondSessionSchema), c.respondToSession);
router.patch('/sessions/:sessionId/complete', validateBody(c.completeSessionSchema), c.completeSession);

export default router;
