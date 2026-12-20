/**
 * Authentication service
 * 
 * Handles user authentication using JWT tokens and bcrypt for password hashing
 */

import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import { UserRepository, type User, type CreateUserInput } from '../database/models/User.js';
import { logger } from '../utils/logger.js';
import crypto from 'node:crypto';
import { getDatabase } from '../database/connection.js';
import { createError } from '../middleware/errorHandler.js';
import { sessionSalt } from './twoFactorService.js';

/** `openssl rand -base64 32` gives 44 characters; anything under 32 is easy to brute-force offline */
export const MIN_JWT_SECRET_LENGTH = 32;

export interface LoginResult {
    token: string;
    user: Omit<User, 'passwordHash'>;
}

export interface TokenPayload {
    userId: number;
    username: string;
    role: string;
    /** See sessionFingerprint */
    pwv?: string;
}

export interface SessionUser {
    userId: number;
    username: string;
    role: 'admin' | 'user' | 'viewer';
}

/**
 * Short, non-reversible fingerprint embedded in JWTs: a new password, or two-factor turned on or
 * off, ends the sessions opened before. Accounts that never used two-factor have no salt.
 */
export function sessionFingerprint(user: Pick<User, 'id' | 'passwordHash'>): string {
    const salt = sessionSalt(user.id);
    return crypto.createHash('sha256').update(salt ? `${user.passwordHash}:${salt}` : user.passwordHash).digest('hex').slice(0, 16);
}

export class AuthService {
    private jwtSecret: string;
    private jwtExpiresIn: string;
    private secretFromEnv = false;
    /** In-memory blacklist for revoked tokens (token → expiry timestamp) */
    private revokedTokens = new Map<string, number>();

    constructor() {
        const defaultSecrets = [
            'change-me-in-production-please-use-strong-secret',
            'dev_secret_change_in_production'
        ];
        const envSecret = process.env.JWT_SECRET;

        if (envSecret && !defaultSecrets.includes(envSecret)) {
            // Explicit valid secret provided via env — use it
            this.jwtSecret = envSecret;
            this.secretFromEnv = true;
            if (this.isJwtSecretWeak()) {
                logger.warn('Auth', `JWT_SECRET is shorter than ${MIN_JWT_SECRET_LENGTH} characters: use \`openssl rand -base64 32\`.`);
            }
        } else {
            // No env secret (or default placeholder) — persist a generated one in the DB
            // so it survives container restarts without requiring env var configuration
            this.jwtSecret = this.getOrCreatePersistedSecret();
            if (!envSecret || defaultSecrets.includes(envSecret)) {
                logger.warn('Auth', 'JWT_SECRET not set — using auto-generated secret persisted in database.');
                logger.warn('Auth', 'Set JWT_SECRET in .env for full control over token invalidation.');
            }
        }

        // Load JWT expiration from database, fallback to environment variable, then default
        this.jwtExpiresIn = this.getJwtExpiresIn();

        // Load persisted revoked tokens from database
        this.loadRevokedTokens();

        // Periodically clean up expired entries from the token blacklist (every 10 min).
        // unref(): background maintenance timer — must not keep the process (or test runner) alive.
        setInterval(() => this.cleanupRevokedTokens(), 10 * 60 * 1000).unref();
    }

    /**
     * Get persisted JWT secret from database, or generate and store a new one.
     * This ensures the same secret is reused across container restarts.
     */
    private getOrCreatePersistedSecret(): string {
        try {
            const db = getDatabase();
            const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get('jwt_secret_generated') as { value: string } | undefined;
            if (row?.value) {
                return row.value;
            }
            // First run — generate and persist
            const generated = crypto.randomBytes(48).toString('base64');
            db.prepare(`INSERT INTO app_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`)
                .run('jwt_secret_generated', generated);
            return generated;
        } catch {
            // DB not ready yet (startup race) — generate ephemeral secret; will be replaced on next call
            return crypto.randomBytes(48).toString('base64');
        }
    }

    /**
     * Get JWT expiration time from database or environment variable
     * Priority: Database > Environment Variable > Default (7d)
     */
    private getJwtExpiresIn(): string {
        try {
            const db = getDatabase();
            const stmt = db.prepare('SELECT value FROM app_config WHERE key = ?');
            const result = stmt.get('jwt_expires_in') as { value: string } | undefined;
            
            if (result && result.value) {
                return result.value;
            }
        } catch (error) {
            // Database might not be initialized yet, fallback to env var
            logger.debug('Auth', 'Could not read jwt_expires_in from database, using environment variable or default');
        }
        
        return process.env.JWT_EXPIRES_IN || '7d';
    }

    /**
     * Update JWT expiration time in database
     * This will apply to new tokens only (existing tokens keep their expiration)
     */
    updateJwtExpiresIn(expiresIn: string): void {
        // Validate format (should be like "7d", "24h", "30m", etc.)
        const validFormat = /^\d+[smhd]$/i.test(expiresIn);
        if (!validFormat) {
            throw new Error('Invalid JWT expiration format. Use format like "7d", "24h", "30m", "60s"');
        }

        try {
            const db = getDatabase();
            const stmt = db.prepare(`
                INSERT INTO app_config (key, value, updated_at)
                VALUES (?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
            `);
            stmt.run('jwt_expires_in', expiresIn);
            
            // Update the instance variable for new tokens
            this.jwtExpiresIn = expiresIn;
            
            logger.info('Auth', `JWT expiration time updated to: ${expiresIn}`);
        } catch (error) {
            logger.error('Auth', `Failed to update JWT expiration time: ${error}`);
            throw error;
        }
    }

    /**
     * Get current JWT expiration time
     */
    getCurrentJwtExpiresIn(): string {
        return this.jwtExpiresIn;
    }

    /**
     * Hash a password using bcrypt
     */
    private dummyHashPromise: Promise<string> | null = null;
    /** A real bcrypt hash of a random string, compared against when the username does not exist */
    private dummyHash(): Promise<string> {
        this.dummyHashPromise ??= this.hashPassword(crypto.randomBytes(16).toString('hex'));
        return this.dummyHashPromise;
    }

    async hashPassword(password: string): Promise<string> {
        const saltRounds = 10;
        return bcrypt.hash(password, saltRounds);
    }

    /**
     * True only when JWT_SECRET comes from the environment and is too short to resist guessing.
     * Unset or placeholder values are replaced by a random 48-byte secret stored in the DB: strong.
     */
    isJwtSecretWeak(): boolean {
        return this.secretFromEnv && this.jwtSecret.length < MIN_JWT_SECRET_LENGTH;
    }

    /**
     * Verify a password against a hash
     */
    async verifyPassword(password: string, hash: string): Promise<boolean> {
        return bcrypt.compare(password, hash);
    }

    /**
     * Register a new user
     */
    /**
     * Create the very first account (admin). Refused once any user exists: the
     * emptiness check and the insert are one SQL statement, so two concurrent
     * requests cannot both become admin.
     */
    async registerFirstAdmin(input: Omit<CreateUserInput, 'role'>): Promise<Omit<User, 'passwordHash'>> {
        if (UserRepository.count() > 0) throw new Error('Registration is closed');
        const passwordHash = await this.hashPassword(input.password);
        const user = UserRepository.createFirst({ ...input, role: 'admin' }, passwordHash);
        if (!user) throw new Error('Registration is closed');
        const { passwordHash: _, ...userWithoutPassword } = user;
        return userWithoutPassword;
    }

    async register(input: CreateUserInput): Promise<Omit<User, 'passwordHash'>> {
        // Check if username already exists
        if (UserRepository.usernameExists(input.username)) {
            throw new Error('Username already exists');
        }

        // Check if email already exists
        if (UserRepository.emailExists(input.email)) {
            throw new Error('Email already exists');
        }

        // Hash password
        const passwordHash = await this.hashPassword(input.password);

        // Create user
        const user = UserRepository.create(input, passwordHash);

        // Return user without password hash
        const { passwordHash: _, ...userWithoutPassword } = user;
        return userWithoutPassword;
    }

    /**
     * First factor: the account of a right username and password. Opens nothing by itself.
     */
    async checkCredentials(username: string, password: string): Promise<User> {
        // Find user by username. Unknown user and wrong password take the same time and give the
        // same answer (a bcrypt compare runs either way), and "disabled" is only told to someone
        // who knows the password: no account enumeration.
        const user = UserRepository.findByUsername(username);
        const valid = await this.verifyPassword(password, user?.passwordHash ?? (await this.dummyHash()));
        if (!user || !valid) {
            throw createError('Invalid credentials', 401, 'INVALID_CREDENTIALS');
        }

        if (!user.enabled) {
            throw createError('User account is disabled', 403, 'ACCOUNT_DISABLED');
        }
        return user;
    }

    /** Password alone: refused for an account with two-factor, which needs its code too */
    async login(username: string, password: string, ipAddress?: string): Promise<LoginResult> {
        const user = await this.checkCredentials(username, password);
        if (user.totp) throw createError('A two-factor code is required', 403, 'CODE_REQUIRED');
        return this.openSession(user, ipAddress);
    }

    /** Session of an account whose factors are all proven */
    openSession(user: User, ipAddress?: string): LoginResult {
        // Update last login and IP
        UserRepository.updateLastLogin(user.id, ipAddress);

        // Return token and user (without password hash)
        const { passwordHash: _, ...userWithoutPassword } = user;
        return {
            token: this.issueToken(user),
            user: userWithoutPassword
        };
    }

    /**
     * Sign a JWT for a user. It carries a fingerprint of the current password hash,
     * so changing the password invalidates every token issued before.
     */
    issueToken(user: User): string {
        const payload: TokenPayload = {
            userId: user.id,
            username: user.username,
            role: user.role,
            pwv: sessionFingerprint(user)
        };
        return jwt.sign(payload, this.jwtSecret, {
            algorithm: 'HS256',
            expiresIn: this.jwtExpiresIn
        } as jwt.SignOptions);
    }

    /**
     * Load persisted revoked tokens from database into memory on startup.
     * Expired tokens are cleaned up immediately.
     */
    private loadRevokedTokens(): void {
        try {
            const db = getDatabase();
            const now = Date.now();
            // Remove expired tokens from DB
            db.prepare('DELETE FROM revoked_tokens WHERE expires_at < ?').run(now);
            // Load remaining into memory
            const rows = db.prepare('SELECT token, expires_at FROM revoked_tokens').all() as { token: string; expires_at: number }[];
            for (const row of rows) {
                this.revokedTokens.set(row.token, row.expires_at);
            }
            if (rows.length > 0) {
                logger.info('Auth', `Loaded ${rows.length} revoked token(s) from database`);
            }
        } catch {
            logger.debug('Auth', 'Could not load revoked tokens from database (table may not exist yet)');
        }
    }

    /**
     * Revoke a token (add to blacklist until it naturally expires).
     * Persisted in database so revocation survives container restarts.
     */
    revokeToken(token: string): void {
        let expiry: number;
        try {
            const decoded = jwt.decode(token) as { exp?: number } | null;
            expiry = decoded?.exp ? decoded.exp * 1000 : Date.now() + 7 * 24 * 3600 * 1000;
        } catch {
            // If token can't be decoded, blacklist with 7d TTL
            expiry = Date.now() + 7 * 24 * 3600 * 1000;
        }
        this.revokedTokens.set(token, expiry);
        // Persist to database
        try {
            const db = getDatabase();
            db.prepare('INSERT OR REPLACE INTO revoked_tokens (token, expires_at) VALUES (?, ?)').run(token, expiry);
        } catch (err) {
            logger.warn('Auth', `Failed to persist revoked token to database: ${err}`);
        }
    }

    /**
     * Check if a token has been revoked
     */
    isRevoked(token: string): boolean {
        return this.revokedTokens.has(token);
    }

    /**
     * Remove expired entries from the revocation list (memory + database)
     */
    private cleanupRevokedTokens(): void {
        const now = Date.now();
        for (const [tok, expiry] of this.revokedTokens) {
            if (expiry < now) this.revokedTokens.delete(tok);
        }
        // Clean database too
        try {
            const db = getDatabase();
            db.prepare('DELETE FROM revoked_tokens WHERE expires_at < ?').run(now);
        } catch {
            // DB might not be ready
        }
    }

    /**
     * Verify JWT token and return payload
     */
    async verifyToken(token: string): Promise<TokenPayload> {
        // Check blacklist first
        if (this.isRevoked(token)) {
            throw new Error('Token has been revoked');
        }
        try {
            const payload = jwt.verify(token, this.jwtSecret, { algorithms: ['HS256'] }) as TokenPayload;
            return payload;
        } catch (error) {
            if (error instanceof jwt.TokenExpiredError) {
                throw new Error('Token expired');
            }
            if (error instanceof jwt.JsonWebTokenError) {
                throw new Error('Invalid token');
            }
            throw new Error('Token verification failed');
        }
    }

    /**
     * Verify a token AND the account behind it: the user must still exist, be enabled,
     * and have the same password as when the token was issued. Role and username come
     * from the database, never from the token, so a demotion applies at once.
     */
    async authenticateSession(token: string): Promise<SessionUser> {
        const payload = await this.verifyToken(token);
        const user = UserRepository.findById(payload.userId);
        if (!user) throw new Error('User not found');
        if (!user.enabled) throw new Error('User account is disabled');
        if (payload.pwv !== sessionFingerprint(user)) {
            throw new Error('Session expired, please log in again');
        }
        return { userId: user.id, username: user.username, role: user.role as SessionUser['role'] };
    }

    /**
     * Get user from token
     */
    async getUserFromToken(token: string): Promise<User | null> {
        try {
            const payload = await this.verifyToken(token);
            return UserRepository.findById(payload.userId);
        } catch {
            return null;
        }
    }

    /**
     * Change user password
     */
    async changePassword(userId: number, oldPassword: string, newPassword: string): Promise<boolean> {
        if (!newPassword || newPassword.length < 8) throw createError('Password must be at least 8 characters', 400, 'PASSWORD_TOO_SHORT');
        if (newPassword.length > 72) throw createError('Password cannot exceed 72 characters', 400, 'PASSWORD_TOO_LONG');

        const user = UserRepository.findById(userId);
        if (!user) {
            throw new Error('User not found');
        }

        // Verify old password
        const valid = await this.verifyPassword(oldPassword, user.passwordHash);
        if (!valid) {
            throw createError('Current password is incorrect', 400, 'WRONG_PASSWORD');
        }

        // Hash new password
        const newPasswordHash = await this.hashPassword(newPassword);

        // Update password
        UserRepository.update(userId, { password: newPasswordHash });
        return true;
    }
}

export const authService = new AuthService();

