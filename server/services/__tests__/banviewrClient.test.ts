/**
 * Tests for banviewrClient (read-only BanviewR bridge)
 *
 * Uses Node.js built-in test runner (node:test + node:assert). fetch is replaced per test.
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';

// Dynamic import: banviewrClient -> AppConfig -> connection.ts, which freezes its DB path at
// module evaluation; static imports would run before the :memory: assignment above.
const {
    banviewrGet,
    clearBanviewrCache,
    findReadRoute,
    getBanviewrConfig,
    getIpSummary,
    isBanviewrError,
    isBanviewrToken,
    normalizeBanviewrUrl,
    redactForClients,
    saveBanviewrConfig,
    sanitizeQuery,
    validateBanviewrUrl,
} = await import('../banviewrClient.js');
const { initializeDatabase, closeDatabase } = await import('../../database/connection.js');
const { PluginConfigRepository } = await import('../../database/models/PluginConfig.js');

const realFetch = globalThis.fetch;

const config = { enabled: true, url: 'http://banviewr.lan', token: 'read-token-123456' };

interface FetchSpy { calls: Array<[string, RequestInit]> }

function mockFetch(body: unknown, status = 200): FetchSpy {
    const spy: FetchSpy = { calls: [] };
    globalThis.fetch = (async (url: string, init: RequestInit) => {
        spy.calls.push([url, init]);
        return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    return spy;
}

function restoreFetch(): void {
    globalThis.fetch = realFetch;
}

function codeOf(res: { ok: boolean; code?: string }): string | undefined {
    return res.ok ? undefined : res.code;
}

describe('banviewrClient allow-list', () => {
    it('accepts the read routes LogviewR uses', () => {
        for (const path of ['/health', '/hosts', '/all/stats', '/all/history', '/all/threats', '/all/bans', '/all/jails',
            '/hosts/1/firewall', '/hosts/1/firewall/sets', '/hosts/1/firewall/sets/entries', '/hosts/2/blocklists',
            '/hosts/2/logs', '/hosts/2/attempts', '/hosts/1/ips/203.0.113.9/blocklists', '/hosts/1/ips/2001:db8::1/blocklists']) {
            assert.notEqual(findReadRoute(path), null, path);
        }
    });

    it('refuses write, admin and config routes', () => {
        for (const path of ['/hosts/1/jails/sshd/ban', '/hosts/1/jails/sshd/unban', '/hosts/1/config/file', '/hosts/1/config/files',
            '/hosts/1/diagnostics', '/audit', '/tokens', '/webhooks', '/hosts/abc/firewall', '/all/bans/../tokens', '/mcp']) {
            assert.equal(findReadRoute(path), null, path);
        }
    });

    it('refuses dot segments and non-IP address segments', () => {
        for (const path of ['/hosts/1/ips/../blocklists', '/hosts/1/ips/./blocklists', '/hosts/1/ips/aaaa/blocklists', '/all/../hosts']) {
            assert.equal(findReadRoute(path), null, path);
        }
    });

    it('drops blocklist URLs before they reach the browser', () => {
        const out = redactForClients('/hosts/1/blocklists', { ok: true, blocklists: [{ id: 1, name: 'x', url: 'https://feed.example/?key=secret' }] });
        assert.deepEqual(out.blocklists, [{ id: 1, name: 'x' }]);
    });

    it('keeps only plain query keys and short values', () => {
        const params = sanitizeQuery({ limit: 50, ip: '203.0.113.9', 'bad-key': 'x', long: 'a'.repeat(300), obj: { a: 1 }, ids: ['a', 'b'] });
        assert.equal(params.get('limit'), '50');
        assert.equal(params.get('ip'), '203.0.113.9');
        assert.deepEqual(params.getAll('ids'), ['a', 'b']);
        assert.equal(params.has('bad-key'), false);
        assert.equal(params.has('long'), false);
        assert.equal(params.has('obj'), false);
    });

    it('validates and normalizes the URL', () => {
        assert.equal(validateBanviewrUrl('https://banviewr.lan'), null);
        assert.notEqual(validateBanviewrUrl('ftp://banviewr.lan'), null);
        assert.notEqual(validateBanviewrUrl('http://user:pass@banviewr.lan'), null);
        assert.notEqual(validateBanviewrUrl('not a url'), null);
        assert.equal(normalizeBanviewrUrl(' https://banviewr.lan/api/ '), 'https://banviewr.lan');
    });
});

describe('isBanviewrToken', () => {
    it('accepts a full bvr_ token', () => {
        assert.equal(isBanviewrToken('bvr_' + 'aB3-_x'.repeat(7) + 'q'), true);
    });
    it('refuses a password, the short list prefix and an empty value', () => {
        assert.equal(isBanviewrToken('MyPassw0rd-2026!xy'), false);
        assert.equal(isBanviewrToken('bvr_aB3x9z'), false);
        assert.equal(isBanviewrToken(''), false);
        assert.equal(isBanviewrToken('bvr_' + 'a'.repeat(30) + ' b'), false);
    });
});

describe('banviewrGet', () => {
    beforeEach(() => clearBanviewrCache());
    afterEach(() => restoreFetch());

    it('unwraps a successful answer and sends the token', async () => {
        const fetchFn = mockFetch({ success: true, result: { ok: true, stats: { totalBans: 3 } } });
        const res = await banviewrGet('/all/stats', { days: 1 }, { config });
        assert.equal(isBanviewrError(res), false);
        assert.deepEqual(res, { ok: true, data: { ok: true, stats: { totalBans: 3 } } });
        const [url, init] = fetchFn.calls[0];
        assert.equal(url, 'http://banviewr.lan/api/all/stats?days=1');
        assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer read-token-123456');
    });

    it('reports a BanviewR error given in a 200 answer', async () => {
        mockFetch({ success: true, result: { ok: false, code: 'FORBIDDEN', error: 'Scope too low' } });
        const res = await banviewrGet('/all/bans', {}, { config });
        assert.deepEqual(res, { ok: false, code: 'FORBIDDEN', error: 'Scope too low' });
    });

    it('never calls BanviewR for a route outside the allow-list', async () => {
        const fetchFn = mockFetch({ success: true, result: { ok: true } });
        const res = await banviewrGet('/hosts/1/jails/sshd/ban', {}, { config });
        assert.equal(codeOf(res), 'NOT_ALLOWED');
        assert.equal(fetchFn.calls.length, 0);
    });

    it('does not send the token to the public health route', async () => {
        const fetchFn = mockFetch({ success: true, result: { ok: true, version: '0.33.0', readOnly: false } });
        await banviewrGet('/health', {}, { config });
        const [, init] = fetchFn.calls[0];
        assert.equal((init.headers as Record<string, string>).Authorization, undefined);
    });

    it('refuses to read when the integration is off', async () => {
        const fetchFn = mockFetch({ success: true, result: { ok: true } });
        const res = await banviewrGet('/all/stats', {}, { config: { ...config, enabled: false } });
        assert.equal(codeOf(res), 'NOT_CONFIGURED');
        assert.equal(fetchFn.calls.length, 0);
    });

    it('caches answers for the route lifetime', async () => {
        const fetchFn = mockFetch({ success: true, result: { ok: true, bans: [] } });
        await banviewrGet('/all/bans', {}, { config });
        await banviewrGet('/all/bans', {}, { config });
        assert.equal(fetchFn.calls.length, 1);
    });

    it('turns a network failure into UNREACHABLE', async () => {
        globalThis.fetch = (async () => { throw new TypeError('fetch failed'); }) as typeof fetch;
        const res = await banviewrGet('/hosts', {}, { config });
        assert.equal(codeOf(res), 'UNREACHABLE');
    });
});

describe('getIpSummary', () => {
    afterEach(() => restoreFetch());

    it('rejects something that is not an address before any request', async () => {
        const fetchFn = mockFetch({});
        const res = await getIpSummary('../../tokens');
        assert.equal(codeOf(res), 'VALIDATION');
        assert.equal(fetchFn.calls.length, 0);
    });
});

describe('plugin switch', () => {
    beforeEach(() => initializeDatabase());
    afterEach(() => closeDatabase());

    it('keeps the 0.17.0 flag until the plugin row exists, then follows the row', () => {
        saveBanviewrConfig({ url: 'http://banviewr.lan', token: 'read-token-123456' });
        assert.equal(getBanviewrConfig().enabled, false);
        saveBanviewrConfig({ enabled: true });
        assert.equal(PluginConfigRepository.findByPluginId('banviewr')?.enabled, true);
        // The plugin card toggle writes the row only
        PluginConfigRepository.upsert({ pluginId: 'banviewr', enabled: false, settings: {} });
        assert.equal(getBanviewrConfig().enabled, false);
    });

    it('never stores the token in the plugin row (its settings reach the browser)', () => {
        saveBanviewrConfig({ url: 'http://banviewr.lan', token: 'read-token-123456', enabled: true });
        const row = PluginConfigRepository.findByPluginId('banviewr');
        assert.ok(row);
        assert.equal(JSON.stringify(row.settings).includes('read-token'), false);
    });
});
