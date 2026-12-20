/**
 * Lockout around a sign-in, shared by the password step, the code step and the two-factor
 * settings: refuse while locked, count the failures, tell the administrator.
 */

import type { User } from '../database/models/User.js';
import { createError } from '../middleware/errorHandler.js';
import { bruteForceProtection, codeLockKey, ipLockKey, userLockKey } from './bruteForceProtection.js';
import { metricsCollector } from './metricsCollector.js';
import { securityNotificationService } from './securityNotificationService.js';

type Account = Pick<User, 'id' | 'username'>;

const minutesLeft = (key: string) => Math.ceil(bruteForceProtection.getRemainingLockoutTime(key) / 60);

async function refuseLockedAccount(key: string, username: string, clientIp?: string): Promise<never> {
    metricsCollector.recordAuthLogin('blocked');
    const minutes = minutesLeft(key);
    await securityNotificationService.notifyBlockedLogin(username, clientIp, `Account temporarily locked. Try again in ${minutes} minutes.`);
    throw createError(`Too many failed login attempts. Please try again in ${minutes} minutes.`, 429, 'ACCOUNT_LOCKED', { minutes });
}

/**
 * The address the account last signed in from is not held back by a username lock (only by its own
 * IP lock): otherwise anyone could keep the admin locked out just by failing logins with that name.
 */
export async function assertAccountUnlocked(username: string, clientIp?: string, lastIp?: string): Promise<void> {
    const key = userLockKey(username);
    if (bruteForceProtection.isBlocked(key) && !(clientIp && clientIp === lastIp)) await refuseLockedAccount(key, username, clientIp);
}

/** Too many wrong codes: held back from every address, the right password does not lift it */
export async function assertCodeUnlocked(user: Account, clientIp?: string): Promise<void> {
    const key = codeLockKey(user.id);
    if (bruteForceProtection.isBlocked(key)) await refuseLockedAccount(key, user.username, clientIp);
}

export async function assertAddressUnlocked(clientIp?: string): Promise<void> {
    if (!clientIp) return;
    const key = ipLockKey(clientIp);
    if (!bruteForceProtection.isBlocked(key)) return;
    metricsCollector.recordIpBlocked();
    const minutes = minutesLeft(key);
    await securityNotificationService.notifyIpBlocked(clientIp, 'Too many failed login attempts', minutes);
    throw createError(`IP address blocked due to too many failed attempts. Please try again in ${minutes} minutes.`, 429, 'IP_BLOCKED', { minutes });
}

/** Counted before anything is awaited, so parallel requests cannot slip under the limit */
async function recordFailure(key: string, username: string, clientIp?: string): Promise<void> {
    const nowBlocked = bruteForceProtection.recordFailedAttempt(key, clientIp);
    if (clientIp) bruteForceProtection.recordFailedAttempt(ipLockKey(clientIp), clientIp);
    const { count } = bruteForceProtection.getStats(key);
    await securityNotificationService.notifyFailedLogin(username, clientIp, count);
    if (nowBlocked) await securityNotificationService.notifyBlockedLogin(username, clientIp, `Account locked after ${count} failed attempts`);
}

export const recordLoginFailure = (username: string, clientIp?: string) => recordFailure(userLockKey(username), username, clientIp);
export const recordCodeFailure = (user: Account, clientIp?: string) => recordFailure(codeLockKey(user.id), user.username, clientIp);

export const clearCodeFailures = (user: Account) => bruteForceProtection.recordSuccessfulAttempt(codeLockKey(user.id));

/** Fully signed in, every factor proven */
export function clearLoginFailures(user: Account, clientIp?: string): void {
    bruteForceProtection.recordSuccessfulAttempt(userLockKey(user.username));
    clearCodeFailures(user);
    if (clientIp) bruteForceProtection.recordSuccessfulAttempt(ipLockKey(clientIp));
}
