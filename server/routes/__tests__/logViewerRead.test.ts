/**
 * POST read-direct and read-raw: the latest lines of a big log first, then the older pages.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';

// Dynamic imports: connection.ts reads DATABASE_PATH at load time.
const { initializeDatabase, closeDatabase } = await import('../../database/connection.js');
const { authService } = await import('../../services/authService.js');
const { PluginConfigRepository } = await import('../../database/models/PluginConfig.js');
const { default: logViewerRoutes } = await import('../log-viewer.js');

const PW = 'dummy-pass-1';
const TOTAL = 2500;
const line = (n: number): string => `192.0.2.1 - - [19/Dec/2026:10:00:00 +0100] "GET /page-${n} HTTP/1.1" 200 12 "-" "test"`;

interface ReadResult {
    ok?: boolean;
    error?: string;
    lines?: string[];
    logs?: { parsed: { url?: string } }[];
    olderCursor?: string | null;
}

describe('log viewer read routes', () => {
    let server: http.Server;
    let base = '';
    let token = '';
    let dir = '';
    let file = '';

    before(async () => {
        initializeDatabase();
        await authService.registerFirstAdmin({ username: 'alice', email: 'a@example.test', password: PW });
        token = (await authService.login('alice', PW)).token;
        dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-read-')));
        file = path.join(dir, 'access.log');
        PluginConfigRepository.upsert({ pluginId: 'nginx', enabled: true, settings: { basePath: dir } });
        const app = express();
        app.use(express.json());
        app.use('/api/log-viewer', logViewerRoutes);
        server = app.listen(0, '127.0.0.1');
        await new Promise<void>((r) => { server.once('listening', () => r()); });
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/log-viewer/plugins/nginx`;
    });
    after(async () => {
        await new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); });
        closeDatabase();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    async function read(route: string, body: object): Promise<ReadResult> {
        const res = await fetch(`${base}/${route}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ filePath: file, logType: 'access', maxLines: 1000, ...body })
        });
        assert.equal(res.status, 200);
        const json = await res.json() as { success: boolean; result: ReadResult };
        assert.equal(json.success, true);
        return json.result;
    }

    const shown = (result: ReadResult): (string | undefined)[] =>
        result.lines ?? (result.logs ?? []).map((log) => log.parsed.url);

    for (const [route, expected] of [['read-direct', (n: number) => `/page-${n}`], ['read-raw', line]] as const) {
        it(`${route}: latest lines first, older ones on request, and a clear answer after a rotation`, async () => {
            fs.writeFileSync(file, Array.from({ length: TOTAL }, (_, i) => line(i + 1)).join('\n') + '\n');
            const latest = await read(route, {});
            assert.deepEqual([shown(latest).length, shown(latest)[0], shown(latest).at(-1)], [1000, expected(1501), expected(2500)]);

            const older = await read(route, { before: latest.olderCursor });
            assert.deepEqual([shown(older)[0], shown(older).at(-1)], [expected(501), expected(1500)]);

            const oldest = await read(route, { before: older.olderCursor });
            assert.deepEqual([shown(oldest)[0], shown(oldest).at(-1), oldest.olderCursor], [expected(1), expected(500), null]);

            fs.renameSync(file, `${file}.1`);
            fs.writeFileSync(file, line(1) + '\n');
            const expired = await read(route, { before: latest.olderCursor });
            assert.deepEqual([expired.ok, expired.error], [false, 'LOG_CHANGED']);
        });
    }
});
