/**
 * Tests for clientIpFromChain: the forwarded chain is read right to left and only through
 * trusted proxies, so a forged left part of X-Forwarded-For is ignored.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clientIpFromChain } from '../clientIp.js';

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
