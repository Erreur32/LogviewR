/**
 * Run-4 parser fixes: journald JSON fields that are not strings, and the IPv6 sub-pattern of the
 * Apache access regexes (an unbounded form backtracked quadratically on long ':' runs).
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseJournaldJson } from '../JournaldJsonParser.js';
import { ApacheParser } from '../../apache/ApacheParser.js';

describe('journald JSON with non-string fields', () => {
    it('ignores object PRIORITY, _PID and __REALTIME_TIMESTAMP instead of throwing', () => {
        const line = JSON.stringify({
            PRIORITY: { toString: 1 }, _PID: { toString: 1 }, SYSLOG_PID: '42',
            __REALTIME_TIMESTAMP: { toString: 1 }, _HOSTNAME: { a: 1 }, MESSAGE: 'hello'
        });
        const entry = parseJournaldJson(line);
        assert.ok(entry);
        assert.equal(entry.message, 'hello');
        assert.equal(entry.level, 'info');
        assert.equal(entry.pid, 42);
        assert.equal(entry.hostname, undefined);
    });

    it('still reads the usual string fields and numeric ones', () => {
        const entry = parseJournaldJson(JSON.stringify({
            PRIORITY: 3, _PID: '1234', __REALTIME_TIMESTAMP: '1700000000000000', _SYSTEMD_UNIT: 'sshd.service', MESSAGE: 'x'
        }));
        assert.ok(entry);
        assert.equal(entry.level, 'error');
        assert.equal(entry.pid, 1234);
        assert.equal(entry.service, 'sshd.service');
        assert.equal((entry.timestamp as Date).getTime(), 1_700_000_000_000);
    });

    it('returns null for JSON that is not an object', () => {
        assert.equal(parseJournaldJson('null'), null);
        assert.equal(parseJournaldJson('[1,2]'), null);
    });
});

describe('Apache access IP pattern', () => {
    it('parses IPv4 and IPv6 clients', () => {
        const tail = ' - - [01/Jan/2026:00:00:00 +0000] "GET / HTTP/1.1" 200 1 "-" "curl"';
        assert.equal(ApacheParser.parseAccessLine('192.0.2.1' + tail)?.ip, '192.0.2.1');
        assert.equal(ApacheParser.parseAccessLine('2001:db8::1' + tail)?.ip, '2001:db8::1');
    });

    it('stays fast on a long run of colons in an address slot', () => {
        const tail = 'x - - [01/Jan/2026:00:00:00 +0000] "GET / HTTP/1.1" 200 1 "-" "-"';
        const lines = [':'.repeat(8000) + tail, '[01/Jan/2026:00:00:00 +0000] 192.0.2.1 ' + ':'.repeat(8000) + tail];
        const t0 = performance.now();
        for (const line of lines) ApacheParser.parseAccessLine(line);
        assert.ok(performance.now() - t0 < 50, `took ${performance.now() - t0} ms`);
    });
});
