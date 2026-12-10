/**
 * Favicon routes
 *
 * GET /api/favicon/:domain fetches the icon from the site itself (see faviconService)
 * and returns it as a data URI, so the browser never calls a third-party service.
 * JSON + data URI (not a raw image) because <img> cannot send the Bearer token.
 */

import { resolveClientIp } from '../utils/clientIp.js';
import { Router } from 'express';
import expressRateLimit from 'express-rate-limit';
import { requireAuth } from '../middleware/authMiddleware.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { getFavicon, normalizeDomain } from '../services/faviconService.js';

const router = Router();

const faviconRateLimit = expressRateLimit({
    keyGenerator: (req) => resolveClientIp(req),
    windowMs: 60_000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { trustProxy: false },
});

router.get('/:domain', faviconRateLimit, requireAuth, asyncHandler(async (req, res) => {
    const domain = normalizeDomain(String(req.params.domain));
    if (!domain) {
        return res.json({ success: true, result: { ok: false, error: 'Invalid domain' } });
    }
    const dataUri = await getFavicon(domain);
    res.json({ success: true, result: { ok: true, domain, dataUri: dataUri || null } });
}));

export default router;
