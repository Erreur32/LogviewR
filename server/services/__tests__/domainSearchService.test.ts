/**
 * apacheVhost(): the domain carried by an Apache log file name (dashboard domain search).
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_PATH = ':memory:';

// Dynamic import: connection.ts reads DATABASE_PATH at load time (a static one opened the real database).
const { apacheVhost } = await import('../domainSearchService.js');

describe('apacheVhost', () => {
    it('reads the vhost from access.<domain>.log and error.<domain>.log, rotated or not', () => {
        assert.equal(apacheVhost('access.rss.myoueb.fr.log'), 'rss.myoueb.fr');
        assert.equal(apacheVhost('access.rss.myoueb.fr.log.2.gz'), 'rss.myoueb.fr');
        assert.equal(apacheVhost('error.x32.myoueb.fr.log'), 'x32.myoueb.fr');
    });
    it('reads <domain>_access.log', () => {
        assert.equal(apacheVhost('bzb.lan_access.log'), 'bzb.lan');
    });
    it('returns null when the name carries no domain', () => {
        for (const f of ['access.log', 'error.log', 'other_vhosts_access.log', 'nextcloud_access.log', 'access.all.log.1', '404_only.log']) {
            assert.equal(apacheVhost(f), null, f);
        }
    });
});
