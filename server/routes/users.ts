/**
 * User management routes
 * 
 * Handles user CRUD operations and authentication
 */

import { Router, type Request, type Response } from 'express';
import { authService, sessionFingerprint } from '../services/authService.js';
import { UserRepository, type UpdateUserInput, type User } from '../database/models/User.js';
import { loggingService } from '../services/loggingService.js';
import { asyncHandler, createError } from '../middleware/errorHandler.js';
import { requireAuth, requireAdmin, type AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { autoLog } from '../middleware/loggingMiddleware.js';
import { assertCodeUnlocked, beginCode, beginLogin, proveCode, type Attempt } from '../services/loginGuard.js';
import { createChallenge, endChallenge, failChallenge, findChallenge } from '../services/twoFactorService.js';
import { securityNotificationService } from '../services/securityNotificationService.js';
import { getClientIp } from '../utils/getClientIp.js';
import { rateLimit } from '../utils/routeRateLimit.js';
import { metricsCollector } from '../services/metricsCollector.js';
import { CODE_MAX_LENGTH, parseLoginCredentials, textField } from '../utils/loginInput.js';
import { clearSession, giveSession, wantsCookie } from '../utils/sessionCookie.js';
import { issueWsTicket } from '../services/wsTicketService.js';

const router = Router();

/** Why a value is refused: the interface translates the code (serverErrors in the locales) */
interface Refusal { code: string; message: string }
function refuse(refusal: Refusal | null): void {
    if (refusal) throw createError(refusal.message, 400, refusal.code);
}

// ── Input validation helpers ──────────────────────────────────────────────────
const USERNAME_RE = /^[a-zA-Z0-9_.-]+$/;
function validateUsername(u: string): Refusal | null {
    if (!u || u.length < 3) return { code: 'USERNAME_TOO_SHORT', message: 'Username must be at least 3 characters' };
    if (u.length > 30) return { code: 'USERNAME_TOO_LONG', message: 'Username cannot exceed 30 characters' };
    if (!USERNAME_RE.test(u)) return { code: 'INVALID_USERNAME', message: 'Username can only contain letters, digits, _, . and -' };
    return null;
}
function validateEmail(e: string): Refusal | null {
    if (!e) return { code: 'EMAIL_REQUIRED', message: 'Email is required' };
    if (e.length > 254) return { code: 'EMAIL_TOO_LONG', message: 'Email is too long' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return { code: 'INVALID_EMAIL', message: 'Invalid email format' };
    return null;
}
const AVATAR_MAX_LENGTH = 7_000_000; // 5 MB image (the UI limit) once base64-encoded
function validateAvatar(a: unknown): Refusal | null {
    if (a === '' || a === null) return null; // clear the avatar
    if (typeof a !== 'string' || !a.startsWith('data:image/')) return { code: 'INVALID_AVATAR', message: 'Invalid avatar' };
    if (a.length > AVATAR_MAX_LENGTH) return { code: 'AVATAR_TOO_LARGE', message: 'Avatar is too large' };
    return null;
}
function validatePassword(p: string): Refusal | null {
    if (!p || p.length < 8) return { code: 'PASSWORD_TOO_SHORT', message: 'Password must be at least 8 characters' };
    if (p.length > 72) return { code: 'PASSWORD_TOO_LONG', message: 'Password cannot exceed 72 characters' };
    return null;
}

// GET /api/users/check - Check if any users exist (public)
router.get('/check', rateLimit('check', 20, 60_000), asyncHandler(async (_req, res) => {
    res.json({
        success: true,
        result: { hasUsers: UserRepository.count() > 0 }
    });
}));

// POST /api/users/register - Create the first account (admin) on a fresh install.
// Closed as soon as one account exists: later accounts are created by an admin (POST /api/users).
router.post('/register', rateLimit('register', 5, 60_000), asyncHandler(async (req, res) => {
    if (UserRepository.count() > 0) {
        throw createError('Registration is closed: ask an administrator to create your account', 403, 'REGISTRATION_CLOSED');
    }
    const { username, email, password } = req.body;

    refuse(validateUsername(username));

    refuse(validateEmail(email));

    refuse(validatePassword(password));

    let user;
    try {
        user = await authService.registerFirstAdmin({ username, email, password });
    } catch (err) {
        if (err instanceof Error && err.message === 'Registration is closed') {
            throw createError('Registration is closed: ask an administrator to create your account', 403, 'REGISTRATION_CLOSED');
        }
        throw err;
    }

    // Log registration
    await loggingService.log({
        action: 'user.register',
        resource: 'user',
        resourceId: user.id.toString(),
        username: user.username,
        ipAddress: getClientIp(req),
        userAgent: req.get('user-agent') || undefined,
        level: 'info'
    });

    res.json({
        success: true,
        result: {
            message: 'User registered successfully',
            user
        }
    });
}));

// POST /api/users/login - Login user (rate-limited as defense-in-depth alongside bruteForceProtection)
router.post('/login', rateLimit('login', 10, 60_000), asyncHandler(async (req, res) => {
    const credentials = parseLoginCredentials(req.body);
    if (!credentials) {
        throw createError('Username and password are required', 400, 'MISSING_CREDENTIALS');
    }
    const { username, password } = credentials;
    const isCookie = wantsCookie(req);

    // Get client IP address (handles Docker/proxy headers)
    const clientIp = getClientIp(req);

    const attempt = await beginLogin(username, UserRepository.findByUsername(username), clientIp);

    let user: User;
    try {
        user = await authService.checkCredentials(username, password);
    } catch (error) {
        await attempt.failed();
        throw error;
    }

    // Two-factor: the password alone opens nothing and clears no failure count, the code comes next
    if (user.totp) {
        attempt.passed();
        await assertCodeUnlocked(user, clientIp);
        // Kept in the log: never followed by a sign-in, it means that someone else has the password
        await loggingService.log({
            action: 'user.login.code_pending',
            resource: 'user',
            resourceId: user.id.toString(),
            username: user.username,
            ipAddress: clientIp,
            userAgent: req.get('user-agent') || undefined,
            level: 'info'
        });
        res.json({ success: true, result: { challenge: createChallenge(user.id, sessionFingerprint(user)) } });
        return;
    }
    await signIn(req, res, user, attempt, isCookie);
}));

/** Every factor proven: opens the session, clears the failure counts, tells and logs it */
async function signIn(req: Request, res: Response, user: User, attempt: Attempt, isCookie: boolean): Promise<void> {
    const clientIp = getClientIp(req);
    // New address for this user (compared with the one before this login)
    const isNewIp = Boolean(user.lastLoginIp) && user.lastLoginIp !== clientIp;
    const result = authService.openSession(user, clientIp);
    attempt.signedIn();

    // Record metrics (aggregated, no username)
    metricsCollector.recordAuthLogin('success');
    await securityNotificationService.notifySuccessfulLogin(user.id, user.username, clientIp, isNewIp);
    await loggingService.log({
        action: 'user.login',
        resource: 'user',
        resourceId: user.id.toString(),
        username: user.username,
        ipAddress: clientIp,
        userAgent: req.get('user-agent') || undefined,
        level: 'info'
    });

    res.json({
        success: true,
        result: {
            ...giveSession(req, res, result.token, isCookie),
            user: result.user,
            message: 'Login successful'
        }
    });
}

// POST /api/users/login/code - Second step with two-factor: a code from the app or a recovery code
router.post('/login/code', rateLimit('loginCode', 10, 60_000), asyncHandler(async (req, res) => {
    const isCookie = wantsCookie(req);
    const token = textField(req.body, 'challenge', 64);
    const code = textField(req.body, 'code', CODE_MAX_LENGTH);
    const challenge = token ? findChallenge(token) : null;
    const user = challenge ? UserRepository.findById(challenge.userId) : null;
    // Password changed, two-factor removed or account disabled since the password was typed
    const stillValid = user?.enabled && user.totp && challenge?.fingerprint === sessionFingerprint(user);
    if (!token || !user || !stillValid) {
        throw createError('Sign-in expired, type your password again', 401, 'CHALLENGE_EXPIRED');
    }
    const clientIp = getClientIp(req);
    const attempt = await beginCode(user, clientIp);
    if (!code || !proveCode(user.id, code, attempt)) {
        failChallenge(token);
        await attempt.failed();
        throw createError('Wrong or expired code', 400, 'INVALID_CODE');
    }
    endChallenge(token);
    await signIn(req, res, user, attempt, isCookie);
}));

// POST /api/users/logout - Revoke current token
router.post('/logout', rateLimit('logout', 30, 60_000), requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
    authService.revokeToken(req.session!.token);
    if (req.session!.isCookie) clearSession(req, res);

    await loggingService.log({
        action: 'user.logout',
        resource: 'user',
        resourceId: req.user!.userId.toString(),
        username: req.user!.username,
        ipAddress: getClientIp(req),
        userAgent: req.get('user-agent') || undefined,
        level: 'info'
    });

    res.json({
        success: true,
        result: { message: 'Logged out successfully' }
    });
}));

// POST /api/users/ws-ticket - single-use ticket (30 s) to open a WebSocket
// without putting the session JWT in the URL
router.post('/ws-ticket', rateLimit('wsTicket', 60, 60_000), requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ success: true, result: { ticket: issueWsTicket(req.session!.token) } });
});

// GET /api/users/me - Get current user info
router.get('/me', rateLimit('me', 30, 60_000), requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = UserRepository.findById(req.user!.userId);
    
    if (!user) {
        throw createError('User not found', 404, 'USER_NOT_FOUND');
    }

    const { passwordHash: _, ...userWithoutPassword } = user;
    res.json({
        success: true,
        result: userWithoutPassword
    });
}));

// GET /api/users - Get all users (admin only)
router.get('/', requireAuth, requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const users = UserRepository.findAll();
    
    // Remove password hashes from response
    const usersWithoutPasswords = users.map(user => {
        const { passwordHash: _, ...userWithoutPassword } = user;
        return userWithoutPassword;
    });

    res.json({
        success: true,
        result: usersWithoutPasswords
    });
}), autoLog('user.list', 'user'));

// GET /api/users/:id - Get user by ID (admin only)
router.get('/:id', requireAuth, requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const userId = Number.parseInt(req.params.id, 10);
    
    if (Number.isNaN(userId)) {
        throw createError('Invalid user ID', 400, 'INVALID_USER_ID');
    }

    const user = UserRepository.findById(userId);
    
    if (!user) {
        throw createError('User not found', 404, 'USER_NOT_FOUND');
    }

    const { passwordHash: _, ...userWithoutPassword } = user;
    res.json({
        success: true,
        result: userWithoutPassword
    });
}), autoLog('user.get', 'user', (req) => req.params.id));

// POST /api/users - Create user (admin only)
router.post('/', requireAuth, requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { username, email, password, role } = req.body;

    refuse(validateUsername(username));

    refuse(validateEmail(email));

    refuse(validatePassword(password));

    const safeRole = ['admin', 'user'].includes(role) ? role : 'user';

    const user = await authService.register({
        username,
        email,
        password,
        role: safeRole
    });

    await loggingService.logUserAction(
        req.user!.userId,
        req.user!.username,
        'user.create',
        'user',
        {
            resourceId: user.id.toString(),
            details: { createdUsername: username, role: role || 'user' }
        }
    );

    res.json({
        success: true,
        result: {
            message: 'User created successfully',
            user
        }
    });
}), autoLog('user.create', 'user'));

/** The current password counts like a sign-in: a session left open must not be enough to guess it */
async function changePassword(req: AuthenticatedRequest, userId: number): Promise<void> {
    const account = UserRepository.findById(userId);
    if (!account) throw createError('User not found', 404, 'USER_NOT_FOUND');
    const attempt = await beginCode(account, getClientIp(req));
    try {
        await authService.changePassword(userId, textField(req.body, 'oldPassword', 72) ?? '', req.body.password);
    } catch (error) {
        if ((error as { code?: string }).code === 'WRONG_PASSWORD') await attempt.failed();
        else attempt.passed();
        throw error;
    }
    attempt.passed();
}

// PUT /api/users/:id - Update user (admin only, or self for non-sensitive fields)
router.put('/:id', rateLimit('update', 10, 60_000), requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const userId = Number.parseInt(req.params.id, 10);
    
    if (Number.isNaN(userId)) {
        throw createError('Invalid user ID', 400, 'INVALID_USER_ID');
    }

    const isAdmin = req.user!.role === 'admin';
    const isSelf = req.user!.userId === userId;

    if (!isAdmin && !isSelf) {
        throw createError('You can only update your own account', 403, 'FORBIDDEN');
    }

    const updateData: UpdateUserInput = {};
    
    // Non-admins can only update email, password, username, and avatar
    if (isAdmin) {
        if (req.body.email !== undefined) updateData.email = req.body.email;
        if (req.body.role !== undefined) updateData.role = req.body.role;
        if (req.body.enabled !== undefined) updateData.enabled = req.body.enabled;
        if (req.body.username !== undefined) updateData.username = req.body.username;
    }
    
    // Everyone can update their email, username, and avatar (same rules as account creation)
    if (req.body.email !== undefined) {
        refuse(validateEmail(req.body.email));
        updateData.email = req.body.email;
    }
    if (req.body.username !== undefined) {
        refuse(validateUsername(req.body.username));
        updateData.username = req.body.username;
    }
    if (req.body.avatar !== undefined) {
        refuse(validateAvatar(req.body.avatar));
        updateData.avatar = req.body.avatar; // Base64 data URI
    }
    if (updateData.role !== undefined && !['admin', 'user', 'viewer'].includes(updateData.role)) {
        throw createError('Invalid role', 400, 'INVALID_ROLE');
    }

    // Password change requires old password + validation.
    // It invalidates every existing token of that account (see authService.issueToken).
    let passwordChanged = false;
    if (req.body.password && req.body.oldPassword) {
        refuse(validatePassword(req.body.password));
        await changePassword(req, userId);
        passwordChanged = true;
    }

    const user = UserRepository.update(userId, updateData);
    
    if (!user) {
        throw createError('User not found', 404, 'USER_NOT_FOUND');
    }

    await loggingService.logUserAction(
        req.user!.userId,
        req.user!.username,
        'user.update',
        'user',
        {
            resourceId: userId.toString(),
            details: { updatedFields: Object.keys(updateData) }
        }
    );

    const { passwordHash: _, ...userWithoutPassword } = user;
    res.json({
        success: true,
        result: {
            message: 'User updated successfully',
            user: userWithoutPassword,
            // Own password changed: a fresh session, so that this one stays open
            ...(passwordChanged && isSelf ? giveSession(req, res, authService.issueToken(user), req.session!.isCookie) : {})
        }
    });
}), autoLog('user.update', 'user', (req) => req.params.id));

// DELETE /api/users/:id - Delete user (admin only)
router.delete('/:id', requireAuth, requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const userId = Number.parseInt(req.params.id, 10);
    
    if (Number.isNaN(userId)) {
        throw createError('Invalid user ID', 400, 'INVALID_USER_ID');
    }

    if (userId === req.user!.userId) {
        throw createError('You cannot delete your own account', 400, 'CANNOT_DELETE_SELF');
    }

    const deleted = UserRepository.delete(userId);
    
    if (!deleted) {
        throw createError('User not found', 404, 'USER_NOT_FOUND');
    }

    await loggingService.logUserAction(
        req.user!.userId,
        req.user!.username,
        'user.delete',
        'user',
        {
            resourceId: userId.toString()
        }
    );

    res.json({
        success: true,
        result: {
            message: 'User deleted successfully'
        }
    });
}), autoLog('user.delete', 'user', (req) => req.params.id));

export default router;

