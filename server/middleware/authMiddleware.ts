/**
 * Authentication middleware
 * 
 * Protects routes by verifying the session: cookie of the interface, or Bearer token
 */

import { Request, Response, NextFunction } from 'express';
import { authService } from '../services/authService.js';
import { clearSession, sentSession, type SentSession } from '../utils/sessionCookie.js';
import type { ApiError } from './errorHandler.js';

export interface AuthenticatedRequest extends Request {
    user?: {
        userId: number;
        username: string;
        role: 'admin' | 'user' | 'viewer';
    };
    /** Set by requireAuth with the user */
    session?: SentSession;
}

/**
 * Middleware to require authentication
 * Adds user info to request object if token is valid
 */
export const requireAuth = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
): Promise<void> => {
    let session: SentSession | null = null;
    try {
        session = sentSession(req);
        if (!session) {
            res.status(401).json({
                success: false,
                error: {
                    code: 'NO_TOKEN',
                    message: 'No authentication token provided'
                }
            });
            return;
        }

        // Token + account state (exists, enabled, same password); role from the DB
        req.user = await authService.authenticateSession(session.token);
        req.session = session;
        next();
    } catch (error) {
        const { message, code } = error instanceof Error ? error as ApiError : { message: 'Authentication failed', code: undefined };
        if (code === 'CROSS_ORIGIN') {
            res.status(403).json({ success: false, error: { code, message } });
            return;
        }
        // Expired or revoked: the browser has no use for it any more
        if (session?.isCookie) clearSession(req, res);
        res.status(401).json({
            success: false,
            error: {
                code: message === 'User account is disabled' ? 'USER_DISABLED' : 'AUTH_FAILED',
                message
            }
        });
    }
};

/**
 * Middleware to require admin role
 * Must be used after requireAuth
 */
export const requireAdmin = (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
): void => {
    if (!req.user) {
        res.status(401).json({
            success: false,
            error: {
                code: 'NOT_AUTHENTICATED',
                message: 'Authentication required'
            }
        });
        return;
    }

    if (req.user.role !== 'admin') {
        res.status(403).json({
            success: false,
            error: {
                code: 'FORBIDDEN',
                message: 'Admin access required'
            }
        });
        return;
    }

    next();
};

/**
 * Optional authentication middleware
 * Adds user info if token is present, but doesn't fail if missing
 */
export const optionalAuth = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const session = sentSession(req);
        if (session) req.user = await authService.authenticateSession(session.token);
    } catch {
        // Ignore errors for optional auth
    }
    
    next();
};

