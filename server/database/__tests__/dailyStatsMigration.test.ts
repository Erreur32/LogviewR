/**
 * log_daily_stats of a database written before v0.19.0: its rows stay, as those of the machine
 * LogviewR runs on, and the database is copied before the table is rebuilt.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Database from 'better-sqlite3';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-migration-'));
const file = path.join(dir, 'dashboard.db');
const copy = `${file}.before-v0.19.0`;
process.env.DATABASE_PATH = file;
process.env.NODE_ENV = 'test';

const old = new Database(file);
old.exec(`
    CREATE TABLE log_daily_stats (
        date TEXT NOT NULL, plugin_id TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0, unique_ips INTEGER NOT NULL DEFAULT 0, total_bytes INTEGER NOT NULL DEFAULT 0,
        status_2xx INTEGER NOT NULL DEFAULT 0, status_3xx INTEGER NOT NULL DEFAULT 0, status_4xx INTEGER NOT NULL DEFAULT 0,
        status_5xx INTEGER NOT NULL DEFAULT 0, status_other INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
        PRIMARY KEY (date, plugin_id)
    );
    INSERT INTO log_daily_stats (date, plugin_id, count, unique_ips, updated_at) VALUES ('2026-12-01', 'apache', 42, 7, 1000), ('2026-12-02', 'npm', 5, 1, 2000);
`);
old.close();

// Dynamic import: connection.ts reads DATABASE_PATH at load time.
const { initializeDatabase, closeDatabase, getDatabase } = await import('../connection.js');

describe('log_daily_stats before v0.19.0', () => {
    after(() => {
        closeDatabase();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('keeps its rows for this machine, and accepts the same day for another one', () => {
        initializeDatabase();
        assert.deepEqual(getDatabase().prepare('SELECT date, plugin_id, machine_id, count, unique_ips, hour_counts, updated_at FROM log_daily_stats ORDER BY date').all(), [
            { date: '2026-12-01', plugin_id: 'apache', machine_id: 'local', count: 42, unique_ips: 7, hour_counts: null, updated_at: 1000 },
            { date: '2026-12-02', plugin_id: 'npm', machine_id: 'local', count: 5, unique_ips: 1, hour_counts: null, updated_at: 2000 }
        ]);
        getDatabase().prepare("INSERT INTO log_daily_stats (date, plugin_id, machine_id) VALUES ('2026-12-01', 'apache', 'm1')").run();
    });

    it('copied the database first, once, readable by its owner only', () => {
        const before = new Database(copy, { readonly: true });
        assert.deepEqual(before.prepare('SELECT count FROM log_daily_stats ORDER BY date').all(), [{ count: 42 }, { count: 5 }]);
        assert.deepEqual(before.prepare("SELECT name FROM pragma_table_info('log_daily_stats') WHERE name = 'machine_id'").all(), []);
        before.close();
        assert.equal(fs.statSync(copy).mode & 0o777, 0o600);

        fs.rmSync(copy);
        closeDatabase();
        initializeDatabase();
        assert.ok(!fs.existsSync(copy));
        assert.equal((getDatabase().prepare('SELECT COUNT(*) AS n FROM log_daily_stats').get() as { n: number }).n, 3);
    });
});
