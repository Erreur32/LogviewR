/**
 * Regression tests for the security audit run-2 fixes on user input: login body types,
 * client glob patterns and search regex cost.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseLoginCredentials } from '../loginInput.js';
import { globToLogRegex, globToRegexStr, sanitizeClientPatterns } from '../globToRegex.js';
import { compileSafeRegex, countUnboundedQuantifiers } from '../safeRegex.js';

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
