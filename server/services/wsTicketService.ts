/**
 * Single-use, short-lived tickets for WebSocket upgrades.
 *
 * The browser WebSocket API cannot send an Authorization header, so the SPA
 * used to put its 7-day session JWT in the URL (?token=), where reverse-proxy
 * access logs could keep it. It now asks POST /api/users/ws-ticket (normal
 * Bearer auth) for a random ticket and opens the socket with ?ticket=: the
 * ticket is valid 30 s and only once, so a copy found in a log is useless.
 */
import { randomBytes } from 'node:crypto';

export const WS_TICKET_TTL_MS = 30_000;
const MAX_TICKETS = 1000;

const tickets = new Map<string, { sessionToken: string; expiresAt: number }>();

function dropExpired(now: number): void {
    for (const [ticket, entry] of tickets) {
        if (entry.expiresAt <= now) tickets.delete(ticket);
    }
}

/** New ticket bound to an already authenticated session token. */
export function issueWsTicket(sessionToken: string, now = Date.now()): string {
    if (tickets.size >= MAX_TICKETS) dropExpired(now);
    // Still full: drop the oldest (Map keeps insertion order)
    while (tickets.size >= MAX_TICKETS) {
        const oldest = tickets.keys().next().value;
        if (oldest === undefined) break;
        tickets.delete(oldest);
    }
    const ticket = randomBytes(32).toString('base64url');
    tickets.set(ticket, { sessionToken, expiresAt: now + WS_TICKET_TTL_MS });
    return ticket;
}

/** Session token for a ticket, or null if unknown, used or expired. Consumes it. */
export function redeemWsTicket(ticket: string | null | undefined, now = Date.now()): string | null {
    if (!ticket) return null;
    const entry = tickets.get(ticket);
    if (!entry) return null;
    tickets.delete(ticket);
    return entry.expiresAt > now ? entry.sessionToken : null;
}

/** Session token from an upgrade request URL (?ticket=...). */
export function sessionTokenFromUpgradeUrl(url: string | undefined): string | null {
    const reqUrl = new URL(url ?? '/', 'http://localhost');
    return redeemWsTicket(reqUrl.searchParams.get('ticket'));
}
