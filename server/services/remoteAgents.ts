/**
 * Agents allowed to send logs: a code used once within 15 minutes gives a machine its secret. Only
 * hashes are stored; both are random, so a plain SHA-256 is enough.
 */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { getRemoteDatabase } from '../database/remoteDatabase.js';
import { remoteLogStore } from './remoteLogStore.js';

/** waiting: a code was made and not used yet; revoked: what it sends is refused */
export type MachineStatus = 'active' | 'waiting' | 'revoked';

export interface MachineDetails {
    id: string;
    name: string;
    status: MachineStatus;
    /** Last block received, in seconds; null: none yet */
    lastSeenAt: number | null;
    /** Version its agent gives with each block; null: none yet, or an agent older than 0.25.4, which does not tell */
    agentVersion: string | null;
    /** Last update asked in LogviewR, in seconds */
    updateAskedAt: number | null;
}

const CODE_LIFETIME_MS = 15 * 60_000;

const hash = (value: string): string => createHash('sha256').update(value).digest('hex');

export const remoteAgents = {
    list(now = Date.now()): MachineDetails[] {
        return getRemoteDatabase().prepare(`
            SELECT id, name, last_seen_at AS lastSeenAt, agent_version AS agentVersion, update_asked_at AS updateAskedAt,
                CASE WHEN secret_hash IS NOT NULL THEN 'active' WHEN enroll_expires_at > ? THEN 'waiting' ELSE 'revoked' END AS status
            FROM machines ORDER BY name
        `).all(now) as MachineDetails[];
    },

    /** New code for a machine, known by its name or not. Its previous secret stops working at once. */
    createEnrollCode(name: string, now = Date.now()): { machineId: string; code: string } {
        const db = getRemoteDatabase();
        const known = db.prepare('SELECT id FROM machines WHERE name = ?').get(name) as { id: string } | undefined;
        const machineId = known?.id ?? remoteLogStore.createMachine(name).id;
        const code = randomBytes(16).toString('hex');
        db.prepare('UPDATE machines SET secret_hash = NULL, enroll_hash = ?, enroll_expires_at = ? WHERE id = ?')
            .run(hash(code), now + CODE_LIFETIME_MS, machineId);
        return { machineId, code };
    },

    /** Exchanges a code for a secret, in one statement: two requests cannot use the same code. */
    enroll(code: string, now = Date.now()): { machineId: string; secret: string } | null {
        const secret = randomBytes(32).toString('hex');
        const row = getRemoteDatabase().prepare(`
            UPDATE machines SET secret_hash = ?, enroll_hash = NULL, enroll_expires_at = NULL
            WHERE enroll_hash = ? AND enroll_expires_at > ? RETURNING id
        `).get(hash(secret), hash(code), now) as { id: string } | undefined;
        return row ? { machineId: row.id, secret } : null;
    },

    isAllowed(machineId: string, secret: string): boolean {
        const row = getRemoteDatabase().prepare('SELECT secret_hash AS stored FROM machines WHERE id = ?').get(machineId) as { stored: string | null } | undefined;
        return !!row?.stored && timingSafeEqual(Buffer.from(row.stored), Buffer.from(hash(secret)));
    },

    /** Its agent is told with the answer to its next block. False: too old to understand it. */
    askUpdate(machineId: string, now = Date.now()): boolean {
        return getRemoteDatabase().prepare('UPDATE machines SET update_asked_at = ?, update_sent_at = NULL WHERE id = ? AND agent_version IS NOT NULL')
            .run(Math.floor(now / 1000), machineId).changes === 1;
    },

    /**
     * Keeps the version an agent gives (null: put back to one too old to tell it). True when an
     * update was asked and not told yet: it is told once.
     */
    noteVersion(machineId: string, version: string | null, now = Date.now()): boolean {
        const db = getRemoteDatabase();
        const known = db.prepare('SELECT agent_version AS version, update_asked_at IS NOT NULL AND update_sent_at IS NULL AS asked FROM machines WHERE id = ?')
            .get(machineId) as { version: string | null; asked: number } | undefined;
        if (known && known.version !== version) db.prepare('UPDATE machines SET agent_version = ? WHERE id = ?').run(version, machineId);
        if (!known?.asked || version === null) return false;
        db.prepare('UPDATE machines SET update_sent_at = ? WHERE id = ?').run(Math.floor(now / 1000), machineId);
        return true;
    },

    revoke(machineId: string): void {
        getRemoteDatabase().prepare('UPDATE machines SET secret_hash = NULL, enroll_hash = NULL, enroll_expires_at = NULL WHERE id = ?').run(machineId);
    }
};
