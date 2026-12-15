import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { responseCompression } from '../responseCompression.js';

const BIG = { rows: Array.from({ length: 400 }, (_, i) => ({ id: i, message: 'same error line again' })) };

async function withServer(fn: (port: number) => Promise<void>): Promise<void> {
    const app = express();
    app.use(responseCompression);
    app.get('/api/big', (_req, res) => { res.json({ success: true, result: BIG }); });
    app.get('/api/small', (_req, res) => { res.json({ success: true, result: { ok: true } }); });
    app.post('/mcp', (_req, res) => { res.json({ success: true, result: BIG }); });
    app.get('/api/stream', (_req, res) => { res.type('text/event-stream').send('data: ' + 'x'.repeat(4000) + '\n\n'); });
    const server = app.listen(0);
    await new Promise<void>(resolve => server.once('listening', () => resolve()));
    try {
        await fn((server.address() as AddressInfo).port);
    } finally {
        await new Promise<void>(resolve => server.close(() => resolve()));
    }
}

function encodingOf(port: number, method: string, path: string, accept = 'application/json'): Promise<string | undefined> {
    return new Promise((resolve, reject) => {
        const req = http.request({ port, method, path, headers: { 'Accept-Encoding': 'gzip', Accept: accept } }, res => {
            res.resume();
            res.on('end', () => resolve(res.headers['content-encoding']));
        });
        req.on('error', reject);
        req.end();
    });
}

test('responseCompression: gzips large JSON, skips small bodies, /mcp and event streams', async () => {
    await withServer(async port => {
        assert.equal(await encodingOf(port, 'GET', '/api/big'), 'gzip');
        assert.equal(await encodingOf(port, 'GET', '/api/small'), undefined);
        assert.equal(await encodingOf(port, 'POST', '/mcp'), undefined);
        assert.equal(await encodingOf(port, 'GET', '/api/stream', 'text/event-stream'), undefined);
    });
});
