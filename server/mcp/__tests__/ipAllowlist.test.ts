/**
 * ipMatchesEntry must see an IPv4-mapped IPv6 address, dotted or hex, as the
 * IPv4 it wraps: otherwise "::ffff:c0a8:101" slips past the MCP never-ban ranges.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ipMatchesEntry } from '../ipAllowlist.js';

describe('ipMatchesEntry with IPv4-mapped IPv6', () => {
    it('matches the hex form against an IPv4 CIDR', () => {
        assert.equal(ipMatchesEntry('::ffff:c0a8:101', '192.168.0.0/16'), true);
        assert.equal(ipMatchesEntry('::FFFF:C0A8:0101', '192.168.1.1'), true);
        assert.equal(ipMatchesEntry('::ffff:7f00:1', '127.0.0.0/8'), true);
    });
    it('matches the dotted form', () => {
        assert.equal(ipMatchesEntry('::ffff:10.1.2.3', '10.0.0.0/8'), true);
    });
    it('keeps plain IPv6 and unrelated IPv4 out', () => {
        assert.equal(ipMatchesEntry('::ffff:808:808', '192.168.0.0/16'), false);
        assert.equal(ipMatchesEntry('2001:db8::1', '192.168.0.0/16'), false);
    });
});
