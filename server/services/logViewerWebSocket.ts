/**
 * Log Viewer WebSocket Service
 * 
 * Provides real-time log streaming via WebSocket
 * Clients can subscribe to specific log files and receive parsed log entries
 */

import { WebSocketServer, WebSocket } from 'ws';
import type { WebSocket as WsType } from 'ws';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { handleUpgradeWith } from '../utils/wsUpgrade.js';
import { logger } from '../utils/logger.js';
import { logParserService } from './logParserService.js';
import { logReaderService, STREAM_BACKLOG_MAX_LINES } from './logReaderService.js';
import { PluginConfigRepository } from '../database/models/PluginConfig.js';
import { authService } from './authService.js';
import { recheckSocketSession } from '../utils/wsSession.js';
import { pluginManager } from './pluginManager.js';
import { allowedLogRoots, isLogSourcePlugin, isPathUnderRoots, LogPathDeniedError } from './logPathGuard.js';
import { sessionTokenFromUpgradeUrl } from './wsTicketService.js';

interface Subscription {
    filePath: string;
    pluginId: string;
    logType: string;
    /** Aborting it releases the file watcher of a follow stream */
    follow: AbortController;
}

type ClientWebSocket = WsType & {
    isAlive?: boolean;
    sessionToken?: string;
    subscriptions?: Map<string, Subscription>;
    msgCount?: number;
    msgWindowStart?: number;
};

/** Active subscriptions one socket may hold (the SPA uses one at a time) */
const MAX_SUBSCRIPTIONS_PER_SOCKET = 4;
/** Message budget per socket, same as /ws/logs */
const WS_RATE_LIMIT = 60;
const WS_RATE_WINDOW_MS = 10_000;

function stopSubscriptions(ws: ClientWebSocket): void {
    ws.subscriptions?.forEach((subscription) => subscription.follow.abort());
    ws.subscriptions?.clear();
}

/** True when the socket went over its message budget for the current window */
function overRateLimit(ws: ClientWebSocket, now: number): boolean {
    if (now - (ws.msgWindowStart ?? 0) > WS_RATE_WINDOW_MS) {
        ws.msgCount = 0;
        ws.msgWindowStart = now;
    }
    ws.msgCount = (ws.msgCount ?? 0) + 1;
    return ws.msgCount > WS_RATE_LIMIT;
}

interface SubscribeMessage {
    type: 'subscribe';
    fileId: string;
    pluginId: string;
    filePath: string;
    logType: string;
    follow?: boolean;
    fromLine?: number;
}

interface UnsubscribeMessage {
    type: 'unsubscribe';
    fileId: string;
}

interface FilterMessage {
    type: 'filter';
    fileId: string;
    filters: Record<string, unknown>;
}

type ClientMessage = SubscribeMessage | UnsubscribeMessage | FilterMessage;

class LogViewerWebSocketService {
    private wss: WebSocketServer | null = null;
    private pingInterval: NodeJS.Timeout | null = null;

    /**
     * Initialize the WebSocket server for log viewer
     */
    /** Upgrades for /ws/log-viewer, routed by routeWebSocketUpgrades (server/index.ts) */
    handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
        handleUpgradeWith(this.wss, req, socket, head);
    }

    init() {
        logger.debug('LogViewerWS', 'Initializing Log Viewer WebSocket server...');

        this.wss = new WebSocketServer({ 
            noServer: true,
            path: '/ws/log-viewer',
            perMessageDeflate: false,
            clientTracking: true
        });

        logger.debug('LogViewerWS', 'Log Viewer WebSocket server created on path /ws/log-viewer');

        this.wss.on('error', (error) => {
            logger.error('LogViewerWS', 'Server error:', error);
        });

        this.wss.on('connection', async (ws: ClientWebSocket, req) => {
            // Single-use ticket (?ticket=), never the session JWT in the URL
            const token = sessionTokenFromUpgradeUrl(req.url);
            if (!token) {
                ws.close(4401, 'Authentication required');
                return;
            }
            try {
                await authService.authenticateSession(token);
                ws.sessionToken = token;
            } catch {
                ws.close(4401, 'Invalid or expired token');
                return;
            }

            logger.info('LogViewerWS', `Authenticated client connected from: ${req.socket.remoteAddress}`);
            ws.isAlive = true;
            ws.subscriptions = new Map();

            // Send connection confirmation
            this.sendMessage(ws, {
                type: 'connected',
                message: 'Connected to Log Viewer WebSocket'
            });

            ws.on('message', async (data: Buffer) => {
                if (overRateLimit(ws, Date.now())) {
                    logger.warn('LogViewerWS', `Rate limit exceeded for ${req.socket.remoteAddress}`);
                    ws.close(4429, 'Too many messages');
                    return;
                }
                try {
                    const message: ClientMessage = JSON.parse(data.toString());
                    await this.handleMessage(ws, message);
                } catch (error) {
                    logger.error('LogViewerWS', 'Error handling message:', error);
                    this.sendMessage(ws, {
                        type: 'error',
                        message: 'Invalid message format'
                    });
                }
            });

            ws.on('pong', () => {
                ws.isAlive = true;
            });

            ws.on('close', () => {
                logger.info('LogViewerWS', 'Client disconnected');
                stopSubscriptions(ws);
            });

            ws.on('error', (error) => {
                const errorMessage = error instanceof Error ? error.message : String(error);
                if (errorMessage && !errorMessage.includes('socket') && !errorMessage.includes('ECONNRESET')) {
                    logger.error('LogViewerWS', `Client error: ${errorMessage}`);
                }
            });
        });

        // Ping clients to detect stale connections
        this.pingInterval = setInterval(() => {
            this.wss?.clients.forEach((ws) => {
                const client = ws as ClientWebSocket;
                if (client.isAlive === false) {
                    return client.terminate();
                }
                client.isAlive = false;
                client.ping();
                recheckSocketSession(client, false);
            });
        }, 30000);

        logger.debug('LogViewerWS', 'Log Viewer WebSocket server initialized');
    }

    /**
     * Handle incoming WebSocket messages
     */
    private async handleMessage(ws: ClientWebSocket, message: ClientMessage): Promise<void> {
        switch (message.type) {
            case 'subscribe':
                await this.handleSubscribe(ws, message);
                break;
            case 'unsubscribe':
                await this.handleUnsubscribe(ws, message);
                break;
            case 'filter':
                await this.handleFilter(ws, message);
                break;
            default:
                this.sendMessage(ws, {
                    type: 'error',
                    message: `Unknown message type: ${(message as any).type}`
                });
        }
    }

    /**
     * Handle subscribe message
     */
    private async handleSubscribe(ws: ClientWebSocket, message: SubscribeMessage): Promise<void> {
        const { fileId, pluginId, filePath, logType, follow = true, fromLine = 0 } = message;

        try {
            // Check if already subscribed
            if (ws.subscriptions?.has(fileId)) {
                this.sendMessage(ws, {
                    type: 'error',
                    fileId,
                    message: 'Already subscribed to this file'
                });
                return;
            }
            // Same rule as the HTTP read routes: only files under the plugin's configured log directories
            const plugin = pluginManager.getPlugin(pluginId);
            // '..' segments are refused outright, like validatePathSafe on the HTTP side
            if (!isLogSourcePlugin(plugin) || typeof filePath !== 'string'
                || filePath.split(/[\\/]/).includes('..')
                || !isPathUnderRoots(filePath, allowedLogRoots(pluginId, plugin))) {
                this.sendMessage(ws, {
                    type: 'error',
                    fileId,
                    message: new LogPathDeniedError().message
                });
                return;
            }

            // Verify file exists
            const fileInfo = await logReaderService.getFileInfo(filePath);
            if (!fileInfo.exists || !fileInfo.readable) {
                this.sendMessage(ws, {
                    type: 'error',
                    fileId,
                    message: `File not found or not readable: ${filePath}`
                });
                return;
            }

            // Checked after the last await: concurrent subscribes would all pass an earlier check
            if (ws.readyState !== WebSocket.OPEN || ws.subscriptions?.has(fileId)
                || (ws.subscriptions?.size ?? 0) >= MAX_SUBSCRIPTIONS_PER_SOCKET) {
                this.sendMessage(ws, {
                    type: 'error',
                    fileId,
                    message: ws.subscriptions?.has(fileId) ? 'Already subscribed to this file' : 'Too many active subscriptions'
                });
                return;
            }

            // Store subscription
            const subscription: Subscription = {
                filePath,
                pluginId,
                logType,
                follow: new AbortController()
            };
            ws.subscriptions?.set(fileId, subscription);

            // Send initial confirmation
            this.sendMessage(ws, {
                type: 'subscribed',
                fileId,
                filePath,
                fileInfo: {
                    size: fileInfo.size,
                    modified: fileInfo.modified.toISOString(),
                    compressed: fileInfo.compressed,
                    rotated: fileInfo.rotated
                }
            });

            // Get readCompressed from plugin settings
            const pluginConfig = PluginConfigRepository.findByPluginId(pluginId);
            const readCompressed = (pluginConfig?.settings?.readCompressed as boolean) ?? false;

            // Read existing lines if fromLine > 0
            if (fromLine > 0) {
                const existingResults = await logParserService.parseLogFile({
                    pluginId,
                    filePath,
                    logType,
                    maxLines: STREAM_BACKLOG_MAX_LINES,
                    fromLine: 0,
                    readCompressed
                });

                // Send existing lines
                for (const result of existingResults) {
                    if (result.raw.lineNumber > fromLine) {
                        this.sendMessage(ws, {
                            type: 'log-line',
                            fileId,
                            log: result.parsed,
                            lineNumber: result.raw.lineNumber
                        });
                    }
                }
            }

            // Start streaming if follow mode
            if (follow) {
                await this.startStreaming(ws, fileId, subscription);
            }
        } catch (error) {
            logger.error('LogViewerWS', `Error subscribing to ${filePath}:`, error);
            this.sendMessage(ws, {
                type: 'error',
                fileId,
                message: `Error subscribing: ${error instanceof Error ? error.message : String(error)}`
            });
        }
    }

    /**
     * Handle unsubscribe message
     */
    private async handleUnsubscribe(ws: ClientWebSocket, message: UnsubscribeMessage): Promise<void> {
        const { fileId } = message;

        const subscription = ws.subscriptions?.get(fileId);
        if (subscription) {
            subscription.follow.abort();
            ws.subscriptions?.delete(fileId);

            this.sendMessage(ws, {
                type: 'unsubscribed',
                fileId
            });
        } else {
            this.sendMessage(ws, {
                type: 'error',
                fileId,
                message: 'Not subscribed to this file'
            });
        }
    }

    /**
     * Handle filter message (for future use)
     */
    private async handleFilter(ws: ClientWebSocket, message: FilterMessage): Promise<void> {
        // Filters will be applied client-side for now
        // In the future, we can implement server-side filtering
        this.sendMessage(ws, {
            type: 'filter-applied',
            fileId: message.fileId,
            filters: message.filters
        });
    }

    /**
     * Start streaming log file
     */
    private async startStreaming(
        ws: ClientWebSocket,
        fileId: string,
        subscription: Subscription
    ): Promise<void> {
        const { filePath, pluginId, logType } = subscription;

        try {
            // Get readCompressed from plugin settings
            const pluginConfig = PluginConfigRepository.findByPluginId(pluginId);
            const readCompressed = (pluginConfig?.settings?.readCompressed as boolean) ?? false;

            // Stream and parse log file
            await logParserService.streamAndParseLogFile(
                {
                    pluginId,
                    filePath,
                    logType,
                    follow: true,
                    fromLine: 0,
                    readCompressed,
                    signal: subscription.follow.signal
                },
                (result) => {
                    // Send parsed log line to client
                    if (ws.readyState === WebSocket.OPEN) {
                        this.sendMessage(ws, {
                            type: 'log-line',
                            fileId,
                            log: result.parsed,
                            lineNumber: result.raw.lineNumber
                        });
                    }
                }
            );
        } catch (error) {
            logger.error('LogViewerWS', `Error streaming ${filePath}:`, error);
            this.sendMessage(ws, {
                type: 'error',
                fileId,
                message: `Error streaming: ${error instanceof Error ? error.message : String(error)}`
            });
        }
    }

    /**
     * Send message to client
     */
    private sendMessage(ws: ClientWebSocket, message: Record<string, unknown>): void {
        if (ws.readyState === WebSocket.OPEN) {
            try {
                const jsonMessage = JSON.stringify(message);
                ws.send(jsonMessage);
            } catch (error) {
                logger.error('LogViewerWS', 'Error sending message:', error);
            }
        }
    }

    /**
     * Close the WebSocket server
     */
    close() {
        if (this.pingInterval) {
            clearInterval(this.pingInterval);
            this.pingInterval = null;
        }

        if (this.wss) {
            // Clean up all subscriptions
            this.wss.clients.forEach((ws) => stopSubscriptions(ws as ClientWebSocket));

            this.wss.close();
            this.wss = null;
        }

        logger.debug('LogViewerWS', 'Log Viewer WebSocket service closed');
    }
}

export const logViewerWebSocket = new LogViewerWebSocketService();
