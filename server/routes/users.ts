/**
 * User management routes
 * 
 * Handles user CRUD operations and authentication
 */

import { Router } from 'express';
import expressRateLimit from 'express-rate-limit';
import { authService } from '../services/authService.js';
import { UserRepository, type CreateUserInput, type UpdateUserInput } from '../database/models/User.js';
import { loggingService } from '../services/loggingService.js';
import { asyncHandler, createError } from '../middleware/errorHandler.js';
import { requireAuth, requireAdmin, type AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { autoLog } from '../middleware/loggingMiddleware.js';
import { bruteForceProtection, userLockKey, ipLockKey } from '../services/bruteForceProtection.js';
import { securityNotificationService } from '../services/securityNotificationService.js';
import { getClientIp } from '../utils/getClientIp.js';
import { resolveClientIp } from '../utils/clientIp.js';
import { metricsCollector } from '../services/metricsCollector.js';
import { parseLoginCredentials } from '../utils/loginInput.js';
import { issueWsTicket } from '../services/wsTicketService.js';

const router = Router();

// ── Rate limiters for the users endpoints ─────────────────────────────────────
// express-rate-limit keyed by a fixed route name + the spoof-resistant client IP: the key never
// depends on the request path (an attacker could otherwise grow the store with one entry per URL)
// and expired entries are evicted by the library's store.
function rateLimit(name: string, maxReq: number, windowMs: number) {
    return expressRateLimit({
        windowMs,
        limit: maxReq,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        keyGenerator: (req) => `${name}:${resolveClientIp(req)}`,
        validate: { trustProxy: false, keyGeneratorIpFallback: false },
        message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again later' } },
    });
}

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

    // Get client IP address (handles Docker/proxy headers)
    const clientIp = getClientIp(req);

    // Read before login() updates it: last address this account signed in from
    const knownUser = UserRepository.findByUsername(username);
    const lastIp = knownUser?.lastLoginIp;
    const userKey = userLockKey(username);
    const ipKey = clientIp ? ipLockKey(clientIp) : undefined;

    // Check brute force protection for username. The address the account last signed in from
    // is not held back by a username lock (only by its own IP lock): otherwise anyone could keep
    // the admin locked out just by failing logins with that username.
    if (bruteForceProtection.isBlocked(userKey) && !(clientIp && lastIp && clientIp === lastIp)) {
        metricsCollector.recordAuthLogin('blocked');
        const remainingTime = bruteForceProtection.getRemainingLockoutTime(userKey);
        await securityNotificationService.notifyBlockedLogin(
            username,
            clientIp,
            `Account temporarily locked. Try again in ${Math.ceil(remainingTime / 60)} minutes.`
        );
        throw createError(
            `Too many failed login attempts. Please try again in ${Math.ceil(remainingTime / 60)} minutes.`,
            429,
            'ACCOUNT_LOCKED',
            { minutes: Math.ceil(remainingTime / 60) }
        );
    }

    // Check brute force protection for IP address
    if (clientIp && ipKey && bruteForceProtection.isBlocked(ipKey)) {
        metricsCollector.recordIpBlocked();
        const remainingTime = bruteForceProtection.getRemainingLockoutTime(ipKey);
        await securityNotificationService.notifyIpBlocked(
            clientIp,
            'Too many failed login attempts',
            Math.ceil(remainingTime / 60)
        );
        throw createError(
            `IP address blocked due to too many failed attempts. Please try again in ${Math.ceil(remainingTime / 60)} minutes.`,
            429,
            'IP_BLOCKED',
            { minutes: Math.ceil(remainingTime / 60) }
        );
    }

    try {
        // Attempt login
        const result = await authService.login(username, password, clientIp);

        // Success - reset brute force counters
        bruteForceProtection.recordSuccessfulAttempt(userKey);
        if (ipKey) {
            bruteForceProtection.recordSuccessfulAttempt(ipKey);
        }

        // New address for this user (compared with the one before this login)
        const isNewIp = Boolean(lastIp) && lastIp !== clientIp;

        // Record metrics (aggregated, no username)
        metricsCollector.recordAuthLogin('success');

        // Notify successful login
        await securityNotificationService.notifySuccessfulLogin(
            result.user.id,
            result.user.username,
            clientIp,
            isNewIp
        );

        // Log login
        await loggingService.log({
            action: 'user.login',
            resource: 'user',
            resourceId: result.user.id.toString(),
            username: result.user.username,
            ipAddress: clientIp,
            userAgent: req.get('user-agent') || undefined,
            level: 'info'
        });

        res.json({
            success: true,
            result: {
                token: result.token,
                user: result.user,
                message: 'Login successful'
            }
        });
    } catch (error) {
        // Login failed - record failed attempt
        const wasBlocked = bruteForceProtection.recordFailedAttempt(userKey, clientIp);
        const stats = bruteForceProtection.getStats(userKey);
        
        await securityNotificationService.notifyFailedLogin(
            username,
            clientIp,
            stats.count
        );

        // Also record IP-based attempt
        if (ipKey) {
            bruteForceProtection.recordFailedAttempt(ipKey, clientIp);
        }

        // If account is now blocked, notify
        if (wasBlocked) {
            await securityNotificationService.notifyBlockedLogin(
                username,
                clientIp,
                `Account locked after ${stats.count} failed attempts`
            );
        }

        // Re-throw the original error
        throw error;
    }
}));

// POST /api/users/logout - Revoke current token
router.post('/logout', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.substring(7);
        authService.revokeToken(token);
    }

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
    // requireAuth has already checked this Bearer header
    const token = (req.headers.authorization ?? '').substring(7);
    res.json({ success: true, result: { ticket: issueWsTicket(token) } });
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
        await authService.changePassword(userId, req.body.oldPassword, req.body.password);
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
            // Own password changed: hand back a fresh token so this session stays open
            ...(passwordChanged && isSelf ? { token: authService.issueToken(user) } : {})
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

