/**
 * Two-factor sign-in (TOTP) of the signed-in account, from its profile.
 *
 * GET    /api/two-factor                  { enabled, recoveryCodesLeft, oldRecoveryCodes }
 * POST   /api/two-factor/setup            { password }        new secret and its QR code
 * POST   /api/two-factor/enable           { code }            turned on, gives the recovery codes
 * POST   /api/two-factor/recovery-codes   { password, code }  new recovery codes
 * POST   /api/two-factor/disable          { password, code }  back to the password alone
 * DELETE /api/two-factor/users/:id        admin: phone and recovery codes lost
 *
 * The password is asked again before any change: a session left open must not be enough to lock
 * its owner out. Turning it on follows a setup that asked for it, 10 minutes at most before, and
 * its wrong codes count like the others. The code step of the sign-in itself is POST /api/users/login/code.
 */

import { Router, type Response } from 'express';
import { requireAuth, requireAdmin, type AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { asyncHandler, createError } from '../middleware/errorHandler.js';
import { UserRepository, type User } from '../database/models/User.js';
import { authService } from '../services/authService.js';
import { loggingService } from '../services/loggingService.js';
import { beginCode, proveCode, type Attempt } from '../services/loginGuard.js';
import { enableTwoFactor, hasOldRecoveryCodes, recoveryCodesLeft, removeTwoFactor, replaceRecoveryCodes, setupPending, startSetup } from '../services/twoFactorService.js';
import { getClientIp } from '../utils/getClientIp.js';
import { CODE_MAX_LENGTH, textField } from '../utils/loginInput.js';
import { rateLimit } from '../utils/routeRateLimit.js';
import { giveSession } from '../utils/sessionCookie.js';
import { otpauthUri, qrSvg } from '../utils/totp.js';

const router = Router();
router.use(rateLimit('twoFactor', 20, 60_000), requireAuth);

function me(req: AuthenticatedRequest): User {
    const user = UserRepository.findById(req.user!.userId);
    if (!user) throw createError('User not found', 404, 'USER_NOT_FOUND');
    return user;
}

function assertState(user: User, on: boolean): void {
    if (user.totp !== on) {
        throw on
            ? createError('Two-factor sign-in is off', 409, 'TWO_FACTOR_OFF')
            : createError('Two-factor sign-in is already on', 409, 'TWO_FACTOR_ON');
    }
}

const wrongCode = () => createError('Wrong or expired code', 400, 'INVALID_CODE');

async function checkPassword(req: AuthenticatedRequest, user: User, attempt: Attempt): Promise<void> {
    const password = textField(req.body, 'password', 72);
    if (!password || !(await authService.verifyPassword(password, user.passwordHash))) {
        await attempt.failed();
        throw createError('Wrong password', 400, 'INVALID_PASSWORD');
    }
}

async function provePassword(req: AuthenticatedRequest, user: User): Promise<void> {
    const attempt = await beginCode(user, getClientIp(req));
    await checkPassword(req, user, attempt);
    attempt.passed();
}

async function proveBoth(req: AuthenticatedRequest, user: User): Promise<void> {
    const attempt = await beginCode(user, getClientIp(req));
    await checkPassword(req, user, attempt);
    const code = textField(req.body, 'code', CODE_MAX_LENGTH);
    if (!code || !proveCode(user.id, code, attempt)) {
        await attempt.failed();
        throw wrongCode();
    }
    attempt.signedIn();
}

/** Turns it on with the first code. One that the server cannot read (key file lost) is not a wrong one. */
function firstCode(userId: number, code: string | null, attempt: Attempt): string[] | null {
    try {
        return code ? enableTwoFactor(userId, code) : null;
    } catch (error) {
        attempt.passed();
        throw error;
    }
}

const audit = (req: AuthenticatedRequest, action: string, resourceId: number) =>
    loggingService.logUserAction(req.user!.userId, req.user!.username, action, 'user', {
        resourceId: resourceId.toString(),
        ipAddress: getClientIp(req),
        userAgent: req.get('user-agent') || undefined,
    });

/** The other sessions have just ended: this one goes on with a new one */
const freshSession = (req: AuthenticatedRequest, res: Response, userId: number) =>
    giveSession(req, res, authService.issueToken(UserRepository.findById(userId)!), req.session!.isCookie);

router.get('/', asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = me(req);
    res.json({ success: true, result: { enabled: user.totp, recoveryCodesLeft: recoveryCodesLeft(user.id), oldRecoveryCodes: hasOldRecoveryCodes(user.id) } });
}));

router.post('/setup', asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = me(req);
    assertState(user, false);
    await provePassword(req, user);
    const secret = startSetup(user.id);
    res.json({ success: true, result: { secret, qrSvg: qrSvg(otpauthUri(user.username, secret)) } });
}));

router.post('/enable', asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = me(req);
    assertState(user, false);
    if (!setupPending(user.id)) throw createError('Start the setup first', 409, 'TWO_FACTOR_NOT_STARTED');
    const attempt = await beginCode(user, getClientIp(req));
    const recoveryCodes = firstCode(user.id, textField(req.body, 'code', CODE_MAX_LENGTH), attempt);
    if (!recoveryCodes) {
        await attempt.failed();
        throw wrongCode();
    }
    attempt.passed();
    await audit(req, 'user.two_factor.enable', user.id);
    res.json({ success: true, result: { recoveryCodes, ...freshSession(req, res, user.id) } });
}));

router.post('/recovery-codes', asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = me(req);
    assertState(user, true);
    await proveBoth(req, user);
    const recoveryCodes = replaceRecoveryCodes(user.id);
    await audit(req, 'user.two_factor.recovery_codes', user.id);
    res.json({ success: true, result: { recoveryCodes } });
}));

router.post('/disable', asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = me(req);
    assertState(user, true);
    await proveBoth(req, user);
    removeTwoFactor(user.id);
    await audit(req, 'user.two_factor.disable', user.id);
    res.json({ success: true, result: freshSession(req, res, user.id) });
}));

router.delete('/users/:id', requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const userId = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(userId)) throw createError('Invalid user ID', 400, 'INVALID_USER_ID');
    // One's own needs the password and a code, whatever the role
    if (userId === req.user!.userId) throw createError('Turn off your own two-factor sign-in from your profile', 400, 'TWO_FACTOR_OWN');
    const user = UserRepository.findById(userId);
    if (!user) throw createError('User not found', 404, 'USER_NOT_FOUND');
    assertState(user, true);
    removeTwoFactor(userId);
    await audit(req, 'user.two_factor.reset', userId);
    res.json({ success: true, result: { ok: true } });
}));

export default router;
