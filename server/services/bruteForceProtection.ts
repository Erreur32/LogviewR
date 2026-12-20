/**
 * Failed sign-ins and the locks they cause, kept in the database: a restart clears nothing.
 *
 * An attempt is counted before it is checked, then taken back when it was right: requests sent
 * together cannot slip under the limit. better-sqlite3 is synchronous, so a check and its count are
 * one step.
 */

import { getDatabase } from '../database/connection.js';
import { AppConfigRepository } from '../database/models/AppConfig.js';
import { clientNetwork } from '../mcp/ipAllowlist.js';
import { logger } from '../utils/logger.js';

const CONFIG_KEY = 'login_lockout';
const MINUTE_MS = 60_000;

/** Failures of one address, all accounts together, and of one account from everywhere */
export const MAX_PER_ADDRESS = 20;
export const MAX_PER_ACCOUNT = 100;

interface LockoutConfig {
    /** Failures of one account from one address, and wrong codes of an account */
    maxAttempts: number;
    /** In minutes */
    lockoutDuration: number;
    /** In minutes, from the first failure */
    trackingWindow: number;
}

const DEFAULTS: LockoutConfig = { maxAttempts: 5, lockoutDuration: 15, trackingWindow: 30 };

/**
 * Keys, also listed to the administrator. Each kind has its prefix: a username that looks like an
 * address must not lock that address. An IPv6 client counts by its /64.
 */
export const loginLockKey = (username: string, ip: string): string => `login:${clientNetwork(ip)} ${username}`;
export const ipLockKey = (ip: string): string => `ip:${clientNetwork(ip)}`;
export const userLockKey = (username: string): string => `user:${username}`;
/**
 * Wrong two-factor codes: only someone who has the password or an open session can add to it, so nobody is exempt.
 * By account number: a new username must not start a new count.
 */
export const codeLockKey = (userId: number): string => `code:${userId}`;

export interface BlockedIdentifier {
    identifier: string;
    count: number;
    blockedUntil: number;
    /** In seconds */
    remainingTime: number;
}

interface Row { count: number; first_at: number; blocked_until: number | null }

class BruteForceProtectionService {
    private limitOf(key: string): number {
        if (key.startsWith('ip:')) return MAX_PER_ADDRESS;
        return key.startsWith('user:') ? MAX_PER_ACCOUNT : this.getConfig().maxAttempts;
    }

    getConfig(): LockoutConfig {
        try {
            const { maxAttempts, lockoutDuration } = { ...DEFAULTS, ...JSON.parse(AppConfigRepository.get(CONFIG_KEY) ?? '{}') as Partial<LockoutConfig> };
            return { ...DEFAULTS, maxAttempts, lockoutDuration };
        } catch {
            return { ...DEFAULTS };
        }
    }

    /** Bounds are checked by the route */
    setConfig({ maxAttempts, lockoutDuration }: Pick<LockoutConfig, 'maxAttempts' | 'lockoutDuration'>): void {
        AppConfigRepository.set(CONFIG_KEY, JSON.stringify({ maxAttempts, lockoutDuration }));
        logger.info('BruteForce', `Configuration updated: maxAttempts=${maxAttempts}, lockoutDuration=${lockoutDuration}min`);
    }

    /** Row still worth something: a lock lasts to its end, a count for the tracking window */
    private live(key: string, now: number): Row | undefined {
        const row = getDatabase().prepare('SELECT count, first_at, blocked_until FROM login_failures WHERE key = ?').get(key) as Row | undefined;
        if (!row) return undefined;
        const end = row.blocked_until ?? row.first_at + DEFAULTS.trackingWindow * MINUTE_MS;
        return end > now ? row : undefined;
    }

    /**
     * Counts one attempt on every key, unless one of them is locked: that key is returned and nothing
     * is counted. A lock on `exempt` does not stop the attempt.
     */
    reserve(keys: string[], exempt?: string, now = Date.now()): string | null {
        const db = getDatabase();
        return db.transaction(() => {
            const locked = keys.find((key) => key !== exempt && this.live(key, now)?.blocked_until);
            if (locked) return locked;
            const { lockoutDuration } = this.getConfig();
            for (const key of keys) {
                const row = this.live(key, now);
                const count = (row?.count ?? 0) + 1;
                const blockedUntil = row?.blocked_until ?? (count >= this.limitOf(key) ? now + lockoutDuration * MINUTE_MS : null);
                db.prepare('INSERT OR REPLACE INTO login_failures (key, count, first_at, blocked_until) VALUES (?, ?, ?, ?)')
                    .run(key, count, row?.first_at ?? now, blockedUntil);
            }
            return null;
        }).immediate();
    }

    /** Takes back an attempt that was right: the failures before it stay, so does a lock they caused */
    release(keys: string[]): void {
        const db = getDatabase();
        db.transaction(() => {
            for (const key of keys) {
                db.prepare('UPDATE login_failures SET count = count - 1, blocked_until = CASE WHEN count - 1 < ? THEN NULL ELSE blocked_until END WHERE key = ?')
                    .run(this.limitOf(key), key);
                db.prepare('DELETE FROM login_failures WHERE key = ? AND count <= 0').run(key);
            }
        }).immediate();
    }

    clear(keys: string[]): void {
        for (const key of keys) getDatabase().prepare('DELETE FROM login_failures WHERE key = ?').run(key);
    }

    isBlocked(key: string, now = Date.now()): boolean {
        return Boolean(this.live(key, now)?.blocked_until);
    }

    failuresOf(key: string, now = Date.now()): number {
        return this.live(key, now)?.count ?? 0;
    }

    /** In seconds, 0 when not locked */
    getRemainingLockoutTime(key: string, now = Date.now()): number {
        return Math.max(0, Math.ceil(((this.live(key, now)?.blocked_until ?? now) - now) / 1000));
    }

    /** Unlocked by an administrator */
    unblock(key: string): boolean {
        const { changes } = getDatabase().prepare('DELETE FROM login_failures WHERE key = ?').run(key);
        if (changes > 0) logger.info('BruteForce', `Manually unblocked ${key}`);
        return changes > 0;
    }

    getBlockedIdentifiers(now = Date.now()): BlockedIdentifier[] {
        return (getDatabase().prepare('SELECT key, count, blocked_until AS blockedUntil FROM login_failures WHERE blocked_until > ? ORDER BY blocked_until DESC')
            .all(now) as { key: string; count: number; blockedUntil: number }[])
            .map(({ key, count, blockedUntil }) => ({ identifier: key, count, blockedUntil, remainingTime: Math.ceil((blockedUntil - now) / 1000) }));
    }

    /** Removes what no longer counts */
    cleanup(now = Date.now()): void {
        getDatabase().prepare('DELETE FROM login_failures WHERE COALESCE(blocked_until, first_at + ?) <= ?').run(DEFAULTS.trackingWindow * MINUTE_MS, now);
    }
}

export const bruteForceProtection = new BruteForceProtectionService();

// unref: never keeps the process alive on its own (tests, shutdown)
setInterval(() => {
    try {
        bruteForceProtection.cleanup();
    } catch (error) {
        logger.error('BruteForce', 'Cleanup failed:', error);
    }
}, 5 * MINUTE_MS).unref();
