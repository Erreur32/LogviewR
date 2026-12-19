/**
 * Outbound limits of the WebSocket services: a client that stops reading must not make the
 * server queue data without end, whatever the kind of message sent to it.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { clientReady, sendBounded, BACKLOG_PAUSE_BYTES, MAX_BUFFERED_BYTES, type OutboundSocket } from '../wsBackpressure.js';

/** Socket whose client reads nothing: what is sent stays queued */
class StuckSocket implements OutboundSocket {
    bufferedAmount = 0;
    readyState: number = WebSocket.OPEN;
    terminated = false;
    send(data: string): void { this.bufferedAmount += data.length; }
    terminate(): void { this.terminated = true; this.readyState = WebSocket.CLOSED; }
}

const never = new AbortController().signal;

describe('sendBounded', () => {
    it('cuts off a client that lets its queue grow, instead of queueing more', () => {
        const ws = new StuckSocket();
        const data = 'x'.repeat(64 * 1024);
        let sent = 0;
        while (sent < 1000 && sendBounded(ws, data)) sent++;
        assert.ok(ws.terminated);
        assert.ok(ws.bufferedAmount <= MAX_BUFFERED_BYTES + data.length, `${ws.bufferedAmount} bytes queued`);
        assert.equal(sendBounded(ws, data), false);
    });
});

describe('clientReady', () => {
    it('answers at once when little is queued', async () => {
        assert.equal(await clientReady(new StuckSocket(), never), true);
    });

    it('cuts off a client that reads nothing for the whole delay', async () => {
        const ws = new StuckSocket();
        ws.bufferedAmount = BACKLOG_PAUSE_BYTES + 1;
        assert.equal(await clientReady(ws, never, 100), false);
        assert.ok(ws.terminated);
    });

    it('waits for a slow client as long as it keeps reading', async () => {
        const ws = new StuckSocket();
        ws.bufferedAmount = BACKLOG_PAUSE_BYTES + 5000;
        const drain = setInterval(() => { ws.bufferedAmount -= 1000; }, 60);
        try {
            assert.equal(await clientReady(ws, never, 250), true);
            assert.equal(ws.terminated, false);
        } finally {
            clearInterval(drain);
        }
    });

    it('stops waiting when the subscription ends, without closing the socket', async () => {
        const ws = new StuckSocket();
        ws.bufferedAmount = BACKLOG_PAUSE_BYTES + 1;
        const ctl = new AbortController();
        const ready = clientReady(ws, ctl.signal);
        ctl.abort();
        assert.equal(await ready, false);
        assert.equal(ws.terminated, false);
    });
});
