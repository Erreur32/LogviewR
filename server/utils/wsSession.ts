/**
 * WebSocket session re-check.
 *
 * A socket is authenticated once at connect time. This re-runs the same check
 * (token not revoked, account still exists and enabled, password unchanged,
 * role still allowed) so logout, disable, delete, demotion or a password change
 * also close sockets that are already open.
 */

import type { WebSocket } from 'ws';
import { authService } from '../services/authService.js';

export type SessionSocket = WebSocket & { sessionToken?: string };

/** `close` lets the caller release what the socket holds before it is closed. */
export function recheckSocketSession(
    ws: SessionSocket,
    adminOnly: boolean,
    close: (code: number, reason: string) => void = (code, reason) => ws.close(code, reason)
): void {
    const token = ws.sessionToken;
    if (!token) return;
    authService.authenticateSession(token)
        .then((user) => {
            if (adminOnly && user.role !== 'admin') close(4403, 'Admin access required');
        })
        .catch(() => close(4401, 'Session no longer valid'));
}
