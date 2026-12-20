/**
 * Lockout around a sign-in, shared by the password step, the code step and the two-factor
 * settings: refuse while locked, count the attempt, tell the administrator.
 */

import type { User } from '../database/models/User.js';
import { clientNetwork } from '../mcp/ipAllowlist.js';
import { createError } from '../middleware/errorHandler.js';
import { logger } from '../utils/logger.js';
import { bruteForceProtection, codeLockKey, ipLockKey, loginLockKey, userLockKey } from './bruteForceProtection.js';
import { metricsCollector } from './metricsCollector.js';
import { securityNotificationService } from './securityNotificationService.js';
import { checkSecondFactor } from './twoFactorService.js';

type Account = Pick<User, 'id' | 'username' | 'lastLoginIp'>;

async function refuse(key: string, username: string, clientIp?: string): Promise<never> {
    const minutes = Math.ceil(bruteForceProtection.getRemainingLockoutTime(key) / 60);
    if (key.startsWith('ip:')) {
        metricsCollector.recordIpBlocked();
        await securityNotificationService.notifyIpBlocked(clientIp ?? 'unknown', 'Too many failed login attempts', minutes);
        throw createError(`IP address blocked due to too many failed attempts. Please try again in ${minutes} minutes.`, 429, 'IP_BLOCKED', { minutes });
    }
    metricsCollector.recordAuthLogin('blocked');
    await securityNotificationService.notifyBlockedLogin(username, clientIp, `Account temporarily locked. Try again in ${minutes} minutes.`);
    throw createError(`Too many failed login attempts. Please try again in ${minutes} minutes.`, 429, 'ACCOUNT_LOCKED', { minutes });
}

/** Counted as a failure as soon as it begins; what happens next says what becomes of the count */
export interface Attempt {
    /** Wrong: the count stays */
    failed(): Promise<void>;
    /** Right, but not the whole sign-in: this attempt is taken back, the earlier failures stay */
    passed(): void;
    /** Every factor proven: the counts of the account are cleared. Never the one of the address,
     *  or one account would be enough to guess the passwords of the others without end. */
    signedIn(): void;
}

/**
 * The address the account last signed in from is not held back by the lock of the whole account (only
 * by its own): otherwise anyone could keep the admin out just by failing logins with that name.
 */
async function begin(username: string, account: Account | null | undefined, clientIp: string | undefined, codeKeys: string[]): Promise<Attempt> {
    const ip = clientIp ?? 'unknown';
    const pair = loginLockKey(username, ip);
    const whole = userLockKey(username);
    const keys = [...codeKeys, pair, ipLockKey(ip), whole];
    const isKnownAddress = Boolean(account?.lastLoginIp) && clientNetwork(account!.lastLoginIp!) === clientNetwork(ip);
    const locked = bruteForceProtection.reserve(keys, isKnownAddress ? whole : undefined);
    if (locked) return refuse(locked, username, clientIp);
    return {
        async failed() {
            const count = bruteForceProtection.failuresOf(codeKeys[0] ?? pair);
            logger.warn('BruteForce', `Failed login attempt #${count} for ${username} from ${ip}`);
            await securityNotificationService.notifyFailedLogin(username, clientIp, count);
            const reached = keys.find((key) => bruteForceProtection.isBlocked(key));
            if (reached) await securityNotificationService.notifyBlockedLogin(username, clientIp, `Locked after ${bruteForceProtection.failuresOf(reached)} failed attempts (${reached})`);
        },
        passed: () => bruteForceProtection.release(keys),
        signedIn() {
            bruteForceProtection.release([ipLockKey(ip)]);
            bruteForceProtection.clear([...codeKeys, pair, whole]);
        }
    };
}

/** Checks a code. One that the server cannot read (key file lost) is not a wrong one. */
export function proveCode(userId: number, code: string, attempt: Attempt): boolean {
    try {
        return checkSecondFactor(userId, code) !== null;
    } catch (error) {
        attempt.passed();
        throw error;
    }
}

export const beginLogin = (username: string, account: Account | null, clientIp?: string): Promise<Attempt> => begin(username, account, clientIp, []);

/** A code, or the password asked again before a change: too many wrong ones hold from every address */
export const beginCode = (user: Account, clientIp?: string): Promise<Attempt> => begin(user.username, user, clientIp, [codeLockKey(user.id)]);

/** Too many wrong codes: the right password does not lift it */
export async function assertCodeUnlocked(user: Account, clientIp?: string): Promise<void> {
    const key = codeLockKey(user.id);
    if (bruteForceProtection.isBlocked(key)) await refuse(key, user.username, clientIp);
}
