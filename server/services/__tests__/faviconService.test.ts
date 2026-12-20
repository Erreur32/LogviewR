/**
 * Tests for faviconService: domain validation, same-site check, <link rel="icon">
 * parsing, image sniffing, and the cached miss for an unreachable domain.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import type { AddressInfo } from 'node:net';
import {
    clearFaviconCache,
    extractIconHrefs,
    getFavicon,
    isBlockedAddress,
    isSameSite,
    normalizeDomain,
    toImageDataUri,
} from '../faviconService.js';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('normalizeDomain', () => {
    it('accepts plain and LAN hostnames, lowercases, drops the trailing dot', () => {
        assert.equal(normalizeDomain('NAS.Home.'), 'nas.home');
        assert.equal(normalizeDomain('grafana.lan'), 'grafana.lan');
        assert.equal(normalizeDomain('localhost'), 'localhost');
    });

    it('rejects ports, paths, schemes, IP literals and junk', () => {
        for (const bad of ['host:8080', 'host/path', 'http://host', '192.168.1.10', '::1', 'a..b', '-a.com', '', 'a b']) {
            assert.equal(normalizeDomain(bad), null, bad);
        }
    });
});

describe('isSameSite', () => {
    it('allows hosts of the same base domain only', () => {
        assert.ok(isSameSite('nas.home', 'nas.home'));
        assert.ok(isSameSite('cdn.nas.home', 'nas.home'));
        assert.ok(isSameSite('nextcloud.lan.example.fr', 'home32.example.fr'));
        assert.ok(!isSameSite('example.com', 'home32.example.fr'));
        assert.ok(!isSameSite('evilnas.home', 'nas.home'));
        assert.ok(!isSameSite('169.254.169.254', 'nas.home'));
    });
});

describe('extractIconHrefs', () => {
    it('returns rel=icon links before apple-touch-icon, ignores other links', () => {
        const html = `
            <link rel="stylesheet" href="/a.css">
            <link rel="apple-touch-icon" href="/touch.png">
            <link href='/fav.svg' rel='icon' type='image/svg+xml'>
            <LINK REL="shortcut icon" HREF=/legacy.ico>`;
        assert.deepEqual(extractIconHrefs(html), ['/fav.svg', '/legacy.ico', '/touch.png']);
    });
});

describe('toImageDataUri', () => {
    it('sniffs PNG even with a vague content type', () => {
        const uri = toImageDataUri({ status: 200, contentType: 'application/octet-stream', body: png });
        assert.equal(uri, `data:image/png;base64,${png.toString('base64')}`);
    });

    it('accepts SVG only when declared', () => {
        const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
        assert.ok(toImageDataUri({ status: 200, contentType: 'image/svg+xml', body: svg })?.startsWith('data:image/svg+xml;base64,'));
        assert.equal(toImageDataUri({ status: 200, contentType: 'text/html', body: svg }), null);
    });

    it('rejects HTML error pages, empty bodies and non-200', () => {
        assert.equal(toImageDataUri({ status: 200, contentType: 'text/html', body: Buffer.from('<html>404</html>') }), null);
        assert.equal(toImageDataUri({ status: 200, contentType: 'image/png', body: Buffer.alloc(0) }), null);
        assert.equal(toImageDataUri({ status: 404, contentType: 'image/png', body: png }), null);
        assert.equal(toImageDataUri(null), null);
    });
});

describe('getFavicon', () => {
    it('returns an empty string for an unreachable domain and caches the miss', async () => {
        clearFaviconCache();
        assert.equal(await getFavicon('nothing-here.invalid'), '');
        const t0 = Date.now();
        assert.equal(await getFavicon('nothing-here.invalid'), '');
        assert.ok(Date.now() - t0 < 50, 'second call should hit the cache');
    });
});

describe('isBlockedAddress', () => {
    it('blocks loopback, unspecified, link-local and multicast', () => {
        for (const ip of ['127.0.0.1', '127.8.9.10', '0.0.0.0', '169.254.169.254', '224.0.0.1', '::1', '::', 'fe80::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:7f00:1']) {
            assert.equal(isBlockedAddress(ip), true, ip);
        }
    });
    it('allows LAN and public addresses (LAN sites are the point of the feature)', () => {
        for (const ip of ['192.168.32.150', '10.0.0.5', '172.16.1.1', '1.1.1.1', '2001:db8::1', '::ffff:192.168.1.1']) {
            assert.equal(isBlockedAddress(ip), false, ip);
        }
    });
});

// Security audit run-2: short or numeric IPv4 forms reached loopback without the DNS guard
describe('normalizeDomain refuses IP literals in any form', () => {
    it('refuses short, decimal and hex IPv4 forms', () => {
        for (const d of ['127.0.1', '127.1', '2130706433', '0x7f.1', 'foo.0x7f', 'a.b.123']) {
            assert.equal(normalizeDomain(d), null, d);
        }
    });
    it('keeps ordinary names, digits included', () => {
        assert.equal(normalizeDomain('nas1.lan'), 'nas1.lan');
        assert.equal(normalizeDomain('123.example.fr'), '123.example.fr');
    });
});

// Full audit of v0.24.0: the page of a stranger decided of the time and of the number of requests
describe('a hostile page', () => {
    let server: http.Server;
    let page = '';
    const asked: string[] = [];

    before(async () => {
        server = http.createServer((req, res) => {
            asked.push(req.url ?? '');
            const isPage = req.url === '/';
            if (req.url === '/good.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(png); return; }
            res.writeHead(200, { 'Content-Type': isPage ? 'text/html' : 'text/plain' });
            res.end(isPage ? page : 'no image');
        }).listen(0, '127.0.0.1');
        await new Promise((resolve) => server.once('listening', resolve));
        const { port } = server.address() as AddressInfo;
        const request = http.request.bind(http);
        // Every site is the local server: the guarded lookup would refuse the loopback
        const local = (url: URL, options: http.RequestOptions, done: (res: http.IncomingMessage) => void) =>
            request({ ...options, lookup: undefined, host: '127.0.0.1', port, path: url.pathname }, done);
        mock.method(http, 'request', local);
        mock.method(https, 'request', local);
        syncBuiltinESMExports();
    });
    after(() => {
        mock.restoreAll();
        syncBuiltinESMExports();
        server.close();
        clearFaviconCache();
    });

    it('is read in a time that follows its size', () => {
        const started = performance.now();
        assert.deepEqual(extractIconHrefs('<link'.repeat(52_000)), []);
        assert.ok(performance.now() - started < 200);
    });

    it('gets four icon requests at most', async () => {
        page = Array.from({ length: 100 }, (_, i) => `<link rel="icon" href="/i${i}.png">`).join('');
        asked.length = 0;
        assert.equal(await getFavicon('many.example.com'), '');
        assert.deepEqual(asked, ['/', '/i0.png', '/i1.png', '/i2.png', '/i3.png', '/favicon.ico']);
    });

    it('does not hide an icon behind embedded ones or those of other sites', async () => {
        page = `<link rel="icon" href="data:image/png;base64,${'A'.repeat(5_000)}">`
            + '<link rel="icon" href="https://other.example.org/x.png">'.repeat(6) + '<link rel="icon" href="/good.png">';
        assert.match(await getFavicon('good.example.com'), /^data:image\/png/);
    });
});
