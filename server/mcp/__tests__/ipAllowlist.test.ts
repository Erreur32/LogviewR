/**
 * ipMatchesEntry must see an IPv4-mapped IPv6 address, dotted or hex, as the
 * IPv4 it wraps: otherwise "::ffff:c0a8:101" slips past the MCP never-ban ranges.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalizeIp, ipMatchesEntry } from '../ipAllowlist.js';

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

// Security audit run-2: IPv6 literals with a dotted IPv4 tail made the never-ban check fail open
describe('IPv6 with an embedded dotted IPv4 tail', () => {
    it('matches every textual form of a LAN address against its range', () => {
        for (const ip of ['0:0:0:0:0:ffff:192.168.1.1', '::0:ffff:192.168.1.1', '::ffff:192.168.1.1']) {
            assert.equal(ipMatchesEntry(ip, '192.168.0.0/16'), true, ip);
        }
        assert.equal(ipMatchesEntry('::0.0.0.1', '::1'), true);
        assert.equal(ipMatchesEntry('fd12::0.0.0.1', 'fc00::/7'), true);
    });
});

describe('canonicalizeIp', () => {
    it('reduces IPv4-mapped forms to plain IPv4', () => {
        assert.equal(canonicalizeIp('0:0:0:0:0:ffff:192.168.1.1'), '192.168.1.1');
        assert.equal(canonicalizeIp('::ffff:c0a8:101'), '192.168.1.1');
        assert.equal(canonicalizeIp(' 8.8.8.8 '), '8.8.8.8');
    });
    it('writes other IPv6 in RFC 5952 compressed form (as fail2ban stores it)', () => {
        assert.equal(canonicalizeIp('::0.0.0.1'), '::1');
        assert.equal(canonicalizeIp('2001:DB8::1'), '2001:db8::1');
        // RFC 5952: longest zero run compressed, first one on a tie, single zero group kept
        assert.equal(canonicalizeIp('2001:db8:0:0:1:0:0:1'), '2001:db8::1:0:0:1');
        assert.equal(canonicalizeIp('2001:0db8:0:1:1:1:1:1'), '2001:db8:0:1:1:1:1:1');
        assert.equal(canonicalizeIp('0:0:0:0:0:0:0:0'), '::');
        assert.equal(canonicalizeIp('fe80:0:0:0:0:0:0:0'), 'fe80::');
    });
    it('returns null for anything it cannot parse (fail closed)', () => {
        for (const bad of ['fe80::1%eth0', '1.2.3', '1.2.3.999', 'abc', '', '::ffff:1.2.3.4.5']) {
            assert.equal(canonicalizeIp(bad), null, bad);
        }
    });
});
