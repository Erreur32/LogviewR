/**
 * BanviewR routes (read-only integration)
 *
 * /api/banviewr/config  GET/POST  admin: URL, token (write-only), on/off
 * /api/banviewr/test    POST      admin: connection test with the stored or given values
 * /api/banviewr/status  GET       any user: is the integration usable, UI URL for links
 * /api/banviewr/banned-ips GET    any user: active banned addresses (log viewer badges)
 * /api/banviewr/ip/:ip  GET       any user: history, active bans and blocklists of one address
 * /api/banviewr/api/*   GET       any user: allow-listed BanviewR read routes, forwarded
 *
 * Nothing here changes fail2ban: only GET requests to BanviewR, with the stored token.
 */

import { Router } from 'express';
import expressRateLimit from 'express-rate-limit';
import { requireAuth, requireAdmin, type AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { autoLog } from '../middleware/loggingMiddleware.js';
import { resolveClientIp } from '../utils/clientIp.js';
import {
    banviewrGet,
    getBannedIpSet,
    getBanviewrConfig,
    getIpSummary,
    isBanviewrError,
    isBanviewrReady,
    normalizeBanviewrUrl,
    redactForClients,
    saveBanviewrConfig,
    testBanviewrConnection,
    toPublicConfig,
    validateBanviewrUrl,
    type BanviewrResult,
} from '../services/banviewrClient.js';

const router = Router();

// Before requireAuth, so failed-auth requests are throttled too
router.use(expressRateLimit({
    windowMs: 60_000,
    max: 240,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => resolveClientIp(req),
    validate: { trustProxy: false },
    message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests' } },
}));
router.use(requireAuth);

/** LogviewR envelope: errors stay in 200 with result.ok = false, like BanviewR does */
function send(res: import('express').Response, result: BanviewrResult): void {
    if (isBanviewrError(result)) res.json({ success: true, result: { ok: false, code: result.code, error: result.error } });
    else res.json({ success: true, result: { ok: true, ...result.data } });
}

router.get('/config', requireAdmin, asyncHandler(async (_req: AuthenticatedRequest, res) => {
    const config = getBanviewrConfig();
    res.json({
        success: true,
        result: {
            ...toPublicConfig(config),
            fromEnv: { url: Boolean(process.env.BANVIEWR_URL), token: Boolean(process.env.BANVIEWR_TOKEN) },
        },
    });
}));

router.post('/config', requireAdmin, autoLog('banviewr', 'update-config'), asyncHandler(async (req: AuthenticatedRequest, res) => {
    const body = (req.body ?? {}) as { enabled?: unknown; url?: unknown; token?: unknown; clearToken?: unknown };
    const url = typeof body.url === 'string' ? normalizeBanviewrUrl(body.url) : undefined;
    if (url !== undefined) {
        const error = validateBanviewrUrl(url);
        if (error) {
            res.json({ success: true, result: { ok: false, code: 'VALIDATION', error } });
            return;
        }
    }
    const token = typeof body.token === 'string' ? body.token.trim() : undefined;
    if (token !== undefined && token.length > 512) {
        res.json({ success: true, result: { ok: false, code: 'VALIDATION', error: 'Token too long' } });
        return;
    }
    const saved = saveBanviewrConfig({
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        url,
        token: token || undefined,
        clearToken: body.clearToken === true,
    });
    res.json({ success: true, result: { ok: true, ...toPublicConfig(saved) } });
}));

router.post('/test', requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const body = (req.body ?? {}) as { url?: unknown; token?: unknown };
    const stored = getBanviewrConfig();
    const url = typeof body.url === 'string' && body.url.trim() ? normalizeBanviewrUrl(body.url) : stored.url;
    const givenToken = typeof body.token === 'string' ? body.token.trim() : '';
    // The stored token is only sent to the stored URL, never to a new address being tried
    const token = givenToken || (url === stored.url ? stored.token : '');
    const config = { ...stored, url, token };
    res.json({ success: true, result: await testBanviewrConnection(config) });
}));

router.get('/status', asyncHandler(async (_req: AuthenticatedRequest, res) => {
    const config = getBanviewrConfig();
    const ready = isBanviewrReady(config);
    const health = ready ? await banviewrGet<{ version: string; readOnly: boolean }>('/health') : null;
    const healthData = health && !isBanviewrError(health) ? health.data : null;
    res.json({
        success: true,
        result: {
            ok: true,
            configured: ready,
            // Links only: the UI URL is no secret, the token is never sent
            url: ready ? config.url : '',
            reachable: healthData !== null,
            version: healthData?.version ?? null,
            readOnly: healthData?.readOnly ?? null,
            error: health && isBanviewrError(health) ? health.error : null,
        },
    });
}));

router.get('/banned-ips', asyncHandler(async (_req: AuthenticatedRequest, res) => {
    send(res, await getBannedIpSet());
}));

router.get('/ip/:ip', asyncHandler(async (req: AuthenticatedRequest, res) => {
    send(res, await getIpSummary(String(req.params.ip)));
}));

// Express 5 wildcard: /api/banviewr/api/all/stats -> /all/stats
router.get('/api/*path', asyncHandler(async (req: AuthenticatedRequest, res) => {
    const segments = (req.params as { path?: string[] }).path ?? [];
    const path = `/${segments.map((s) => encodeURIComponent(s)).join('/')}`;
    const result = await banviewrGet(path, req.query as Record<string, unknown>);
    send(res, isBanviewrError(result) ? result : { ok: true, data: redactForClients(path, result.data) });
}));

export default router;
