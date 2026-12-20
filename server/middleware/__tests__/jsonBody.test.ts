/**
 * Request bodies (full audit of v0.24.0): small and never compressed without a session, large only
 * on the routes that need it, once signed in.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import express from 'express';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';

const { initializeDatabase, closeDatabase } = await import('../../database/connection.js');
const { authService } = await import('../../services/authService.js');
const { errorHandler } = await import('../errorHandler.js');
const { mountJsonBody } = await import('../jsonBody.js');

const PW = 'dummy-pass-1';

describe('JSON request bodies', () => {
    let server: http.Server;
    let base = '';
    const tokens: Record<string, string> = {};

    const send = async (method: string, url: string, body: BodyInit, headers: Record<string, string> = {}) => {
        const res = await fetch(base + url, { method, body, headers: { 'Content-Type': 'application/json', ...headers } });
        return { status: res.status, json: await res.json() as { size?: number } };
    };
    const as = (name: string) => ({ Authorization: `Bearer ${tokens[name]}` });
    const bodyOf = (chars: number) => JSON.stringify({ text: 'a'.repeat(chars) });

    before(async () => {
        initializeDatabase();
        for (const [name, role] of [['boss', 'admin'], ['reader', 'viewer']] as const) {
            await authService.register({ username: name, email: `${name}@example.com`, password: PW, role });
            tokens[name] = (await authService.login(name, PW)).token;
        }
        const app = express();
        mountJsonBody(app);
        app.use((req, res) => { res.json({ size: JSON.stringify(req.body ?? null).length }); });
        app.use(errorHandler);
        server = app.listen(0, '127.0.0.1');
        await new Promise((resolve) => server.once('listening', resolve));
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    after(() => {
        server.close();
        closeDatabase();
    });

    it('reads an ordinary body', async () => {
        const { status, json } = await send('POST', '/api/health', '{"a":1}');
        assert.deepEqual([status, json.size], [200, 7]);
    });

    it('refuses a compressed body, whatever the route', async () => {
        const bomb = `[${'{},'.repeat(100_000)}{}]`;
        assert.equal((await send('POST', '/api/health', brotliCompressSync(bomb), { 'Content-Encoding': 'br' })).status, 415);
        assert.equal((await send('POST', '/api/health', gzipSync(bomb), { 'Content-Encoding': 'gzip' })).status, 415);
        assert.equal((await send('PUT', '/api/users/1', gzipSync(bomb), { 'Content-Encoding': 'gzip', ...as('boss') })).status, 415);
    });

    it('refuses a large body without a session, and on the other routes', async () => {
        assert.equal((await send('POST', '/api/health', bodyOf(200_000))).status, 413);
        assert.equal((await send('POST', '/api/log-viewer/x', bodyOf(200_000), as('boss'))).status, 413);
        assert.equal((await send('PUT', '/api/users/1', bodyOf(200_000))).status, 401);
    });

    it('accepts an avatar, a config import and plugin settings above the small limit', async () => {
        assert.ok((await send('PUT', '/api/users/1', bodyOf(6_900_000), as('reader'))).json.size! > 6_900_000);
        assert.ok((await send('POST', '/api/config/import', bodyOf(300_000), as('boss'))).json.size! > 300_000);
        assert.ok((await send('POST', '/api/plugins/npm/config', bodyOf(300_000), as('boss'))).json.size! > 300_000);
    });

    it('keeps the large settings bodies to admins', async () => {
        assert.equal((await send('POST', '/api/config/import', bodyOf(300_000), as('reader'))).status, 403);
        assert.equal((await send('POST', '/api/plugins/npm/config', bodyOf(300_000), as('reader'))).status, 403);
    });
});
