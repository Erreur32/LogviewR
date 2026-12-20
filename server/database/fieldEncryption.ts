/**
 * Encryption of the two-factor secrets (AES-256-GCM), and key of the sessions. Both come from a file
 * next to the database, never in it: a copy of the database alone opens nothing.
 */

import type Database from 'better-sqlite3';
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

const PREFIX = 'v1:';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
export const KEY_FILE_NAME = 'secret.key';

/** The key file is missing, unreadable, or is not the one the secret was encrypted with */
export class SecretKeyError extends Error {}

const memoryKey = randomBytes(KEY_BYTES);

const keyFileOf = (dbPath: string): string => path.join(path.dirname(dbPath), KEY_FILE_NAME);

/** Read each time: a file put back in place works at once */
function readKey(dbPath: string): Buffer {
    if (dbPath === ':memory:') return memoryKey;
    const file = keyFileOf(dbPath);
    let key: Buffer;
    try {
        key = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64');
    } catch (error) {
        throw new SecretKeyError(`${file} cannot be read (${(error as NodeJS.ErrnoException).code})`);
    }
    if (key.length !== KEY_BYTES) throw new SecretKeyError(`${file} does not hold a valid key`);
    return key;
}

/** Made on the first use. A file already there is never replaced, even when it is wrong. */
function readOrCreateKey(dbPath: string): Buffer {
    const file = keyFileOf(dbPath);
    if (dbPath !== ':memory:' && !fs.existsSync(file)) {
        // Written apart, then linked under its name: never half written, never over another one
        // (random name: one left by a crash must not be in the way, a container gives the same pid again)
        const unfinished = `${file}.${randomBytes(6).toString('hex')}.tmp`;
        fs.writeFileSync(unfinished, `${randomBytes(KEY_BYTES).toString('base64')}\n`, { mode: 0o600, flag: 'wx' });
        try {
            fs.linkSync(unfinished, file);
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        } finally {
            fs.unlinkSync(unfinished);
        }
    }
    return readKey(dbPath);
}

/** Signs the sessions when JWT_SECRET is not set. Derived: it says nothing of the key of the file. */
export function sessionKey(dbPath: string): string {
    return Buffer.from(hkdfSync('sha256', readOrCreateKey(dbPath), '', 'logviewr sessions', 48)).toString('base64');
}

/** Bound to its account: moved to another row, the text can no longer be read */
const boundTo = (userId: number): Buffer => Buffer.from(`totp:${userId}`);

export function sealSecret(dbPath: string, userId: number, secret: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', readOrCreateKey(dbPath), iv, { authTagLength: TAG_BYTES }).setAAD(boundTo(userId));
    const text = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), text]).toString('base64');
}

export function openSecret(dbPath: string, userId: number, stored: string): string {
    if (!stored.startsWith(PREFIX)) return stored; // in clear, until the next start
    const key = readKey(dbPath);
    const data = Buffer.from(stored.slice(PREFIX.length), 'base64');
    try {
        const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES })
            .setAAD(boundTo(userId))
            .setAuthTag(data.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
        return Buffer.concat([decipher.update(data.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8');
    } catch {
        throw new SecretKeyError(`${keyFileOf(dbPath)} is not the key this secret was encrypted with`);
    }
}

/** Secrets written in clear before the encryption */
export function encryptClearSecrets(database: Database.Database, dbPath: string): void {
    const rows = database.prepare('SELECT id, totp_secret AS secret FROM users WHERE totp_secret IS NOT NULL').all() as { id: number; secret: string }[];
    const clear = rows.filter(({ secret }) => !secret.startsWith(PREFIX));
    if (clear.length === 0) return;
    database.pragma('secure_delete = ON'); // the old text is overwritten, not only freed
    database.transaction(() => {
        for (const { id, secret } of clear) database.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(sealSecret(dbPath, id, secret), id);
    })();
    database.pragma('wal_checkpoint(TRUNCATE)');
}
