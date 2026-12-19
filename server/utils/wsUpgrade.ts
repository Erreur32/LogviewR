/**
 * One 'upgrade' dispatcher for every WebSocket server. With several
 * WebSocketServer({ server, path }) on the same HTTP server, ws answers 400 to
 * any path that is not its own, so only the first registered path worked
 * (/ws/log-viewer, the live log tail, never connected). Each server is now
 * created with noServer and receives only the upgrades for its path.
 */
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import type { WebSocketServer } from 'ws';

/** Largest client message accepted (clients only send short control messages; ws allows 100 MiB) */
export const WS_MAX_PAYLOAD_BYTES = 64 * 1024;

export function handleUpgradeWith(wss: WebSocketServer | null, req: IncomingMessage, socket: Duplex, head: Buffer): void {
    if (!wss) {
        socket.destroy();
        return;
    }
    wss.handleUpgrade(req, socket, head, ws => {
        // Before the session check: a bad frame from anyone raises 'error', which ends the process when unhandled
        ws.on('error', () => ws.terminate());
        wss.emit('connection', ws, req);
    });
}

type UpgradeTarget = { handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void };

export function routeWebSocketUpgrades(server: Server, routes: Record<string, UpgradeTarget>): void {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
        const pathname = (req.url ?? '').split('?')[0];
        const target = Object.hasOwn(routes, pathname) ? routes[pathname] : undefined;
        if (target) target.handleUpgrade(req, socket, head);
        else socket.destroy();
    });
}
