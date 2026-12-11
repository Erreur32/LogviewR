/**
 * Favorite log files routes (per user)
 *
 * GET    /api/favorites          list the caller's favorites
 * POST   /api/favorites          { pluginId, filePath, logType } add one
 * DELETE /api/favorites?pluginId=...&filePath=...   remove one
 *
 * Favorites only store a reference: opening the file still goes through the
 * log-viewer routes and their path guard, so no file is read here.
 */

import express from 'express';
import expressRateLimit from 'express-rate-limit';
import { resolveClientIp } from '../utils/clientIp.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { LogFavoriteRepository, MAX_FAVORITES_PER_USER } from '../database/models/LogFavorite.js';

const router = express.Router();

router.use(expressRateLimit({
    windowMs: 60_000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => resolveClientIp(req),
    validate: { trustProxy: false },
}));

const PLUGIN_ID_RE = /^[a-z0-9-]{1,32}$/;
const LOG_TYPE_RE = /^[a-z0-9_-]{1,32}$/;
const MAX_PATH_LENGTH = 1024;

/** Returns the validated fields, or an error message. */
export function parseFavoriteInput(body: unknown, needLogType: boolean):
    { pluginId: string; filePath: string; logType: string } | { error: string } {
    const b = (body ?? {}) as Record<string, unknown>;
    const { pluginId, filePath, logType } = b;
    if (typeof pluginId !== 'string' || !PLUGIN_ID_RE.test(pluginId)) return { error: 'Invalid pluginId' };
    if (typeof filePath !== 'string' || !filePath.startsWith('/') || filePath.length > MAX_PATH_LENGTH || filePath.includes('\0')) {
        return { error: 'Invalid filePath' };
    }
    if (needLogType && (typeof logType !== 'string' || !LOG_TYPE_RE.test(logType))) return { error: 'Invalid logType' };
    return { pluginId, filePath, logType: typeof logType === 'string' ? logType : '' };
}

router.get('/', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
    res.json({ success: true, result: { favorites: LogFavoriteRepository.listForUser(req.user!.userId) } });
}));

router.post('/', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const input = parseFavoriteInput(req.body, true);
    if ('error' in input) {
        res.json({ success: true, result: { ok: false, error: input.error } });
        return;
    }
    const added = LogFavoriteRepository.add(req.user!.userId, input.pluginId, input.filePath, input.logType);
    res.json({
        success: true,
        result: added
            ? { ok: true, favorites: LogFavoriteRepository.listForUser(req.user!.userId) }
            : { ok: false, error: `Limit of ${MAX_FAVORITES_PER_USER} favorites reached` },
    });
}));

router.delete('/', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const input = parseFavoriteInput(req.query, false);
    if ('error' in input) {
        res.json({ success: true, result: { ok: false, error: input.error } });
        return;
    }
    LogFavoriteRepository.remove(req.user!.userId, input.pluginId, input.filePath);
    res.json({ success: true, result: { ok: true, favorites: LogFavoriteRepository.listForUser(req.user!.userId) } });
}));

export default router;
