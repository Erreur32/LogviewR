import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstIpv6 } from '../ipv6Extract.js';
import { parseJournaldJson } from '../JournaldJsonParser.js';
import { MailLogParser } from '../MailLogParser.js';

const journald = (message: unknown) => parseJournaldJson(JSON.stringify({ MESSAGE: message }));

test('firstIpv6: bracketed and bare addresses, never PIDs or words', () => {
    assert.equal(firstIpv6('connect from unknown[2001:db8::1]', false), '2001:db8::1');
    assert.equal(firstIpv6('postfix/smtpd[1234]: hello', false), undefined);
    assert.equal(firstIpv6('Failed password from 2001:db8::42 port 22', true), '2001:db8::42');
    assert.equal(firstIpv6('Failed password from 2001:db8::42 port 22', false), undefined);
    assert.equal(firstIpv6('Started Daily apt upgrade and clean activities', true), undefined);
    assert.equal(firstIpv6('at 10:15:30 nothing', true), undefined);
});

test('IPv6 extraction stays linear on a long run of colons', () => {
    const line = 'x [' + ':'.repeat(48_000);
    const t0 = performance.now();
    journald(line);
    MailLogParser.parseMailLine('Dec 15 10:00:00 host postfix/smtpd[1]: ' + line.slice(0, 9000));
    assert.ok(performance.now() - t0 < 200, 'extraction must not backtrack');
});

test('parseJournaldJson: IP fields and non-string MESSAGE', () => {
    assert.equal(journald('Started Daily apt upgrade')?.ipAddress, undefined);
    assert.equal(journald('Accepted password for bob from 192.0.2.7')?.ipAddress, '192.0.2.7');
    assert.equal(journald('Accepted password for bob from 2001:db8::7 port 22')?.ipAddress, '2001:db8::7');
    // journalctl -o json writes non-printable messages as byte arrays
    assert.equal(journald([104, 105, 27])?.message, 'hi\u001b');
    assert.equal(journald({ a: 1 })?.message, '{"a":1}');
    assert.equal(journald(42)?.message, '42');
});
