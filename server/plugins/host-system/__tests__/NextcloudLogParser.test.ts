/**
 * Nextcloud logs in the host-system plugin: nextcloud.log (JSON written by Nextcloud) and the
 * "date [LEVEL] message" lines of the occ maintenance scripts, plus the /var/log/nextcloud scan.
 * Samples come from a real Nextcloud 35 server (IPs and paths kept generic).
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseNextcloudJsonLine, parseScriptLogLine, parseNextcloudLine } from '../NextcloudLogParser.js';
import { HostSystemLogPlugin } from '../HostSystemLogPlugin.js';

const JSON_WARNING = String.raw`{"reqId":"au9ro_qHsba6bdTztga9yQAAAAI","level":2,"time":"2026-11-07T19:19:15+01:00","remoteAddr":"10.0.0.1","user":"--","app":"no app in context","method":"GET","url":"/index.php/login","scriptName":"/index.php","message":"Generating the capabilities of the following apps took longer than 0.1 seconds: OCA\\Theming\\Capabilities (0.54s)","userAgent":"Uptime-Kuma/2.5.9","version":"35.0.2.2","data":[]}`;

const JSON_CRON = String.raw`{"reqId":"LbTS1DAy38Ow5Jrp5Sgn","level":2,"time":"2026-12-14T12:40:01+01:00","remoteAddr":"","user":"--","app":"updatenotification","method":"","url":"--","scriptName":"/srv/nextcloud/cron.php","message":"Cleared old updater.secret","userAgent":"--","version":"35.0.4.3","occ_command":["/srv/nextcloud/cron.php"],"data":{"app":"updatenotification"}}`;

const JSON_EXCEPTION = String.raw`{"reqId":"x1","level":3,"time":"2026-11-13T04:37:49+01:00","remoteAddr":"192.168.1.50","user":"alice","app":"core","method":"GET","url":"/core/preview","message":"Preview failed","exception":{"Exception":"OCP\\Files\\NotFoundException","Message":"Unable to open preview stream","Code":0,"Trace":[]}}`;

describe('parseNextcloudJsonLine', () => {
    it('maps the fields and the level of a request entry', () => {
        const e = parseNextcloudJsonLine(JSON_WARNING);
        assert.ok(e);
        assert.equal(e.level, 'warn');
        assert.ok(e.timestamp instanceof Date);
        assert.equal((e.timestamp as Date).toISOString(), '2026-11-07T18:19:15.000Z');
        assert.equal(e.app, 'no app in context');
        assert.equal(e.ipAddress, '10.0.0.1');
        assert.equal(e.method, 'GET');
        assert.equal(e.url, '/index.php/login');
        assert.equal(e.userAgent, 'Uptime-Kuma/2.5.9');
        assert.equal(e.version, '35.0.2.2');
        assert.equal(e.user, undefined, '"--" means no user');
        assert.match(e.message, /^Generating the capabilities/);
    });

    it('drops the empty placeholders of a cron entry', () => {
        const e = parseNextcloudJsonLine(JSON_CRON);
        assert.ok(e);
        assert.equal(e.app, 'updatenotification');
        assert.equal(e.ipAddress, undefined);
        assert.equal(e.method, undefined);
        assert.equal(e.url, undefined);
        assert.equal(e.userAgent, undefined);
    });

    it('appends the exception class and message', () => {
        const e = parseNextcloudJsonLine(JSON_EXCEPTION);
        assert.ok(e);
        assert.equal(e.level, 'error');
        assert.equal(e.user, 'alice');
        assert.equal(e.message, 'Preview failed [NotFoundException: Unable to open preview stream]');
    });

    it('maps every Nextcloud level', () => {
        const levels = [0, 1, 2, 3, 4].map(level =>
            parseNextcloudJsonLine(JSON.stringify({ level, time: '2026-01-01T00:00:00Z', message: 'm' }))?.level);
        assert.deepEqual(levels, ['debug', 'info', 'warn', 'error', 'crit']);
    });

    it('keeps an unparseable custom date as text', () => {
        const e = parseNextcloudJsonLine(JSON.stringify({ level: 1, time: 'lundi 14 décembre', message: 'm' }));
        assert.equal(e?.timestamp, 'lundi 14 décembre');
    });

    it('rejects lines that are not Nextcloud JSON', () => {
        assert.equal(parseNextcloudJsonLine(''), null);
        assert.equal(parseNextcloudJsonLine('{broken'), null);
        assert.equal(parseNextcloudJsonLine('{"foo":1}'), null);
        assert.equal(parseNextcloudJsonLine('2026-07-09 13:30:47 [INFO] text'), null);
    });
});

describe('parseScriptLogLine', () => {
    it('parses an INFO line with emoji', () => {
        const e = parseScriptLogLine('2025-02-20 20:22:48 [INFO] 🛠 Exécution : php occ maintenance:mode --on');
        assert.ok(e);
        assert.equal(e.level, 'info');
        assert.equal(e.message, '🛠 Exécution : php occ maintenance:mode --on');
        const ts = e.timestamp as Date;
        assert.deepEqual([ts.getFullYear(), ts.getMonth(), ts.getDate(), ts.getHours(), ts.getMinutes()], [2025, 1, 20, 20, 22]);
    });

    it('maps the script levels', () => {
        const level = (l: string) => parseScriptLogLine(`2026-01-27 11:37:26 [${l}] x`)?.level;
        assert.equal(level('ERROR'), 'error');
        assert.equal(level('WARNING'), 'warn');
        assert.equal(level('warn'), 'warn');
        assert.equal(level('DEBUG'), 'debug');
        assert.equal(level('FATAL'), 'crit');
        assert.equal(level('OK'), 'info');
    });

    it('leaves continuation lines and other formats unparsed', () => {
        assert.equal(parseScriptLogLine('  - version: 30.0.6.2'), null);
        assert.equal(parseScriptLogLine('Dec 14 02:10:01 host CRON[1]: x'), null);
        assert.equal(parseScriptLogLine('2026-13-45 99:99:99 [INFO] bad date'), null);
    });
});

describe('parseNextcloudLine', () => {
    it('reads both formats', () => {
        assert.equal(parseNextcloudLine(JSON_WARNING)?.app, 'no app in context');
        assert.equal(parseNextcloudLine('2026-07-09 13:30:48 [INFO] 📊 État actuel de Nextcloud :')?.message, '📊 État actuel de Nextcloud :');
    });
});

describe('HostSystemLogPlugin and Nextcloud files', () => {
    const plugin = new HostSystemLogPlugin();
    let dir: string;

    before(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-nc-'));
        fs.writeFileSync(path.join(dir, 'syslog'), '');
        fs.mkdirSync(path.join(dir, 'nextcloud'));
        fs.writeFileSync(path.join(dir, 'nextcloud', 'nextcloud.log'), `${JSON_WARNING}\n`);
        fs.writeFileSync(path.join(dir, 'nextcloud', 'nextcloud_maintenance.log'), '2026-07-09 13:30:47 [INFO] x\n');
        fs.mkdirSync(path.join(dir, 'other-app'));
        fs.writeFileSync(path.join(dir, 'other-app', 'app.log'), 'x\n');
    });

    after(() => fs.rmSync(dir, { recursive: true, force: true }));

    it('scans the nextcloud folder but no other subdirectory', async () => {
        const files = await plugin.scanLogFiles(dir, ['syslog*', '*.log']);
        const byName = new Map(files.map(f => [path.relative(dir, f.path), f.type]));
        assert.equal(byName.get(path.join('nextcloud', 'nextcloud.log')), 'nextcloud');
        assert.equal(byName.get(path.join('nextcloud', 'nextcloud_maintenance.log')), 'nextcloud');
        assert.equal(byName.get('syslog'), 'syslog');
        assert.equal(byName.has(path.join('other-app', 'app.log')), false);
    });

    it('parses through the plugin with the nextcloud columns', () => {
        assert.equal(plugin.parseLogLine(JSON_EXCEPTION, 'nextcloud')?.level, 'error');
        assert.deepEqual(plugin.getColumns('nextcloud'), ['timestamp', 'level', 'app', 'user', 'ipAddress', 'method', 'url', 'message']);
    });

    it('lists nextcloud.log placed directly in the scanned folder', async () => {
        const flat = fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-nc-flat-'));
        try {
            fs.writeFileSync(path.join(flat, 'nextcloud.log'), `${JSON_WARNING}\n`);
            const files = await plugin.scanLogFiles(flat, ['*.log']);
            assert.deepEqual(files.map(f => [path.basename(f.path), f.type]), [['nextcloud.log', 'nextcloud']]);
        } finally {
            fs.rmSync(flat, { recursive: true, force: true });
        }
    });

    it('lists a nextcloud.log added in the settings outside the scanned folder', async () => {
        const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-nc-data-'));
        const ncLog = path.join(dataDir, 'nextcloud.log');
        const withRegex = path.join(dataDir, 'nextcloud-audit.log');
        const missing = path.join(dataDir, 'absent.log');
        fs.writeFileSync(ncLog, `${JSON_WARNING}\n`);
        fs.writeFileSync(withRegex, 'x\n');
        const configured = new HostSystemLogPlugin();
        await configured.initialize({
            id: 'host-system',
            enabled: true,
            settings: {
                customFiles: [
                    { path: ncLog, type: 'custom', enabled: true, detected: false, customParserConfig: { regex: '' } },
                    { path: withRegex, type: 'custom', enabled: true, detected: false, customParserConfig: { regex: '^(.*)$' } },
                    { path: missing, type: 'custom', enabled: true, detected: false, customParserConfig: { regex: '' } },
                ],
                logFiles: [{ path: path.join(dir, 'syslog'), type: 'syslog', enabled: true }],
            },
        });
        try {
            const files = await configured.scanLogFiles(dir, ['syslog*', '*.log']);
            const types = new Map(files.map(f => [f.path, f.type]));
            assert.equal(types.get(ncLog), 'nextcloud', 'type taken from the name');
            assert.equal(types.get(withRegex), 'custom', 'a custom regex wins');
            const byPath = new Map(files.map(f => [f.path, f]));
            assert.equal(byPath.get(missing)?.access, 'missing', 'a missing hand-added file is listed with its cause');
            assert.equal(byPath.get(ncLog)?.access, 'ok');
            assert.equal(files.filter(f => path.basename(f.path) === 'syslog').length, 1, 'no duplicate for a file of the scanned folder');
            const entry = configured.parseLogLine(fs.readFileSync(ncLog, 'utf8').trim(), types.get(ncLog) as string);
            assert.equal(entry?.app, 'no app in context');
        } finally {
            fs.rmSync(dataDir, { recursive: true, force: true });
        }
    });

    it('reads script lines in unknown files instead of showing them raw', () => {
        const e = plugin.parseLogLine('2026-12-14 02:10:01 [ERROR] rsync failed', 'custom');
        assert.equal(e?.level, 'error');
        assert.equal(e?.message, 'rsync failed');
    });
});
