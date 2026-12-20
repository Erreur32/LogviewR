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
import { NpmParser } from '../../npm/NpmParser.js';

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

// Full audit of v0.24.0: one line of spaces held the server for seconds (4 KB) or far more (64 KB)
describe('bracketed fields without a closing bracket', () => {
    const npm = '[20/Dec/2026:12:00:00 +0000] - 200 200 - GET https example.com "/" [Client 192.0.2.1] [Length 1] ';
    const spaces = (n: number) => ' '.repeat(n);
    const stamp = '[Sat Dec 20 12:00:00.123456 2026]';

    it('are refused quickly', () => {
        const started = performance.now();
        NpmParser.parseAccessLine(`${npm}[Gzip${spaces(60_000)}`);
        NpmParser.parseAccessLine(`${npm}[Gzip${spaces(1_300)}1] [Sent-to${spaces(2_600)}`);
        NpmParser.parseAccessLine(`${npm.replace('- 200 200', '200')}[Gzip${spaces(60_000)}`);
        ApacheParser.parseErrorLine(`${stamp} [core:error] [client${spaces(60_000)}`);
        ApacheParser.parseErrorLine(`${stamp} [error] [client${spaces(60_000)}`);
        ApacheParser.parseErrorLine(`PHP Warning: ${'[client x'.repeat(6_000)}`);
        assert.ok(performance.now() - started < 500, `${performance.now() - started} ms`);
    });

    it('keep the values of ordinary lines', () => {
        const entry = NpmParser.parseAccessLine(`${npm}[Gzip 2.5] [Sent-to 10.0.0.1] "Agent/1.0" "https://example.com/"`);
        assert.deepEqual([entry?.gzip, entry?.upstream, entry?.status, entry?.userAgent], ['2.5', '10.0.0.1', 200, 'Agent/1.0']);
        const plain = NpmParser.parseAccessLine(`${npm.replace('- 200 200', '200')}[Gzip -] "Agent/1.0" "-"`);
        assert.deepEqual([plain?.gzip, plain?.status], ['-', 200]);
        const error = ApacheParser.parseErrorLine(`${stamp} [authz_core:error] [pid 12:tid 34] [client 192.0.2.1:555] AH01630: denied`);
        assert.equal(error?.ip ?? (error as { clientIp?: string } | null)?.clientIp, '192.0.2.1');
    });
});
