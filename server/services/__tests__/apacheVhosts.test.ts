/**
 * Tests for the Apache vhost config parser (ServerName / ServerAlias / log files).
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseApacheVhostConfig } from '../apacheVhosts.js';

describe('parseApacheVhostConfig', () => {
    it('reads names and log files of each VirtualHost', () => {
        const vhosts = parseApacheVhostConfig(`
<VirtualHost *:80>
    ServerName www.Wiki.example.fr
    ServerAlias wiki2.example.fr *.example.fr
    CustomLog \${APACHE_LOG_DIR}/access.wiki.log combined
    ErrorLog "/var/log/apache2/error.wiki.log"
</VirtualHost>
# <VirtualHost *:80> commented
<VirtualHost *:443>
    ServerName app.example.fr:443
    CustomLog "|/usr/bin/rotatelogs /var/log/x 86400" combined
</VirtualHost>`);
        assert.equal(vhosts.length, 1);
        assert.equal(vhosts[0].serverName, 'wiki.example.fr');
        assert.deepEqual(vhosts[0].aliases, ['wiki2.example.fr']);
        assert.deepEqual(vhosts[0].logFiles, ['access.wiki.log', 'error.wiki.log']);
    });
});
