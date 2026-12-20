/**
 * Trusted proxies set in the interface: checked, used at once, kept after a restart, and never
 * a way to shut oneself out.
 */

import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';
delete process.env.TRUSTED_PROXY_IPS;
delete process.env.REQUIRE_HTTPS;

const { closeDatabase, initializeDatabase } = await import('../../database/connection.js');
const { authService } = await import('../../services/authService.js');
const { loadTrustedProxies, parseProxy } = await import('../../services/trustedProxies.js');
const { getTrustedProxyIps, setSavedProxyIps } = await import('../../utils/clientIp.js');
const { errorHandler } = await import('../../middleware/errorHandler.js');
const { UserRepository } = await import('../../database/models/User.js');
const { default: securityRoutes } = await import('../security.js');

const PW = 'made-up-pass-1';
const NPM = '192.0.2.150';

describe('trusted proxies', () => {
    let server: http.Server;
    let token = '';
    // Address of the machine that connects: the tests all come from loopback
    let peer = '127.0.0.1';

    const call = async (method: string, ips?: unknown, headers: Record<string, string> = {}) => {
        const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/security/trusted-proxies`, {
            method,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...headers },
            body: method === 'PUT' ? JSON.stringify({ ips }) : undefined,
        });
        const json = await res.json() as { result?: any; error?: { code?: string } };
        return { status: res.status, result: json.result, code: json.error?.code };
    };

    before(async () => {
        const app = express();
        app.use((req, _res, next) => {
            Object.defineProperty(req.socket, 'remoteAddress', { value: peer, configurable: true });
            next();
        });
        app.use(express.json());
        app.use('/security', securityRoutes);
        app.use(errorHandler);
        server = app.listen(0, '127.0.0.1');
        await new Promise((resolve) => { server.once('listening', resolve); });
    });
    after(() => {
        server.close();
        closeDatabase();
    });
    beforeEach(async () => {
        closeDatabase();
        initializeDatabase();
        loadTrustedProxies();
        peer = '127.0.0.1';
        delete process.env.TRUSTED_PROXY_IPS;
        delete process.env.REQUIRE_HTTPS;
        const admin = await authService.registerFirstAdmin({ username: 'alice', email: 'a@example.test', password: PW });
        token = authService.issueToken(UserRepository.findById(admin.id)!);
    });

    it('names the proxy in front, then shows the real address once it is trusted', async () => {
        peer = `::ffff:${NPM}`;
        const through = { 'X-Forwarded-For': '203.0.113.5' };
        assert.deepEqual((await call('GET', undefined, through)).result, { saved: [], fromEnv: [], clientIp: NPM, detected: NPM });
        assert.equal((await call('GET')).result.detected, null, 'a client that comes directly is not a proxy');
        assert.deepEqual((await call('PUT', [NPM], through)).result, { saved: [NPM], fromEnv: [], clientIp: '203.0.113.5', detected: null });
        setSavedProxyIps([]);
        loadTrustedProxies();
        assert.deepEqual((await call('GET', undefined, through)).result.saved, [NPM], 'still there after a restart');
        assert.deepEqual((await call('PUT', [], through)).result.saved, []);
        loadTrustedProxies();
        assert.ok(!getTrustedProxyIps().includes(NPM), 'removed for good');
    });

    it('adds to TRUSTED_PROXY_IPS, which it cannot remove', async () => {
        process.env.TRUSTED_PROXY_IPS = '10.0.0.5';
        const { result } = await call('PUT', [` ${NPM} `, NPM, '10.0.0.5', '10.1.0.0/16']);
        assert.deepEqual([result.saved, result.fromEnv], [[NPM, '10.0.0.5', '10.1.0.0/16'], ['10.0.0.5']]);
        await call('PUT', []);
        assert.deepEqual(getTrustedProxyIps(), ['127.0.0.1', '::1', '10.0.0.5']);
    });

    it('refuses what is not an address, or would trust everyone', async () => {
        for (const bad of ['', 'npm.example.test', '10.0.0.5:81', '10.0.0.0/33', '1.2.3.4/8/8', '0.0.0.0/0', '::/0', '10.0.0.1,0.0.0.0/0', '::ffff:0:0/96']) {
            assert.equal(parseProxy(bad), null, bad);
            assert.equal((await call('PUT', [NPM, bad])).code, 'INVALID_PROXY', bad);
        }
        for (const bad of [undefined, NPM, [1], Array(21).fill(NPM)]) assert.equal((await call('PUT', bad)).code, 'INVALID_PROXY');
        assert.deepEqual((await call('GET')).result.saved, []);
        assert.equal(parseProxy('FD00:0::1/64'), 'fd00::1/64');
    });

    it('keeps the proxy in use when HTTPS is required: without it nobody could come back', async () => {
        peer = NPM;
        const through = { 'X-Forwarded-For': '203.0.113.5', 'X-Forwarded-Proto': 'https' };
        await call('PUT', [NPM], through);
        process.env.REQUIRE_HTTPS = 'true';
        assert.equal((await call('PUT', [], through)).code, 'PROXY_IN_USE');
        assert.deepEqual((await call('PUT', ['192.0.2.0/24'], through)).result.saved, ['192.0.2.0/24']);
    });

    it('is for admins only', async () => {
        const viewer = await authService.register({ username: 'bob', email: 'b@example.test', password: PW });
        token = authService.issueToken(UserRepository.findById(viewer.id)!);
        assert.equal((await call('GET')).status, 403);
        assert.equal((await call('PUT', [NPM])).status, 403);
        assert.ok(!getTrustedProxyIps().includes(NPM));
    });
});
