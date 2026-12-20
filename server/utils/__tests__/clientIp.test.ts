/**
 * Tests for clientIpFromChain: the forwarded chain is read right to left and only through
 * trusted proxies, so a forged left part of X-Forwarded-For is ignored.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clientIpFromChain, isTrustedProxy, resolveClientIp } from '../clientIp.js';
import express from 'express';
import type { AddressInfo } from 'node:net';

const TRUSTED = ['127.0.0.1', '::1'];

describe('clientIpFromChain', () => {
    it('ignores X-Forwarded-For when the peer is not a trusted proxy', () => {
        assert.equal(clientIpFromChain('203.0.113.9', '1.2.3.4', TRUSTED), '203.0.113.9');
    });

    it('takes the address appended by the trusted proxy, not the forged one before it', () => {
        // client sent "X-Forwarded-For: 1.2.3.4", nginx appended the real address
        assert.equal(clientIpFromChain('127.0.0.1', '1.2.3.4, 198.51.100.7', TRUSTED), '198.51.100.7');
    });

    it('skips several trusted hops', () => {
        assert.equal(clientIpFromChain('::ffff:127.0.0.1', '198.51.100.7, 10.0.0.2', [...TRUSTED, '10.0.0.2']), '198.51.100.7');
    });

    it('falls back to the peer when there is no header', () => {
        assert.equal(clientIpFromChain('127.0.0.1', undefined, TRUSTED), '127.0.0.1');
    });
});

describe('trust proxy of Express', () => {
    it('reads the address and the protocol from a declared proxy only, from the right', async () => {
        const app = express().set('trust proxy', isTrustedProxy);
        app.get('/', (req, res) => { res.json([req.ip, req.protocol, resolveClientIp(req)]); });
        const server = app.listen(0, '127.0.0.1');
        await new Promise((resolve) => { server.once('listening', resolve); });
        const ask = async () => (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, {
            headers: { 'X-Forwarded-For': '203.0.113.5, 198.51.100.7, 192.0.2.1', 'X-Forwarded-Proto': 'https', 'X-Real-IP': '203.0.113.6' }
        })).json() as Promise<string[]>;
        const before = process.env.TRUSTED_PROXY_IPS;
        try {
            delete process.env.TRUSTED_PROXY_IPS;
            assert.deepEqual(await ask(), ['192.0.2.1', 'https', '192.0.2.1'], 'loopback only by default');
            process.env.TRUSTED_PROXY_IPS = '192.0.2.0/24';
            assert.deepEqual(await ask(), ['198.51.100.7', 'https', '198.51.100.7']);
            assert.equal(isTrustedProxy('198.51.100.7'), false);
            assert.equal(isTrustedProxy('::ffff:127.0.0.1'), true);
        } finally {
            if (before === undefined) delete process.env.TRUSTED_PROXY_IPS;
            else process.env.TRUSTED_PROXY_IPS = before;
            server.close();
        }
    });
    it('does not follow the headers of a peer that is not declared', () => {
        const app = express().set('trust proxy', isTrustedProxy);
        const req = Object.create(app.request, {
            app: { value: app }, headers: { value: { 'x-forwarded-for': '203.0.113.5', 'x-forwarded-proto': 'https' } },
            socket: { value: { remoteAddress: '198.51.100.7' } }, connection: { value: { remoteAddress: '198.51.100.7' } }
        }) as express.Request;
        assert.deepEqual([req.ip, req.protocol, resolveClientIp(req)], ['198.51.100.7', 'http', '198.51.100.7']);
    });
});
