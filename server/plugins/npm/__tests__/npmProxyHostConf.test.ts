/**
 * NPM on MySQL/MariaDB has no database.sqlite: the proxy host domains must still be read
 * from the nginx/proxy_host/<id>.conf files NPM generates.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseProxyHostConf, readProxyHostConfDir } from '../npmProxyHostConf.js';

const HEADER = (names: string) => `# ------------------------------------------------------------
# ${names}
# ------------------------------------------------------------
`;

const ENABLED_CONF = `${HEADER('App.Example.com, www.app.example.com')}

map $scheme $hsts_header {
    https   "max-age=63072000; preload";
}

server {
  set $forward_scheme https;
  set $server         "192.168.1.20";
  set $port           8443;

  listen 80;
listen [::]:80;

listen 443 ssl;
listen [::]:443 ssl;

  server_name App.Example.com www.app.example.com alias.example.org;

  # Let's Encrypt SSL
  include conf.d/include/letsencrypt-acme-challenge.conf;
  include conf.d/include/ssl-ciphers.conf;
  ssl_certificate /etc/letsencrypt/live/npm-4/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/npm-4/privkey.pem;

    # Force SSL
  include conf.d/include/force-ssl.conf;

  access_log /data/logs/proxy-host-7_access.log proxy;
  error_log /data/logs/proxy-host-7_error.log warn;
}
`;

const PLAIN_HTTP_CONF = `${HEADER('plain.example.com')}
server {
  set $forward_scheme http;
  set $server         "10.0.0.5";
  set $port           80;

  listen 80;
  server_name plain.example.com;
  # ssl_certificate /commented/out.pem;
}
`;

describe('parseProxyHostConf', () => {
    it('reads domains, target, SSL and certificate from an enabled host', () => {
        assert.deepEqual(parseProxyHostConf(7, ENABLED_CONF), {
            id: 7,
            domains: ['app.example.com', 'alias.example.org'],
            forwardScheme: 'https',
            forwardHost: '192.168.1.20',
            forwardPort: 8443,
            enabled: true,
            sslForced: true,
            hasCertificate: true,
        });
    });

    it('ignores commented directives', () => {
        const host = parseProxyHostConf(3, PLAIN_HTTP_CONF);
        assert.equal(host?.hasCertificate, false);
        assert.equal(host?.sslForced, false);
        assert.equal(host?.forwardHost, '10.0.0.5');
    });

    it('takes the domains of a disabled host (no server block) from the header comment', () => {
        const host = parseProxyHostConf(9, HEADER('off.example.com, www.off.example.com, b.example.com'));
        assert.deepEqual(host?.domains, ['off.example.com', 'b.example.com']);
        assert.equal(host?.enabled, false);
    });

    it('marks a config nginx refused (.conf.err) as disabled', () => {
        assert.equal(parseProxyHostConf(7, ENABLED_CONF, true)?.enabled, false);
    });

    it('returns null when no domain is found', () => {
        assert.equal(parseProxyHostConf(1, 'server {\n  listen 80;\n}\n'), null);
    });
});

describe('readProxyHostConfDir', () => {
    let dir: string;
    before(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'npm-proxy-host-'));
        fs.writeFileSync(path.join(dir, '7.conf'), ENABLED_CONF);
        fs.writeFileSync(path.join(dir, '3.conf'), PLAIN_HTTP_CONF);
        fs.writeFileSync(path.join(dir, '3.conf.err'), HEADER('stale.example.com'));
        fs.writeFileSync(path.join(dir, '12.conf.err'), PLAIN_HTTP_CONF.replaceAll('plain.', 'broken.'));
        fs.writeFileSync(path.join(dir, 'notes.txt'), 'server_name nope.example.com;');
        fs.mkdirSync(path.join(dir, '99.conf'));
    });
    after(() => fs.rmSync(dir, { recursive: true, force: true }));

    it('reads every <id>.conf sorted by id, .conf.err only without a .conf, other entries skipped', () => {
        const hosts = readProxyHostConfDir(dir);
        assert.deepEqual(hosts.map(h => [h.id, h.domains[0], h.enabled]), [
            [3, 'plain.example.com', true],
            [7, 'app.example.com', true],
            [12, 'broken.example.com', false],
        ]);
    });

    it('throws on a missing directory (callers fall back to no source)', () => {
        assert.throws(() => readProxyHostConfDir(path.join(dir, 'missing')));
    });
});
