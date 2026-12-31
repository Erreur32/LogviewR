/**
 * Database of the logs received from other machines, apart from the main one: the receiver, which
 * answers the network, never opens the accounts and secrets of LogviewR. It sits with the logs, in
 * the only directory the two share.
 */

import Database from 'better-sqlite3';
import * as fs from 'node:fs';
import * as path from 'node:path';

let db: Database.Database | null = null;

/** Real path, as compared with the file opened (the data directory itself may be reached by a link) */
export function remoteLogsDirectory(): string {
    const main = process.env.DATABASE_PATH || path.resolve(process.cwd(), 'data', 'dashboard.db');
    const dir = process.env.REMOTE_LOGS_DIR || path.join(path.dirname(path.resolve(main)), 'remote');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    return fs.realpathSync(dir);
}

function databaseFile(): string {
    if (process.env.DATABASE_PATH === ':memory:' && !process.env.REMOTE_LOGS_DIR) return ':memory:';
    const file = path.join(remoteLogsDirectory(), 'remote.db');
    // Created readable by its owner only. Never through a link: the receiver can write in this directory
    const { O_APPEND, O_CREAT, O_NOFOLLOW, O_WRONLY } = fs.constants;
    fs.closeSync(fs.openSync(file, O_WRONLY | O_APPEND | O_CREAT | O_NOFOLLOW, 0o600));
    return file;
}

export function getRemoteDatabase(): Database.Database {
    if (db) return db;
    db = new Database(databaseFile());
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.pragma('trusted_schema = OFF');
    db.pragma('busy_timeout = 5000');
    db.exec(`
        CREATE TABLE IF NOT EXISTS machines (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL UNIQUE,
            secret_hash TEXT,
            enroll_hash TEXT UNIQUE,
            enroll_expires_at INTEGER,
            last_seen_at INTEGER,
            gap_from INTEGER,
            gap_to INTEGER,
            created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
        );
        CREATE TABLE IF NOT EXISTS remote_streams (
            id TEXT PRIMARY KEY,
            machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
            plugin_id TEXT NOT NULL,
            log_type TEXT NOT NULL,
            origin_path TEXT NOT NULL,
            position INTEGER NOT NULL DEFAULT 0,
            day TEXT NOT NULL DEFAULT '',
            day_bytes INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
            UNIQUE(machine_id, plugin_id, origin_path)
        );
    `);
    // Both processes open this database, at the same time after an update: the other one may have just added it
    const columns = db.pragma('table_info(machines)') as { name: string }[];
    for (const [column, type] of [['agent_version', 'TEXT'], ['update_asked_at', 'INTEGER'], ['update_sent_at', 'INTEGER']]) {
        if (columns.some(({ name }) => name === column)) continue;
        try {
            db.exec(`ALTER TABLE machines ADD COLUMN ${column} ${type}`);
        } catch (error) {
            if (!/duplicate column/i.test(String(error))) throw error;
        }
    }
    return db;
}

export function closeRemoteDatabase(): void {
    db?.close();
    db = null;
}
