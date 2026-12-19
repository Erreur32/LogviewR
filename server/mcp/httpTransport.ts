/**
 * Remote HTTP MCP transport (Streamable HTTP, stateless mode)
 *
 * Mounted inside the existing Express app rather than a separate process:
 * network_mode: host already exposes any bound port, and this avoids a
 * second SQLite connection contending for the same WAL file. The stdio
 * transport (server/mcp/index.ts) is untouched and keeps working for local
 * Claude Code/Desktop sessions.
 *
 * Stateless per the SDK's own reference pattern
 * (examples/server/simpleStatelessStreamableHttp.js): no session ID, a fresh
 * McpServer + StreamableHTTPServerTransport per request, closed on
 * completion. No session state means nothing to hijack or replay: every
 * call is authenticated independently by requireMcpToken.
 */

import { Router } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { buildLogviewrMcpServer } from './buildServer.js';
import { requireMcpToken, mcpHttpRateLimit } from './httpAuth.js';
import { logger } from '../utils/logger.js';

const router = Router();

/** Messages accepted in one POST: the rate limit counts requests, the SDK alone allows 100 calls in each */
export const MAX_MCP_BATCH = 10;

export function isBatchAllowed(body: unknown): boolean {
    return !Array.isArray(body) || body.length <= MAX_MCP_BATCH;
}

router.post('/', mcpHttpRateLimit, requireMcpToken, async (req, res) => {
    if (!isBatchAllowed(req.body)) {
        res.status(400).json({
            jsonrpc: '2.0',
            error: { code: -32600, message: `Batch too large (${MAX_MCP_BATCH} messages at most)` },
            id: null,
        });
        return;
    }
    const server = buildLogviewrMcpServer();
    try {
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        res.on('close', () => {
            transport.close();
            server.close();
        });
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
    } catch (error) {
        logger.error('McpHttp', 'Error handling /mcp request:', error);
        if (!res.headersSent) {
            res.status(500).json({
                jsonrpc: '2.0',
                error: { code: -32603, message: 'Internal server error' },
                id: null,
            });
        }
    }
});

router.get('/', mcpHttpRateLimit, requireMcpToken, (_req, res) => {
    res.status(405).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed. This endpoint only accepts POST (stateless mode).' },
        id: null,
    });
});

router.delete('/', mcpHttpRateLimit, requireMcpToken, (_req, res) => {
    res.status(405).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed. This endpoint is stateless, there is no session to delete.' },
        id: null,
    });
});

export default router;
