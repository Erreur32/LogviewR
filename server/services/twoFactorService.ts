/**
 * Two-factor sign-in (TOTP) of the accounts: secret, recovery codes, and the challenge that links
 * the right password to the code typed next. Same design as BanviewR.
 *
 * The secret never goes through the User model: that object is sent to the interface.
 */

import { createHash, randomBytes } from 'node:crypto';
import { databasePath, getDatabase } from '../database/connection.js';
import { openSecret, SecretKeyError, sealSecret } from '../database/fieldEncryption.js';
import { createError } from '../middleware/errorHandler.js';
import { logger } from '../utils/logger.js';
import { newRecoveryCodes, newTotpSecret, normalizeRecoveryCode, OLD_RECOVERY_CODE_CHARS, RECOVERY_CODE_CHARS, verifyTotp } from '../utils/totp.js';

/** Time to type the code after the password, and wrong codes allowed on one challenge */
export const CHALLENGE_TTL_MS = 5 * 60_000;
export const CHALLENGE_MAX_ATTEMPTS = 5;
const MAX_CHALLENGES = 1000;
/** Time to type the first code of a setup: one left there must not wait for a lucky guess */
export const SETUP_TTL_MS = 10 * 60_000;

interface TotpRow { secret: string | null; enabledAt: number | null; lastStep: number | null }

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
/** The mark tells the long codes from those made before v0.24.1, which still work */
const LONG_CODE = 'v2:';
const recoveryHash = (code: string) => (code.length === RECOVERY_CODE_CHARS ? LONG_CODE : '') + sha256(code);

/** Start of each setup under way, kept in memory: after a restart it is simply started again */
const setups = new Map<number, number>();

function totpRow(userId: number): TotpRow | undefined {
    return getDatabase()
        .prepare('SELECT totp_secret AS secret, totp_enabled_at AS enabledAt, totp_last_step AS lastStep FROM users WHERE id = ?')
        .get(userId) as TotpRow | undefined;
}

/** Throws when the key file is lost: says what to do, the recovery codes do not need it */
function readSecret(userId: number, stored: string): string {
    try {
        return openSecret(databasePath(), userId, stored);
    } catch (error) {
        if (!(error instanceof SecretKeyError)) throw error;
        logger.error('TwoFactor', `${error.message}. Put this file back from a backup, or sign in with a recovery code and set two-factor up again`);
        throw createError('The server lost the key that reads the codes of the app: use a recovery code', 503, 'TWO_FACTOR_KEY_LOST');
    }
}

export function hasTwoFactor(userId: number): boolean {
    const row = totpRow(userId);
    return Boolean(row?.secret && row.enabledAt);
}

/** Changes at each activation or removal: part of the session fingerprint, so older sessions end */
export function sessionSalt(userId: number): string | null {
    const row = getDatabase().prepare('SELECT session_salt AS salt FROM users WHERE id = ?').get(userId) as { salt: string | null } | undefined;
    return row?.salt ?? null;
}

const newSalt = () => randomBytes(16).toString('hex');

/** Step 1: a new secret. It only counts once a first code proves the app has it. */
export function startSetup(userId: number): string {
    const secret = newTotpSecret();
    getDatabase().prepare('UPDATE users SET totp_secret = ?, totp_last_step = NULL WHERE id = ? AND totp_enabled_at IS NULL').run(sealSecret(databasePath(), userId, secret), userId);
    setups.set(userId, Date.now());
    return secret;
}

/** Step 2: the first code turns it on and gives the recovery codes. Null when the code is wrong. */
export function enableTwoFactor(userId: number, code: string): string[] | null {
    const row = totpRow(userId);
    if (!row?.secret || !setupPending(userId)) return null;
    const step = verifyTotp(readSecret(userId, row.secret), code, null);
    if (step === null) return null;
    setups.delete(userId);
    return getDatabase().transaction(() => {
        getDatabase().prepare('UPDATE users SET totp_enabled_at = ?, totp_last_step = ?, session_salt = ? WHERE id = ?').run(Date.now(), step, newSalt(), userId);
        return replaceRecoveryCodes(userId);
    })();
}

/** Setup started and waiting for its first code */
export function setupPending(userId: number): boolean {
    const row = totpRow(userId);
    const startedAt = setups.get(userId);
    return Boolean(row?.secret && !row.enabledAt && startedAt !== undefined && Date.now() - startedAt < SETUP_TTL_MS);
}

/** A code from the app, or a recovery code (used up). Says how it was proven, null when it was not. */
export function checkSecondFactor(userId: number, typed: string): 'totp' | 'recovery' | null {
    const row = totpRow(userId);
    if (!row?.secret || !row.enabledAt) return null;
    const code = normalizeRecoveryCode(typed);
    if (code.length !== RECOVERY_CODE_CHARS && code.length !== OLD_RECOVERY_CODE_CHARS) {
        const step = verifyTotp(readSecret(userId, row.secret), typed, row.lastStep);
        if (step === null) return null;
        getDatabase().prepare('UPDATE users SET totp_last_step = ? WHERE id = ?').run(step, userId);
        return 'totp';
    }
    const used = getDatabase().prepare('DELETE FROM recovery_codes WHERE user_id = ? AND code_hash = ?').run(userId, recoveryHash(code));
    return used.changes > 0 ? 'recovery' : null;
}

/** New recovery codes replace the old ones; shown once, only their hashes are kept */
export function replaceRecoveryCodes(userId: number): string[] {
    const codes = newRecoveryCodes();
    const db = getDatabase();
    db.transaction(() => {
        db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').run(userId);
        const insert = db.prepare('INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)');
        for (const code of codes) insert.run(userId, recoveryHash(normalizeRecoveryCode(code)));
    })();
    return codes;
}

export function recoveryCodesLeft(userId: number): number {
    return (getDatabase().prepare('SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ?').get(userId) as { n: number }).n;
}

/** Codes made before v0.24.1, shorter: the owner is advised to make new ones */
export function hasOldRecoveryCodes(userId: number): boolean {
    return getDatabase().prepare('SELECT 1 FROM recovery_codes WHERE user_id = ? AND code_hash NOT LIKE ?').get(userId, `${LONG_CODE}%`) !== undefined;
}

/** Back to the password alone. Every session of the account ends. */
export function removeTwoFactor(userId: number): void {
    const db = getDatabase();
    setups.delete(userId);
    db.transaction(() => {
        db.prepare('UPDATE users SET totp_secret = NULL, totp_enabled_at = NULL, totp_last_step = NULL, session_salt = ? WHERE id = ?').run(newSalt(), userId);
        db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').run(userId);
    })();
}

// ── Challenges: kept in memory like the lockout, a restart only asks for the password again ──

interface Challenge { userId: number; fingerprint: string; expiresAt: number; attempts: number }
const challenges = new Map<string, Challenge>();

/** The right password of an account with two-factor: what the browser sends back with the code */
export function createChallenge(userId: number, fingerprint: string, now = Date.now()): string {
    for (const [id, c] of challenges) {
        if (c.expiresAt <= now || challenges.size >= MAX_CHALLENGES) challenges.delete(id);
    }
    const token = randomBytes(32).toString('base64url');
    challenges.set(token, { userId, fingerprint, expiresAt: now + CHALLENGE_TTL_MS, attempts: 0 });
    return token;
}

export function findChallenge(token: string, now = Date.now()): Challenge | null {
    const challenge = challenges.get(token);
    if (challenge && challenge.expiresAt > now) return challenge;
    challenges.delete(token);
    return null;
}

/** A wrong code: after a few, the password must be typed again */
export function failChallenge(token: string): void {
    const challenge = challenges.get(token);
    if (challenge && ++challenge.attempts >= CHALLENGE_MAX_ATTEMPTS) challenges.delete(token);
}

export const endChallenge = (token: string) => challenges.delete(token);
