/**
 * Database of the received logs made by an earlier version: the new columns are added, nothing is lost.
 */

import { it, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Database from 'better-sqlite3';

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-remote-db-')));
process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.REMOTE_LOGS_DIR = dir;

const { closeRemoteDatabase, getRemoteDatabase } = await import('../remoteDatabase.js');

after(() => {
    closeRemoteDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
});

it('adds the new columns to an older database, once', () => {
    const old = new Database(path.join(dir, 'remote.db'));
    old.exec(`CREATE TABLE machines (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, secret_hash TEXT, enroll_hash TEXT UNIQUE,
        enroll_expires_at INTEGER, last_seen_at INTEGER, gap_from INTEGER, gap_to INTEGER, created_at INTEGER NOT NULL DEFAULT 0)`);
    old.exec("INSERT INTO machines (id, name, secret_hash) VALUES ('0123456789abcdef', 'tower', 'x')");
    old.close();
    for (let i = 0; i < 2; i++) {
        assert.deepEqual(getRemoteDatabase().prepare('SELECT name, secret_hash, agent_version, update_asked_at, update_sent_at FROM machines').all(),
            [{ name: 'tower', secret_hash: 'x', agent_version: null, update_asked_at: null, update_sent_at: null }]);
        closeRemoteDatabase();
    }
});
