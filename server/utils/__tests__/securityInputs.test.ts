/**
 * Regression tests for the security audit fixes on user input (run-2: login body types,
 * client glob patterns, search regex cost; run-3: regex worker budget, brute-force key
 * namespaces, reverse-DNS cache keys).
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseLoginCredentials } from '../loginInput.js';
import { globToLogRegex, globToRegexStr, sanitizeClientPatterns } from '../globToRegex.js';
import { compileSafeRegex, countUnboundedQuantifiers } from '../safeRegex.js';
import { RegexMatcher, RegexTimeoutError, MAX_CONCURRENT_REGEX_WORKERS } from '../regexWorker.js';
import { bruteForceProtection, userLockKey, ipLockKey } from '../../services/bruteForceProtection.js';
import { reverseDns, dnsCacheSize } from '../../services/ipLookupService.js';
import { intQuery, daysQuery, MAX_PERIOD_DAYS, detectSampleSize } from '../queryParams.js';
import { isAllowedLogtarget, disallowedLogtargets } from '../../plugins/fail2ban/logtarget.js';

describe('parseLoginCredentials', () => {
    it('accepts bounded strings', () => {
        assert.deepEqual(parseLoginCredentials({ username: 'admin', password: 'secret' }), { username: 'admin', password: 'secret' });
    });
    it('refuses arrays, objects, numbers and missing values', () => {
        for (const body of [
            { username: ['admin'], password: 'x' },
            { username: { a: 1 }, password: 'x' },
            { username: 'admin', password: ['x'] },
            { username: 42, password: 'x' },
            { username: '', password: 'x' },
            {},
            null,
            'admin',
        ]) {
            assert.equal(parseLoginCredentials(body), null, JSON.stringify(body));
        }
    });
    it('refuses over-long values', () => {
        assert.equal(parseLoginCredentials({ username: 'a'.repeat(31), password: 'x' }), null);
        assert.equal(parseLoginCredentials({ username: 'admin', password: 'x'.repeat(73) }), null);
    });
});

describe('client glob patterns', () => {
    it('collapses runs of stars into one wildcard', () => {
        assert.equal(globToRegexStr('**********Z'), '.*Z');
        assert.equal(globToRegexStr('*.log'), '[^/]*\\.log');
    });
    it('a long star chain no longer blocks on a non-matching name', () => {
        const re = globToLogRegex('**'.repeat(16) + 'Z');
        const started = Date.now();
        assert.equal(re.test('a'.repeat(64)), false);
        assert.ok(Date.now() - started < 200);
    });
    it('keeps bounded patterns and drops the rest', () => {
        assert.deepEqual(sanitizeClientPatterns('*.log'), ['*.log']);
        assert.deepEqual(sanitizeClientPatterns(['*.log', 42, '*a*b*c*d*e', 'x'.repeat(201)]), ['*.log']);
        assert.equal(sanitizeClientPatterns([]), undefined);
        assert.equal(sanitizeClientPatterns({ a: 1 }), undefined);
        assert.equal(sanitizeClientPatterns(Array(30).fill('*.log'))?.length, 20);
    });
});

describe('search regex limits', () => {
    const limits = { maxLength: 200, maxUnboundedQuantifiers: 3 };
    it('counts only unbounded quantifiers outside classes and escapes', () => {
        assert.equal(countUnboundedQuantifiers('.*.*.*.*.*Z'), 5);
        assert.equal(countUnboundedQuantifiers('a+?b*'), 2);
        assert.equal(countUnboundedQuantifiers('\\d{1,3}\\.\\d{2,}'), 1);
        assert.equal(countUnboundedQuantifiers('[*+]\\*\\+x?'), 0);
    });
    it('refuses the stacked .* pattern from the audit', () => {
        assert.throws(() => compileSafeRegex('.*'.repeat(5) + 'Z', 'i', limits), /unbounded quantifiers/);
        assert.throws(() => compileSafeRegex('a'.repeat(201), '', limits), /too long/);
    });
    it('still accepts ordinary searches', () => {
        assert.ok(compileSafeRegex('GET .*\\.php .* 404', 'i', limits));
        assert.ok(compileSafeRegex('\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}', '', limits));
    });
    it('keeps the old behavior without options (admin parsing regexes)', () => {
        assert.ok(compileSafeRegex('^(\\S+) (\\S+) (\\S+) \\[([^\\]]+)\\] "(\\S+) (\\S+)'));
    });
});

describe('regex worker (run-3: search regex bypasses of the static cap)', () => {
    const line = '[ban] 203.0.113.7 | jail: sshd | failures: 5 | 2026-12-15 12:00 extra padding text';

    it('matches lines in order with the given flags', async () => {
        const m = new RegexMatcher('JAIL: (sshd|nginx)', 'i');
        try {
            assert.deepEqual(await m.match([line, 'nothing here', 'jail: nginx']), [true, false, true]);
        } finally {
            m.close();
        }
    });

    it('stops super-linear patterns the static checks accept, without blocking the event loop', async () => {
        // Each of these passes compileSafeRegex with the search limits (see audit run-3)
        for (const pattern of ['(.|.)*Z', '.{0,9999}.{0,9999}.{0,9999}.{0,9999}Z', '.*.*.*Z']) {
            const m = new RegexMatcher(pattern, '', { batchTimeoutMs: 300, totalBudgetMs: 1000 });
            const lines = Array.from({ length: 2000 }, () => line.repeat(3));
            const started = Date.now();
            let ticks = 0;
            const ticker = setInterval(() => { ticks++; }, 20);
            try {
                await assert.rejects(m.match(lines), RegexTimeoutError, pattern);
            } finally {
                clearInterval(ticker);
                m.close();
            }
            assert.ok(Date.now() - started < 3000, `${pattern} stopped in time`);
            assert.ok(ticks > 0, `${pattern}: event loop kept running`);
        }
    });

    it('rejects every call once the total budget is spent', async () => {
        const m = new RegexMatcher('(.|.)*Z', '', { batchTimeoutMs: 200, totalBudgetMs: 200 });
        try {
            await assert.rejects(m.match([line.repeat(3)]), RegexTimeoutError);
            await assert.rejects(m.match(['short']), RegexTimeoutError);
        } finally {
            m.close();
        }
    });
    it('caps concurrent regex workers and frees the slot on close', () => {
        const started: RegexMatcher[] = [];
        try {
            while (RegexMatcher.canStart()) started.push(new RegexMatcher('a', ''));
            assert.equal(started.length, MAX_CONCURRENT_REGEX_WORKERS);
            started.pop()!.close();
            assert.equal(RegexMatcher.canStart(), true);
        } finally {
            for (const m of started) m.close();
        }
    });
});

describe('brute-force key namespaces (run-3)', () => {
    it('failed logins with an IP string as username never lock that address', () => {
        const ip = '192.0.2.10';
        const { maxAttempts } = bruteForceProtection.getConfig();
        try {
            for (let i = 0; i < maxAttempts; i++) bruteForceProtection.recordFailedAttempt(userLockKey(ip), '198.51.100.7');
            assert.equal(bruteForceProtection.isBlocked(userLockKey(ip)), true);
            assert.equal(bruteForceProtection.isBlocked(ipLockKey(ip)), false);
        } finally {
            bruteForceProtection.unblock(userLockKey(ip));
        }
    });
    it('lists the prefixed key, which unblock accepts', () => {
        const ip = '192.0.2.11';
        const { maxAttempts } = bruteForceProtection.getConfig();
        for (let i = 0; i < maxAttempts; i++) bruteForceProtection.recordFailedAttempt(ipLockKey(ip), ip);
        const listed = bruteForceProtection.getBlockedIdentifiers().map((b) => b.identifier);
        assert.ok(listed.includes(`ip:${ip}`));
        assert.equal(bruteForceProtection.unblock(`ip:${ip}`), true);
        assert.equal(bruteForceProtection.isBlocked(ipLockKey(ip)), false);
    });
});

describe('reverse-DNS cache keys (run-3)', () => {
    it('never looks up nor caches strings that are not IP literals', async () => {
        const before = dnsCacheSize();
        for (const junk of ['a'.repeat(300), 'not-an-ip', '1.2.3', '../etc', '']) {
            assert.equal(await reverseDns(junk), null);
        }
        assert.equal(dnsCacheSize(), before);
    });
});

describe('fail2ban query bounds (run-3 needs-validation items)', () => {
    it('limit is clamped on both sides: -1 never reaches SQLite as "no limit"', () => {
        assert.equal(intQuery('-1', 500, 1, 5000), 1);
        assert.equal(intQuery('999999', 500, 1, 5000), 5000);
        assert.equal(intQuery(undefined, 500, 1, 5000), 500);
        assert.equal(intQuery('abc', 500, 1, 5000), 500);
        assert.equal(intQuery(['7'], 500, 1, 5000), 7);
    });
    it('days maps every all-time spelling to 0, so cache keys stay a bounded set', () => {
        for (const raw of ['0', '-1', '-99999', String(MAX_PERIOD_DAYS + 1)]) {
            assert.equal(daysQuery(raw, 30), 0, raw);
        }
        assert.equal(daysQuery('7', 30), 7);
        assert.equal(daysQuery(undefined, 30), 30);
        const keys = new Set(Array.from({ length: 20000 }, (_, i) => daysQuery(String(i - 10000), 30)));
        assert.ok(keys.size <= MAX_PERIOD_DAYS + 1);
    });
});

describe('run-4 input bounds', () => {
    it('detect-format sample size stays within 1..1000, 50 by default', () => {
        for (const raw of [-1, 0, 'abc', undefined, null, Number.NaN, {}]) assert.equal(detectSampleSize(raw), 50);
        assert.equal(detectSampleSize(1e9), 1000);
        assert.equal(detectSampleSize('200'), 200);
        assert.equal(detectSampleSize(7.9), 7);
    });

    it('fail2ban logtarget accepts only standard targets and fail2ban log files', () => {
        for (const ok of ['STDOUT', 'stderr', 'SYSLOG', 'SYSTEMD-JOURNAL', '/var/log/fail2ban.log', '/var/log/fail2ban/fail2ban.log'])
            assert.equal(isAllowedLogtarget(ok), true, ok);
        for (const bad of ['/etc/cron.d/x', '/var/log/fail2ban.log[format="x"]', '/var/log/fail2ban/../../etc/sudoers.d/x',
            '/var/log/auth.log', '', 'x'.repeat(300), 42, null])
            assert.equal(isAllowedLogtarget(bad), false, String(bad));
    });

    it('fail2ban.local raw content with a forbidden logtarget is flagged', () => {
        assert.deepEqual(disallowedLogtargets('[Definition]\nloglevel = INFO\nlogtarget = /var/log/fail2ban.log\n'), []);
        assert.deepEqual(disallowedLogtargets('[Definition]\r\nlogtarget = /etc/cron.d/evil\r\n'), ['/etc/cron.d/evil']);
    });
});
