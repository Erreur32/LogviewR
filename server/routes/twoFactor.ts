/**
 * Two-factor sign-in (TOTP) of the signed-in account, from its profile.
 *
 * GET    /api/two-factor                  { enabled, recoveryCodesLeft }
 * POST   /api/two-factor/setup            { password }        new secret and its QR code
 * POST   /api/two-factor/enable           { code }            turned on, gives the recovery codes
 * POST   /api/two-factor/recovery-codes   { password, code }  new recovery codes
 * POST   /api/two-factor/disable          { password, code }  back to the password alone
 * DELETE /api/two-factor/users/:id        admin: phone and recovery codes lost
 *
 * The password is asked again before any change: a session left open must not be enough to lock
 * its owner out. The code step of the sign-in itself is POST /api/users/login/code.
 */

import { Router } from 'express';
import { requireAuth, requireAdmin, type AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { asyncHandler, createError } from '../middleware/errorHandler.js';
import { UserRepository, type User } from '../database/models/User.js';
import { authService } from '../services/authService.js';
import { loggingService } from '../services/loggingService.js';
import { assertCodeUnlocked, clearCodeFailures, recordCodeFailure } from '../services/loginGuard.js';
import { checkSecondFactor, enableTwoFactor, recoveryCodesLeft, removeTwoFactor, replaceRecoveryCodes, setupPending, startSetup } from '../services/twoFactorService.js';
import { getClientIp } from '../utils/getClientIp.js';
import { CODE_MAX_LENGTH, textField } from '../utils/loginInput.js';
import { rateLimit } from '../utils/routeRateLimit.js';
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

async function provePassword(req: AuthenticatedRequest, user: User): Promise<void> {
    const clientIp = getClientIp(req);
    await assertCodeUnlocked(user, clientIp);
    const password = textField(req.body, 'password', 72);
    if (!password || !(await authService.verifyPassword(password, user.passwordHash))) {
        await recordCodeFailure(user, clientIp);
        throw createError('Wrong password', 400, 'INVALID_PASSWORD');
    }
}

async function proveBoth(req: AuthenticatedRequest, user: User): Promise<void> {
    await provePassword(req, user);
    // Again after the slow password check: parallel requests all passed the first one
    const clientIp = getClientIp(req);
    await assertCodeUnlocked(user, clientIp);
    const code = textField(req.body, 'code', CODE_MAX_LENGTH);
    if (!code || !checkSecondFactor(user.id, code)) {
        await recordCodeFailure(user, clientIp);
        throw wrongCode();
    }
    clearCodeFailures(user);
}

const audit = (req: AuthenticatedRequest, action: string, resourceId: number) =>
    loggingService.logUserAction(req.user!.userId, req.user!.username, action, 'user', {
        resourceId: resourceId.toString(),
        ipAddress: getClientIp(req),
        userAgent: req.get('user-agent') || undefined,
    });

/** The other sessions have just ended: this one goes on with a new token */
const freshToken = (userId: number) => authService.issueToken(UserRepository.findById(userId)!);

router.get('/', asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = me(req);
    res.json({ success: true, result: { enabled: user.totp, recoveryCodesLeft: recoveryCodesLeft(user.id) } });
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
    const code = textField(req.body, 'code', CODE_MAX_LENGTH);
    const recoveryCodes = code ? enableTwoFactor(user.id, code) : null;
    if (!recoveryCodes) throw wrongCode();
    await audit(req, 'user.two_factor.enable', user.id);
    res.json({ success: true, result: { recoveryCodes, token: freshToken(user.id) } });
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
    res.json({ success: true, result: { token: freshToken(user.id) } });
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
