/**
 * Debian service logs in the host-system plugin: packages (dpkg, alternatives, apt,
 * unattended-upgrades), php-fpm, lynis and redis. Samples come from a real Debian 13 server.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parsePackageLine, parsePhpFpmLine, parseLynisLine, parseRedisLine } from '../ServiceLogParsers.js';
import { HostSystemLogPlugin } from '../HostSystemLogPlugin.js';

/** Local date parts, so the tests do not depend on the machine time zone */
function parts(d: unknown): number[] {
    assert.ok(d instanceof Date);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()];
}

describe('parsePackageLine: dpkg.log', () => {
    it('reads an upgrade with both versions', () => {
        const e = parsePackageLine('2026-12-02 06:20:03 upgrade glow:amd64 3.0.0 3.1.0');
        assert.ok(e);
        assert.deepEqual(parts(e.timestamp), [2026, 12, 2, 6, 20, 3]);
        assert.equal(e.action, 'upgrade');
        assert.equal(e.package, 'glow:amd64');
        assert.equal(e.version, '3.1.0');
        assert.equal(e.previousVersion, '3.0.0');
        assert.equal(e.level, 'info');
    });

    it('takes the right version for install, remove and configure', () => {
        assert.equal(parsePackageLine('2026-12-07 16:00:16 install linux-image:amd64 <none> 6.12.121-1')?.version, '6.12.121-1');
        assert.equal(parsePackageLine('2026-12-07 16:01:03 remove linux-headers:amd64 6.12.117-1 <none>')?.version, '6.12.117-1');
        assert.equal(parsePackageLine('2026-12-02 06:20:03 configure glow:amd64 3.1.0 <none>')?.version, '3.1.0');
    });

    it('keeps status and startup lines as debug', () => {
        const status = parsePackageLine('2026-12-02 06:20:03 status half-configured glow:amd64 3.0.0');
        assert.equal(status?.action, 'status half-configured');
        assert.equal(status?.package, 'glow:amd64');
        assert.equal(status?.level, 'debug');
        assert.equal(parsePackageLine('2026-12-02 06:20:03 startup archives unpack')?.level, 'debug');
    });
});

describe('parsePackageLine: alternatives, apt, unattended-upgrades', () => {
    it('reads update-alternatives lines', () => {
        const e = parsePackageLine('update-alternatives 2026-12-10 06:20:06: run with --install /usr/bin/compare compare /usr/bin/compare-im7.q16 10000');
        assert.ok(e);
        assert.deepEqual(parts(e.timestamp), [2026, 12, 10, 6, 20, 6]);
        assert.equal(e.action, 'install');
        assert.match(e.message, /^run with --install/);
        assert.equal(parsePackageLine('update-alternatives 2026-12-11 06:20:54: link group tdbbackup updated to point to /usr/bin/x')?.action, 'link');
    });

    it('reads unattended-upgrades lines with milliseconds and level', () => {
        const e = parsePackageLine('2026-12-09 06:20:18,674 WARNING Found /var/run/reboot-required, rebooting');
        assert.ok(e);
        assert.equal(e.level, 'warn');
        assert.equal((e.timestamp as Date).getMilliseconds(), 674);
        assert.equal(e.message, 'Found /var/run/reboot-required, rebooting');
        assert.equal(parsePackageLine('2026-12-15 06:20:34,314 INFO Toutes les mises à niveau ont été installées')?.level, 'info');
    });

    it('reads the dated apt block lines (double space before the time)', () => {
        const start = parsePackageLine('Start-Date: 2026-12-15  06:20:07');
        assert.deepEqual(parts(start?.timestamp), [2026, 12, 15, 6, 20, 7]);
        assert.equal(start?.action, 'start-date');
        assert.equal(parsePackageLine('Log ended: 2026-12-15  06:20:33')?.action, 'log-ended');
    });

    it('reads the apt history keys without a date', () => {
        const one = parsePackageLine('Upgrade: tailscale:amd64 (1.106.5, 1.106.6)');
        assert.equal(one?.action, 'upgrade');
        assert.equal(one?.package, 'tailscale:amd64');
        assert.equal(one?.timestamp, undefined);
        const many = parsePackageLine('Remove: linux-headers:amd64 (6.12.117-1), linux-image:amd64 (6.12.117-1)');
        assert.equal(many?.package, '2 packages');
        assert.equal(parsePackageLine('Commandline: /usr/bin/unattended-upgrade')?.action, 'commandline');
        assert.equal(parsePackageLine('Error: Sub-process /usr/bin/dpkg returned an error code (1)')?.level, 'error');
    });

    it('leaves the free dpkg output unparsed', () => {
        assert.equal(parsePackageLine('Dépaquetage de glow (3.1.0) sur (3.0.0) ...'), null);
        assert.equal(parsePackageLine(''), null);
    });
});

describe('parsePhpFpmLine', () => {
    it('reads date, level and message', () => {
        const e = parsePhpFpmLine('[24-May-2026 07:02:14] NOTICE: fpm is running, pid 3644');
        assert.ok(e);
        assert.deepEqual(parts(e.timestamp), [2026, 5, 24, 7, 2, 14]);
        assert.equal(e.level, 'notice');
        assert.equal(e.message, 'fpm is running, pid 3644');
    });

    it('reads the pool and the warning level', () => {
        const e = parsePhpFpmLine('[15-Dec-2026 10:00:00.123] WARNING: [pool www] server reached pm.max_children setting (5)');
        assert.equal(e?.level, 'warn');
        assert.equal(e?.pool, 'www');
        assert.equal(e?.message, 'server reached pm.max_children setting (5)');
        assert.equal(parsePhpFpmLine('[15-Dec-2026 10:00:00] ERROR: unable to bind')?.level, 'error');
        assert.equal(parsePhpFpmLine('fpm is running'), null);
    });
});

describe('parseLynisLine', () => {
    it('maps suggestions and warnings and extracts the test id', () => {
        const s = parseLynisLine('2026-12-15 00:22:32 Suggestion: Install libpam-tmpdir [test:DEB-0280] [details:-] [solution:-]');
        assert.equal(s?.level, 'notice');
        assert.equal(s?.test, 'DEB-0280');
        assert.equal(parseLynisLine('2026-12-15 00:22:32 Warning: Found one or more vulnerable packages. [test:PKGS-7392]')?.level, 'warn');
        const t = parseLynisLine('2026-12-15 00:22:10 Test: Checking binaries in directory /usr/bin');
        assert.equal(t?.level, 'info');
        assert.equal(t?.test, undefined);
        assert.equal(parseLynisLine('===='), null);
    });
});

describe('parseRedisLine', () => {
    it('reads pid, role, date and level', () => {
        const e = parseRedisLine('1366:M 15 Dec 2026 10:13:50.106 * Background saving terminated with success');
        assert.ok(e);
        assert.deepEqual(parts(e.timestamp), [2026, 12, 15, 10, 13, 50]);
        assert.equal((e.timestamp as Date).getMilliseconds(), 106);
        assert.equal(e.pid, 1366);
        assert.equal(e.role, 'master');
        assert.equal(e.level, 'info');
        assert.equal(parseRedisLine('3869484:C 15 Dec 2026 10:13:50.052 * DB saved on disk')?.role, 'child');
        assert.equal(parseRedisLine('1:M 15 Dec 2026 10:13:50.052 # WARNING overcommit_memory is set to 0')?.level, 'warn');
    });

    it('reads the old Redis 2 format and rejects the rest', () => {
        assert.equal(parseRedisLine('[1366] 15 Dec 10:13:50.106 # Server started')?.level, 'warn');
        assert.equal(parseRedisLine('  Copyright Redis'), null);
    });
});

describe('HostSystemLogPlugin and Debian service logs', () => {
    const plugin = new HostSystemLogPlugin();
    let dir: string;
    const files: Record<string, string> = {
        'messages': '', 'dpkg.log': '', 'alternatives.log': '', 'php8.0-fpm.log': '', 'lynis.log': '',
        'apt/history.log': '', 'apt/term.log': '', 'unattended-upgrades/unattended-upgrades.log': '',
        'redis/redis-server.log': '', 'mysql/error.log': '',
    };

    before(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-svc-'));
        for (const rel of Object.keys(files)) {
            fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
            fs.writeFileSync(path.join(dir, rel), files[rel]);
        }
    });

    after(() => fs.rmSync(dir, { recursive: true, force: true }));

    it('lists the files with their type and leaves the other folders out', async () => {
        const found = await plugin.scanLogFiles(dir, ['syslog*', 'messages*', '*.log']);
        const byName = Object.fromEntries(found.map(f => [path.relative(dir, f.path).split(path.sep).join('/'), f.type]));
        assert.deepEqual(byName, {
            'messages': 'syslog',
            'dpkg.log': 'packages',
            'alternatives.log': 'packages',
            'php8.0-fpm.log': 'php-fpm',
            'lynis.log': 'lynis',
            'apt/history.log': 'packages',
            'apt/term.log': 'packages',
            'unattended-upgrades/unattended-upgrades.log': 'packages',
            'redis/redis-server.log': 'redis',
        });
    });

    it('exposes the columns of each new type', () => {
        assert.deepEqual(plugin.getColumns('packages'), ['timestamp', 'level', 'action', 'package', 'version', 'message']);
        assert.deepEqual(plugin.getColumns('php-fpm'), ['timestamp', 'level', 'pool', 'message']);
        assert.deepEqual(plugin.getColumns('lynis'), ['timestamp', 'level', 'test', 'message']);
        assert.deepEqual(plugin.getColumns('redis'), ['timestamp', 'level', 'pid', 'role', 'message']);
        assert.equal(plugin.parseLogLine('1366:M 15 Dec 2026 10:13:50.106 * ok', 'redis')?.role, 'master');
    });
});
