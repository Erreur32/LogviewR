/**
 * Machines that send their logs to LogviewR (administrators only).
 *
 * /api/machines              GET     machines, certificate of the receiver, hash of the agent installer
 * /api/machines/code         POST    { name } one-time code, 15 minutes, for a new machine or a known one
 * /api/machines/:id          PUT     { name } new name, its logs and its access stay
 * /api/machines/:id/update   POST    tells its agent to install the latest signed release
 * /api/machines/:id/revoke   POST    refuses what the machine sends from now on, its logs stay
 * /api/machines/:id          DELETE  removes the machine, its logs and its statistics
 */

import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { Router } from 'express';
import expressRateLimit from 'express-rate-limit';
import { getDatabase } from '../database/connection.js';
import { requireAdmin, requireAuth, type AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { autoLog } from '../middleware/loggingMiddleware.js';
import { readReceiverCertificate } from '../receiver/tls.js';
import { remoteAgents } from '../services/remoteAgents.js';
import { remoteLogStore } from '../services/remoteLogStore.js';
import { resolveClientIp } from '../utils/clientIp.js';

const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,39}$/u;
/** The install command checks the downloaded script against the one of this version: GitHub alone is not trusted */
const INSTALLER_SHA256 = createHash('sha256').update(fs.readFileSync(new URL('../agent/install-agent.sh', import.meta.url))).digest('hex');
const UNKNOWN = { success: true, result: { ok: false, error: 'UNKNOWN_MACHINE' } };

const router = Router();

// Before requireAuth, so failed-auth requests are throttled too
router.use(expressRateLimit({
    windowMs: 60_000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => resolveClientIp(req),
    validate: { trustProxy: false },
    message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests' } },
}));
router.use(requireAuth, requireAdmin);

router.get('/', asyncHandler(async (_req: AuthenticatedRequest, res) => {
    const machines = remoteAgents.list().map((machine) => ({ ...machine, ...remoteLogStore.usageOf(machine.id) }));
    res.json({ success: true, result: { ok: true, certificate: readReceiverCertificate(), installerSha256: INSTALLER_SHA256, machines } });
}));

router.post('/code', autoLog('machine', 'enroll-code'), asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { name } = (req.body ?? {}) as { name?: unknown };
    if (typeof name !== 'string' || !NAME_RE.test(name)) {
        res.json({ success: true, result: { ok: false, error: 'INVALID_NAME' } });
        return;
    }
    res.json({ success: true, result: { ok: true, ...remoteAgents.createEnrollCode(name) } });
}));

router.put('/:id', autoLog('machine', 'rename', (req) => String(req.params.id)), asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { name } = (req.body ?? {}) as { name?: unknown };
    const machine = remoteLogStore.findMachine(String(req.params.id));
    if (!machine) {
        res.json(UNKNOWN);
        return;
    }
    const valid = typeof name === 'string' && NAME_RE.test(name);
    const error = valid ? 'NAME_TAKEN' : 'INVALID_NAME';
    res.json({ success: true, result: valid && remoteLogStore.renameMachine(machine.id, name) ? { ok: true } : { ok: false, error } });
}));

router.post('/:id/update', autoLog('machine', 'update-agent', (req) => String(req.params.id)), asyncHandler(async (req: AuthenticatedRequest, res) => {
    const machine = remoteLogStore.findMachine(String(req.params.id));
    if (!machine) {
        res.json(UNKNOWN);
        return;
    }
    res.json({ success: true, result: remoteAgents.askUpdate(machine.id) ? { ok: true } : { ok: false, error: 'AGENT_TOO_OLD' } });
}));

router.post('/:id/revoke', autoLog('machine', 'revoke', (req) => String(req.params.id)), asyncHandler(async (req: AuthenticatedRequest, res) => {
    const machine = remoteLogStore.findMachine(String(req.params.id));
    if (machine) remoteAgents.revoke(machine.id);
    res.json(machine ? { success: true, result: { ok: true } } : UNKNOWN);
}));

router.delete('/:id', autoLog('machine', 'delete', (req) => String(req.params.id)), asyncHandler(async (req: AuthenticatedRequest, res) => {
    const machine = remoteLogStore.findMachine(String(req.params.id));
    if (machine) {
        remoteLogStore.deleteMachine(machine.id);
        getDatabase().prepare('DELETE FROM log_daily_stats WHERE machine_id = ?').run(machine.id);
    }
    res.json(machine ? { success: true, result: { ok: true } } : UNKNOWN);
}));

export default router;
