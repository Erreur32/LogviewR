/**
 * Tests for the domain of a web log file (dashboard "largest log files" card).
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractVhostFromLogPath, hostFromLogLine, domainFromLogContent, baseLogName } from '../logFileDomain.js';

describe('extractVhostFromLogPath', () => {
    it('reads the domain before or after access/error', () => {
        assert.equal(extractVhostFromLogPath('/var/log/apache2/example.com-access.log'), 'example.com');
        assert.equal(extractVhostFromLogPath('/var/log/nginx/example.com.access.log.2.gz'), 'example.com');
        assert.equal(extractVhostFromLogPath('/var/log/apache2/access.wiki.example.fr.log'), 'wiki.example.fr');
        assert.equal(extractVhostFromLogPath('/var/log/apache2/error.x32.example.fr.log.1'), 'x32.example.fr');
        assert.equal(extractVhostFromLogPath('/var/log/apache2/bzb.lan_access.log'), 'bzb.lan');
    });

    it('returns nothing for generic names', () => {
        assert.equal(extractVhostFromLogPath('/var/log/apache2/access.log'), undefined);
        assert.equal(extractVhostFromLogPath('/var/log/apache2/error.log.3.gz'), undefined);
        assert.equal(extractVhostFromLogPath('/var/log/apache2/other_vhosts_access.log'), undefined);
    });
});

describe('hostFromLogLine', () => {
    it('reads NPM access lines and nginx error lines', () => {
        assert.equal(hostFromLogLine('[15/Dec/2026:12:33:18 +0100] - 200 200 - GET https Home32.lan.example.fr "/index.php/login" [Client 10.0.0.1]'), 'home32.lan.example.fr');
        assert.equal(hostFromLogLine('2026/12/15 12:00:00 [error] 1#1: *2 upstream timed out, client: 10.0.0.1, server: app.example.fr, request: "GET / HTTP/1.1", host: "app.example.fr"'), 'app.example.fr');
        assert.equal(hostFromLogLine('random text'), undefined);
    });
});

describe('domainFromLogContent', () => {
    it('uses the current file of a rotated name and keeps the most frequent host', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'logviewr-domain-'));
        writeFileSync(join(dir, 'proxy-host-7_access.log'), [
            '[x] - 200 200 - GET https a.example.fr "/"',
            '[x] - 200 200 - GET https b.example.fr "/"',
            '[x] - 200 200 - GET https a.example.fr "/x"'
        ].join('\n'));
        assert.equal(baseLogName('proxy-host-7_access.log.3.gz'), 'proxy-host-7_access.log');
        assert.equal(await domainFromLogContent(join(dir, 'proxy-host-7_access.log.3.gz')), 'a.example.fr');
        assert.equal(await domainFromLogContent(join(dir, 'missing.log')), undefined);
    });

    it('reads a .gz archive when the current file is empty (host no longer used)', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'logviewr-domain-'));
        writeFileSync(join(dir, 'proxy-host-9_access.log'), '');
        writeFileSync(join(dir, 'proxy-host-9_access.log.2.gz'), gzipSync('[x] - 200 200 - POST https wiki.example.fr "/a"\n'));
        assert.equal(await domainFromLogContent(join(dir, 'proxy-host-9_access.log.2.gz')), 'wiki.example.fr');
    });
});
