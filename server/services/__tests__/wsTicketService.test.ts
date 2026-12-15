import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, WebSocket } from 'ws';
import { issueWsTicket, redeemWsTicket, sessionTokenFromUpgradeUrl, WS_TICKET_TTL_MS } from '../wsTicketService.js';
import { handleUpgradeWith, routeWebSocketUpgrades } from '../../utils/wsUpgrade.js';

test('ws ticket: single use, expires, unknown refused', () => {
    const t = issueWsTicket('session-a');
    assert.ok(t.length >= 40);
    assert.equal(redeemWsTicket(t), 'session-a');
    assert.equal(redeemWsTicket(t), null, 'second use refused');

    const now = Date.now();
    const old = issueWsTicket('session-b', now);
    assert.equal(redeemWsTicket(old, now + WS_TICKET_TTL_MS + 1), null, 'expired');

    assert.equal(redeemWsTicket('nope'), null);
    assert.equal(redeemWsTicket(null), null);
    assert.equal(sessionTokenFromUpgradeUrl('/ws/log-viewer?token=eyJ.jwt'), null, 'raw JWT no longer accepted');
    assert.equal(sessionTokenFromUpgradeUrl(`/ws/log-viewer?ticket=${issueWsTicket('session-c')}`), 'session-c');
});

test('routeWebSocketUpgrades: every path reaches its own server', async () => {
    const server = http.createServer();
    const make = (path: string, reply: string) => {
        const wss = new WebSocketServer({ noServer: true, path });
        wss.on('connection', ws => ws.send(reply));
        return { handleUpgrade: (req: http.IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) => handleUpgradeWith(wss, req, socket, head), wss };
    };
    const a = make('/ws/logs', 'logs');
    const b = make('/ws/log-viewer', 'viewer');
    routeWebSocketUpgrades(server, { '/ws/logs': a, '/ws/log-viewer': b });
    await new Promise<void>(r => server.listen(0, () => r()));
    const port = (server.address() as AddressInfo).port;
    const first = (path: string) => new Promise<string>((resolve) => {
        const ws = new WebSocket(`ws://localhost:${port}${path}`);
        ws.on('message', m => { resolve(String(m)); ws.close(); });
        ws.on('error', () => resolve('error'));
    });
    try {
        assert.equal(await first('/ws/logs'), 'logs');
        assert.equal(await first('/ws/log-viewer?ticket=x'), 'viewer');
        assert.equal(await first('/ws/other'), 'error');
    } finally {
        a.wss.close(); b.wss.close();
        await new Promise<void>(r => server.close(() => r()));
    }
});
