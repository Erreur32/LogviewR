/**
 * The /mcp rate limit counts HTTP requests, so one request must not carry many tool calls.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';

// Dynamic import: connection.ts reads DATABASE_PATH at load time.
const { isBatchAllowed, MAX_MCP_BATCH } = await import('../httpTransport.js');

describe('/mcp JSON-RPC batches', () => {
    const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ip_lookup' } };

    it('accepts a single message and a small batch', () => {
        assert.equal(isBatchAllowed(call), true);
        assert.equal(isBatchAllowed(Array(MAX_MCP_BATCH).fill(call)), true);
    });

    it('refuses a batch over the limit', () => {
        assert.equal(isBatchAllowed(Array(MAX_MCP_BATCH + 1).fill(call)), false);
    });
});
