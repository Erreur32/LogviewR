/**
 * REQUIRE_HTTPS transport check: TLS socket, or X-Forwarded-Proto from a trusted proxy only.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyTransport } from '../requireHttps.js';

const TRUSTED = ['127.0.0.1', '::1', '10.0.0.2'];

describe('classifyTransport', () => {
    it('accepts a TLS socket', () => {
        assert.equal(classifyTransport(true, '203.0.113.9', undefined, TRUSTED), 'https');
    });
    it('trusts X-Forwarded-Proto from a trusted proxy only', () => {
        assert.equal(classifyTransport(false, '127.0.0.1', 'https', TRUSTED), 'https');
        assert.equal(classifyTransport(false, '::ffff:10.0.0.2', 'https', TRUSTED), 'https');
        assert.equal(classifyTransport(false, '127.0.0.1', 'http', TRUSTED), 'plain');
        assert.equal(classifyTransport(false, '203.0.113.9', 'https', TRUSTED), 'plain');
    });
    it('lets local calls without a proxy header through (healthcheck)', () => {
        assert.equal(classifyTransport(false, '127.0.0.1', undefined, TRUSTED), 'local');
        assert.equal(classifyTransport(false, '::1', undefined, TRUSTED), 'local');
    });
    it('refuses plain HTTP from anywhere else', () => {
        assert.equal(classifyTransport(false, '192.168.1.20', undefined, TRUSTED), 'plain');
    });
});
