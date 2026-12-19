/**
 * Outbound limits shared by the WebSocket services: a client that stops reading (while still
 * answering pings) must not make the server queue data for it without end.
 */

import { WebSocket } from 'ws';
import { setTimeout as sleep } from 'node:timers/promises';

/** The part of a WebSocket these limits use */
export interface OutboundSocket {
    readonly bufferedAmount: number;
    readonly readyState: number;
    send(data: string): void;
    terminate(): void;
}

/** Unsent bytes above which log lines wait for the client to catch up */
export const BACKLOG_PAUSE_BYTES = 1024 * 1024;
/** Unsent bytes above which the client is disconnected, whatever the message */
export const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;
/** A waiting client that reads nothing for this long is disconnected */
const STALL_MS = 60_000;
const POLL_MS = 50;

/**
 * Sends unless the client is too far behind, in which case it is cut off. terminate() and not
 * close(): a closing handshake would keep the queue in memory for a client that does not read.
 */
export function sendBounded(ws: OutboundSocket, data: string): boolean {
    if (ws.readyState !== WebSocket.OPEN) return false;
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
        ws.terminate();
        return false;
    }
    ws.send(data);
    return true;
}

/**
 * Waits while the client has too much unsent data. Returns false once the socket or the
 * subscription is over; a client whose queue never goes down for `stallMs` is cut off.
 */
export async function clientReady(ws: OutboundSocket, signal: AbortSignal, stallMs = STALL_MS): Promise<boolean> {
    let lowest = Infinity;
    let lastProgress = Date.now();
    while (ws.bufferedAmount > BACKLOG_PAUSE_BYTES && ws.readyState === WebSocket.OPEN && !signal.aborted) {
        if (ws.bufferedAmount < lowest) {
            lowest = ws.bufferedAmount;
            lastProgress = Date.now();
        } else if (Date.now() - lastProgress > stallMs) {
            ws.terminate();
            return false;
        }
        await sleep(POLL_MS);
    }
    return ws.readyState === WebSocket.OPEN && !signal.aborted;
}
