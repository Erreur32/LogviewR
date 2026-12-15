/**
 * Debian service logs in the host-system plugin: packages (dpkg, alternatives, apt,
 * unattended-upgrades), php-fpm, lynis, redis, MariaDB, ClamAV and cloud-init. Samples come from a real Debian 13 server.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parsePackageLine, parsePhpFpmLine, parseLynisLine, parseRedisLine, parseMariadbLine, parseClamavLine, parseCloudInitLine } from '../ServiceLogParsers.js';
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

describe('parseMariadbLine', () => {
    it('reads the MariaDB format with a space-padded hour', () => {
        const e = parseMariadbLine("2026-12-09  6:52:09 0 [Warning] 'innodb-log-files-in-group' was removed.");
        assert.ok(e);
        assert.deepEqual(parts(e.timestamp), [2026, 12, 9, 6, 52, 9]);
        assert.equal(e.level, 'warn');
        assert.equal(e.thread, 0);
        const note = parseMariadbLine('2026-12-09 16:52:09 0 [Note] InnoDB: Completed initialization of buffer pool');
        assert.equal(note?.level, 'info');
        assert.equal(note?.component, 'InnoDB');
        assert.equal(parseMariadbLine('2026-12-09 16:52:09 5 [ERROR] Aborted connection')?.level, 'error');
    });

    it('reads the MySQL 8 format', () => {
        const e = parseMariadbLine('2026-12-15T06:20:00.123456Z 0 [Warning] [MY-010068] [Server] CA certificate is self signed.');
        assert.ok(e);
        assert.equal((e.timestamp as Date).toISOString(), '2026-12-15T06:20:00.123Z');
        assert.equal(e.level, 'warn');
        assert.equal(e.code, 'MY-010068');
        assert.equal(e.component, 'Server');
        assert.equal(e.message, 'CA certificate is self signed.');
    });

    it('leaves the undated banner raw', () => {
        assert.equal(parseMariadbLine("Version: '11.8.9-MariaDB-0+deb13u1 from Debian-log'  socket: '/run/mysqld/mysqld.sock'  port: 3306"), null);
    });
});

describe('parseClamavLine', () => {
    it('reads freshclam lines and their level', () => {
        const w = parseClamavLine('Tue Dec 15 10:15:23 2026 -> WARNING: Your ClamAV installation is OUTDATED!');
        assert.ok(w);
        assert.deepEqual(parts(w.timestamp), [2026, 12, 15, 10, 15, 23]);
        assert.equal(w.level, 'warn');
        assert.equal(w.message, 'Your ClamAV installation is OUTDATED!');
        assert.equal(parseClamavLine('Tue Dec 15 10:15:23 2026 -> daily.cld database is up-to-date (version: 28212)')?.level, 'info');
        assert.equal(parseClamavLine('Tue Dec 15 10:15:23 2026 -> --------------------------------------')?.level, 'debug');
        assert.equal(parseClamavLine('Mon Dec  1 09:05:00 2026 -> ERROR: Can\'t download daily.cvd')?.level, 'error');
        assert.equal(parseClamavLine('Mon Dec  1 09:05:00 2026 -> /home/x/eicar.com: Eicar-Signature FOUND')?.level, 'warn');
        assert.equal(parseClamavLine('ClamAV update process started'), null);
    });
});

describe('HostSystemLogPlugin and Debian service logs', () => {
    const plugin = new HostSystemLogPlugin();
    let dir: string;
    const files: Record<string, string> = {
        'messages': '', 'dpkg.log': '', 'alternatives.log': '', 'php8.0-fpm.log': '', 'lynis.log': '',
        'apt/history.log': '', 'apt/term.log': '', 'unattended-upgrades/unattended-upgrades.log': '',
        'redis/redis-server.log': '', 'mysql/error.log': '', 'clamav/freshclam.log': '', 'samba/log.smbd.log': '',
        'cloud-init.log': '', 'cloud-init-output.log': '',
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
            'mysql/error.log': 'mariadb',
            'clamav/freshclam.log': 'clamav',
            'cloud-init.log': 'cloud-init',
            'cloud-init-output.log': 'cloud-init',
        });
    });

    it('exposes the columns of each new type', () => {
        assert.deepEqual(plugin.getColumns('packages'), ['timestamp', 'level', 'action', 'package', 'version', 'message']);
        assert.deepEqual(plugin.getColumns('php-fpm'), ['timestamp', 'level', 'pool', 'message']);
        assert.deepEqual(plugin.getColumns('lynis'), ['timestamp', 'level', 'test', 'message']);
        assert.deepEqual(plugin.getColumns('redis'), ['timestamp', 'level', 'pid', 'role', 'message']);
        assert.deepEqual(plugin.getColumns('mariadb'), ['timestamp', 'level', 'component', 'thread', 'message']);
        assert.deepEqual(plugin.getColumns('clamav'), ['timestamp', 'level', 'message']);
        assert.deepEqual(plugin.getColumns('cloud-init'), ['timestamp', 'level', 'module', 'stage', 'message']);
        assert.equal(plugin.parseLogLine('1366:M 15 Dec 2026 10:13:50.106 * ok', 'redis')?.role, 'master');
    });
});

describe('parseCloudInitLine', () => {
    it('reads cloud-init.log lines as UTC with module and level', () => {
        const e = parseCloudInitLine('2026-05-23 10:11:10,444 - main.py[INFO]: PID [1] started cloud-init \'init-local\'.');
        assert.ok(e?.timestamp instanceof Date);
        assert.equal((e.timestamp as Date).toISOString(), '2026-05-23T10:11:10.444Z');
        assert.equal(e.level, 'info');
        assert.equal(e.module, 'main.py');
        assert.equal(e.message, "PID [1] started cloud-init 'init-local'.");
    });

    it('maps DEBUG, WARNING and ERROR', () => {
        assert.equal(parseCloudInitLine('2026-12-10 20:17:38,771 - handlers.py[DEBUG]: finish: modules-final: SUCCESS')?.level, 'debug');
        assert.equal(parseCloudInitLine('2026-12-10 20:17:38,771 - util.py[WARNING]: Failed to run command')?.level, 'warn');
        assert.equal(parseCloudInitLine('2026-12-10 20:17:38,771 - util.py[ERROR]: Something broke')?.level, 'error');
    });

    it('dates the stage lines of cloud-init-output.log from their own zone', () => {
        const e = parseCloudInitLine("Cloud-init v. 25.1.4 running 'init' at Sat, 23 May 2026 10:11:13 +0000. Up 6.55 seconds.");
        assert.equal((e?.timestamp as Date).toISOString(), '2026-05-23T10:11:13.000Z');
        assert.equal(e?.stage, 'init');
        const done = parseCloudInitLine('Cloud-init v. 25.1.4 finished at Sat, 23 May 2026 10:11:20 +0000. Datasource DataSourceNoCloud.  Up 13.2 seconds');
        assert.equal(done?.stage, 'finished');
    });

    it('keeps undated output lines as text', () => {
        const e = parseCloudInitLine('ci-info: |  eth0  | True |        192.168.32.202        |');
        assert.equal(e?.timestamp, undefined);
        assert.equal(e?.level, 'info');
        assert.match(String(e?.message), /^ci-info:/);
        assert.equal(parseCloudInitLine('2026-05-23 WARNING: disk almost full')?.level, 'warn');
        assert.equal(parseCloudInitLine('   '), null);
    });
});
