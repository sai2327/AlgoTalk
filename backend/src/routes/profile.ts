import { Router } from 'express';
import * as c from '../controllers/profileController.js';
import { validateBody } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// All profile routes require authentication
router.use(requireAuth);

router.patch('/me', validateBody(c.updateSchema), c.updateMe);
router.get('/:username', c.getByUsername);
router.get('/:username/platforms', c.getPlatforms);

// ── Study Partner Graph ──────────────────────────────────────────────
// Follow/unfollow scoped to study-partner matching: users follow peers
// to see their progress, join their groups, and find collaboration
// partners. This is NOT a general social network — it facilitates
// learning collaboration features (group study, shared goals, pair
// programming rooms, and meet requests).
router.get('/:username/study-partners', c.listFollowing);
router.get('/:username/following', c.listFollowing); // backward compat alias
router.get('/:username/followers', c.listFollowers);
router.post('/:username/follow', c.follow);
router.delete('/:username/follow', c.unfollow);

export default router;
