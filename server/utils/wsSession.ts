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

export function recheckSocketSession(ws: SessionSocket, adminOnly: boolean): void {
    const token = ws.sessionToken;
    if (!token) return;
    authService.authenticateSession(token)
        .then((user) => {
            if (adminOnly && user.role !== 'admin') ws.close(4403, 'Admin access required');
        })
        .catch(() => ws.close(4401, 'Session no longer valid'));
}
