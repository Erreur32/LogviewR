/**
 * Tests for the domain / log file attached to top URLs (Requested files and Top 404 panels).
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';

// Dynamic import: the service pulls in modules that open the database on load
const { computeTopUrlsWithExtras, computeTop404Urls } = await import('../logAnalyticsService.js');

const NPM1 = '/var/log/npm/proxy-host-1_access.log';
const NPM2 = '/var/log/npm/proxy-host-2_access.log';

describe('URL origin (domain + log file)', () => {
    it('gives the most frequent domain and file, and how many distinct ones', () => {
        const top = computeTopUrlsWithExtras([
            { url: '/login', host: 'a.example.fr', file: NPM1, status: 200 },
            { url: '/login', host: 'a.example.fr', file: NPM1, status: 200 },
            { url: '/login', host: 'b.example.fr', file: NPM2, status: 200 },
            { url: '/', host: 'b.example.fr', file: NPM2, status: 200 }
        ], 10);
        const login = top.find((u) => u.key === '/login');
        assert.equal(login?.host, 'a.example.fr');
        assert.equal(login?.hostCount, 2);
        assert.equal(login?.file, NPM1);
        assert.equal(login?.fileCount, 2);
        const root = top.find((u) => u.key === '/');
        assert.equal(root?.hostCount, 1);
    });

    it('leaves the domain empty when the log format has no virtual host', () => {
        const [item] = computeTopUrlsWithExtras([{ url: '/x', host: '-', file: NPM1 }], 10);
        assert.equal(item.host, undefined);
        assert.equal(item.hostCount, 0);
        assert.equal(item.file, NPM1);
    });

    it('top 404 keeps only 404 lines for the origin', () => {
        const [item] = computeTop404Urls([
            { url: '/wp-login.php', host: 'a.example.fr', file: NPM1, status: 404 },
            { url: '/wp-login.php', host: 'b.example.fr', file: NPM2, status: 200 }
        ], 10);
        assert.equal(item.key, '/wp-login.php');
        assert.equal(item.host, 'a.example.fr');
        assert.equal(item.hostCount, 1);
        assert.equal(item.fileCount, 1);
    });
});
