/**
 * Authentication middleware
 * 
 * Protects routes by verifying JWT tokens
 */

import { Request, Response, NextFunction } from 'express';
import { authService } from '../services/authService.js';

export interface AuthenticatedRequest extends Request {
    user?: {
        userId: number;
        username: string;
        role: 'admin' | 'user' | 'viewer';
    };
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
    try {
        // Get token from Authorization header
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            res.status(401).json({
                success: false,
                error: {
                    code: 'NO_TOKEN',
                    message: 'No authentication token provided'
                }
            });
            return;
        }

        const token = authHeader.substring(7); // Remove 'Bearer ' prefix

        // Token + account state (exists, enabled, same password); role from the DB
        req.user = await authService.authenticateSession(token);
        next();
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Authentication failed';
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
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith('Bearer ')) {
            req.user = await authService.authenticateSession(authHeader.substring(7));
        }
    } catch {
        // Ignore errors for optional auth
    }
    
    next();
};

