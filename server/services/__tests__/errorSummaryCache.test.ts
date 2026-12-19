/**
 * Error summary cost per request: concurrent requests share one scan, and a user asking for a
 * refresh again and again cannot start a full rescan each time.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';

// Dynamic import: connection.ts reads DATABASE_PATH at load time.
const { initializeDatabase } = await import('../../database/connection.js');
const { getErrorSummaryWithMeta, invalidateErrorSummaryCache, refreshErrorSummary } = await import('../errorSummaryService.js');

describe('error summary cache', () => {
    before(() => { initializeDatabase(); });

    it('shares one scan between concurrent requests', async () => {
        invalidateErrorSummaryCache();
        const [a, b] = await Promise.all([getErrorSummaryWithMeta(), getErrorSummaryWithMeta()]);
        assert.equal(a.result, b.result);
    });

    it('a refresh right after a scan keeps the cached result', async () => {
        invalidateErrorSummaryCache();
        const first = await getErrorSummaryWithMeta();
        assert.equal(refreshErrorSummary(), false);
        const second = await getErrorSummaryWithMeta();
        assert.equal(second.fromCache, true);
        assert.equal(second.result, first.result);
    });

    it('a settings change always forces a new scan, even during a running one', async () => {
        invalidateErrorSummaryCache();
        const running = getErrorSummaryWithMeta();
        invalidateErrorSummaryCache();
        const stale = await running;
        const fresh = await getErrorSummaryWithMeta();
        assert.notEqual(fresh.result, stale.result);
    });
});
