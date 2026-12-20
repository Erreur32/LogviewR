import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CustomLogParser } from '../CustomLogParser.js';
import { formatSyslogTimestamp } from '../TimestampParser.js';

const dateOf = (line: string) => CustomLogParser.parseCustomLine(line, { regex: '.*' })?.timestamp as Date | undefined;

test('a syslog date gets its year, not 2001', () => {
    const recent = new Date(Math.floor(Date.now() / 1000) * 1000 - 3_600_000);
    assert.deepEqual(dateOf(`${formatSyslogTimestamp(recent)} host app: started`), recent);
});

test('an ISO date keeps its time zone', () => {
    for (const iso of ['2026-01-15T10:30:45Z', '2026-01-15T10:30:45.123Z', '2026-01-15T10:30:45+02:00']) {
        assert.equal(dateOf(`${iso} app: started`)?.getTime(), Date.parse(iso), iso);
    }
});

test('Unix dates, and lines without a date', () => {
    assert.equal(dateOf('1768473045 started')?.getTime(), 1768473045000);
    assert.equal(dateOf('1768473045123 started')?.getTime(), 1768473045123);
    assert.equal(dateOf('started'), undefined);
});
