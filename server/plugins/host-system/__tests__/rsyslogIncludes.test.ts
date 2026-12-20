/** Full audit of v0.24.0: a file of rsyslog.d read its own folder again, forever. */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseRsyslogConf } from '../../host-system/RsyslogParser.js';

describe('rsyslog included files', { timeout: 5_000 }, () => {
    let dir = '';
    const paths = async () => (await parseRsyslogConf(path.join(dir, 'rsyslog.conf'))).map((log) => log.path).sort((a, b) => a.localeCompare(b));

    before(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvr-rsyslog-'));
        fs.mkdirSync(path.join(dir, 'rsyslog.d'));
        fs.writeFileSync(path.join(dir, 'rsyslog.conf'), 'mail.* /var/log/mail.log\n');
    });
    after(() => fs.rmSync(dir, { recursive: true, force: true }));

    it('reads the main file, then each included file once', async () => {
        assert.deepEqual(await paths(), ['/var/log/mail.log']);
        fs.writeFileSync(path.join(dir, 'rsyslog.d', '50-default.conf'), 'auth,authpriv.* /var/log/auth.log\n');
        assert.deepEqual(await paths(), ['/var/log/auth.log', '/var/log/mail.log']);
        fs.writeFileSync(path.join(dir, 'rsyslog.d', '60-kern.conf'), 'kern.* /var/log/kern.log\n');
        assert.deepEqual(await paths(), ['/var/log/auth.log', '/var/log/kern.log', '/var/log/mail.log']);
    });
});
