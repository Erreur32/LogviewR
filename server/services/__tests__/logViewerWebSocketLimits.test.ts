/**
 * Limits of /ws/log-viewer: open sockets per user, and follows released as soon as the server
 * closes a socket (session no longer valid), without waiting for the closing handshake.
 * A bad frame from a client that is not signed in must only close that client's connection.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import net, { type AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from 'ws';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';

// Dynamic imports: connection.ts reads DATABASE_PATH at load time.
const { initializeDatabase, closeDatabase } = await import('../../database/connection.js');
const { authService } = await import('../authService.js');
const { issueWsTicket } = await import('../wsTicketService.js');
const { logViewerWebSocket, MAX_SOCKETS_PER_USER } = await import('../logViewerWebSocket.js');
const { logsWebSocket } = await import('../logsWebSocket.js');
const { routeWebSocketUpgrades } = await import('../../utils/wsUpgrade.js');
const { logReaderService } = await import('../logReaderService.js');

const PW = 'dummy-pass-1';

describe('/ws/log-viewer limits', () => {
    const server = http.createServer();
    let url = '';
    let token = '';

    before(async () => {
        initializeDatabase();
        await authService.registerFirstAdmin({ username: 'alice', email: 'a@example.test', password: PW });
        token = (await authService.login('alice', PW)).token;
        logViewerWebSocket.init();
        logsWebSocket.init();
        routeWebSocketUpgrades(server, { '/ws/log-viewer': logViewerWebSocket, '/ws/logs': logsWebSocket });
        await new Promise<void>((r) => { server.listen(0, '127.0.0.1', () => r()); });
        url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws/log-viewer`;
    });
    after(async () => {
        logViewerWebSocket.close();
        logsWebSocket.close();
        await new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); });
        closeDatabase();
    });

    /** Opens a socket; resolves with its first message type, or the close code when refused */
    function open(): Promise<{ ws: WebSocket; first: string | number }> {
        const ws = new WebSocket(`${url}?ticket=${issueWsTicket(token)}`);
        return new Promise((resolve, reject) => {
            ws.once('message', (m) => resolve({ ws, first: JSON.parse(String(m)).type }));
            ws.once('close', (code) => resolve({ ws, first: code }));
            ws.once('error', reject);
        });
    }

    /** Upgrades without a ticket, then sends raw bytes; resolves once the server closed the connection */
    function sendRawFrame(route: string, frame: Buffer): Promise<void> {
        return new Promise((resolve, reject) => {
            const socket = net.connect((server.address() as AddressInfo).port, '127.0.0.1');
            socket.write(`GET ${route} HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n`
                + 'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n');
            socket.once('data', () => socket.write(frame));
            socket.setTimeout(3000, () => { socket.destroy(); reject(new Error('connection still open after 3 s')); });
            socket.once('error', () => { /* reset by the server: 'close' follows */ });
            socket.once('close', () => resolve());
        });
    }

    for (const route of ['/ws/log-viewer', '/ws/logs']) {
        it(`${route}: a malformed frame without a session only closes that connection`, async () => {
            // The test runner survives an uncaught exception, the real server does not
            const uncaught: Error[] = [];
            const onUncaught = (error: Error): void => { uncaught.push(error); };
            process.on('uncaughtException', onUncaught);
            try {
                await sendRawFrame(route, Buffer.from([0xf1, 0x80, 0, 0, 0, 0])); // reserved bits set
            } finally {
                process.off('uncaughtException', onUncaught);
            }
            assert.deepEqual(uncaught, []);
            const next = await open();
            next.ws.terminate();
            assert.equal(next.first, 'connected');
        });

        it(`${route}: an oversized message is refused as soon as it is announced`, async () => {
            const header = Buffer.alloc(14);
            header[0] = 0x81;
            header[1] = 0xff;
            header.writeBigUInt64BE(50n * 1024n * 1024n, 2);
            await sendRawFrame(route, header);
        });
    }

    it('refuses one socket over the per-user limit, and accepts again once one is closed', async () => {
        const sockets: WebSocket[] = [];
        try {
            for (let i = 0; i < MAX_SOCKETS_PER_USER; i++) {
                const { ws, first } = await open();
                assert.equal(first, 'connected');
                sockets.push(ws);
            }
            assert.equal((await open()).first, 4429);

            const closed = sockets.pop()!;
            await new Promise<void>((r) => { closed.once('close', () => r()); closed.close(); });
            const again = await open();
            sockets.push(again.ws);
            assert.equal(again.first, 'connected');
        } finally {
            for (const ws of sockets) ws.terminate();
        }
    });
});

describe('initial read of a stream', () => {
    it('stops reading as soon as the subscription is aborted', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-abort-'));
        try {
            const file = path.join(dir, 'backlog.log');
            fs.writeFileSync(file, Array.from({ length: 5000 }, (_, i) => `line ${i}`).join('\n') + '\n');
            const ctl = new AbortController();
            const reading = logReaderService.readLogFile(file, { signal: ctl.signal });
            ctl.abort();
            assert.ok((await reading).length < 5000);
            await sleep(0);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
