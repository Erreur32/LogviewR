/**
 * Logs received from other machines, read through the log viewer routes: two machines with a log
 * of the same name never mix, and a reference opens nothing else than the log it was made for.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { WebSocket } from 'ws';

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-remote-')));
process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.REMOTE_LOGS_DIR = dir;

// Dynamic imports: connection.ts reads DATABASE_PATH at load time.
const { initializeDatabase, closeDatabase, getDatabase } = await import('../../database/connection.js');
const { authService } = await import('../../services/authService.js');
const { remoteLogStore } = await import('../../services/remoteLogStore.js');
const { default: pluginRoutes } = await import('../plugins.js');
const { default: logViewerRoutes } = await import('../log-viewer.js');
const { logAnalyticsRollupService } = await import('../../services/logAnalyticsRollupService.js');
const { listLogFiles } = await import('../../mcp/tools/logFileTools.js');
const { PluginConfigRepository } = await import('../../database/models/PluginConfig.js');
const { logViewerWebSocket } = await import('../../services/logViewerWebSocket.js');
const { issueWsTicket } = await import('../../services/wsTicketService.js');
const { routeWebSocketUpgrades } = await import('../../utils/wsUpgrade.js');

const PW = 'dummy-pass-1';
const DAY = '2026-12-19';
const line = (page: string): string => `192.0.2.1 - - [19/Dec/2026:10:00:00 +0100] "GET ${page} HTTP/1.1" 200 12 "-" "test"\n`;

describe('logs of other machines', () => {
    let server: http.Server;
    let base = '';
    let token = '';
    const refs: Record<string, string> = {};

    before(async () => {
        initializeDatabase();
        await authService.registerFirstAdmin({ username: 'alice', email: 'a@example.test', password: PW });
        token = (await authService.login('alice', PW)).token;
        for (const name of ['tower', 'proxmox']) {
            const machine = remoteLogStore.createMachine(name);
            const stream = remoteLogStore.createStream({ machineId: machine.id, pluginId: 'nginx', logType: 'access', originPath: '/var/log/nginx/access.log' });
            remoteLogStore.append(stream.id, DAY, Buffer.from(line(`/from-${name}`)));
            refs[name] = remoteLogStore.refOf(stream.id, DAY);
        }
        const app = express();
        app.use(express.json());
        app.use('/api/log-viewer', logViewerRoutes);
        app.use('/api/plugins', pluginRoutes);
        server = app.listen(0, '127.0.0.1');
        await new Promise<void>((r) => { server.once('listening', () => r()); });
        logViewerWebSocket.init();
        routeWebSocketUpgrades(server, { '/ws/log-viewer': logViewerWebSocket });
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/log-viewer/plugins`;
    });
    after(async () => {
        logViewerWebSocket.close();
        await new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); });
        closeDatabase();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    async function read(pluginId: string, filePath: string): Promise<{ status: number; urls: (string | undefined)[] }> {
        const res = await fetch(`${base}/${pluginId}/read-direct`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ filePath, logType: 'access' })
        });
        const json = await res.json() as { result?: { logs?: { parsed: { url?: string } }[] } };
        return { status: res.status, urls: (json.result?.logs ?? []).map((log) => log.parsed.url) };
    }

    it('names a log by its name on its machine and its day', () => {
        assert.equal(refs.tower.split('/').pop(), 'access.log.20261219');
        const machineId = refs.tower.split('/')[2];
        for (const originPath of ['/var/log/..', '/var/log/', '/var/log/a\nb.log', 'access.log', '/var/log/../x.log']) {
            assert.throws(() => remoteLogStore.createStream({ machineId, pluginId: 'nginx', logType: 'access', originPath }), /Invalid path/, originPath);
        }
    });

    it('reads the log of the machine asked, not the one of the same name', async () => {
        assert.deepEqual(await read('nginx', refs.tower), { status: 200, urls: ['/from-tower'] });
        assert.deepEqual(await read('nginx', refs.proxmox), { status: 200, urls: ['/from-proxmox'] });
    });

    it('names the sites of another machine from its logs, and counts its files in the dashboard cards', async () => {
        const { id } = remoteLogStore.createMachine('web');
        const npmLine = (host: string): string => `[19/Dec/2026:10:00:00 +0100] - 200 200 - GET https ${host} "/" [Client 192.0.2.1] [Length 12] [Gzip -] [Sent-to 192.0.2.2] "test" "-"\n`;
        const add = (pluginId: string, logType: string, originPath: string, text: string): void => {
            remoteLogStore.append(remoteLogStore.createStream({ machineId: id, pluginId, logType, originPath }).id, DAY, Buffer.from(text));
        };
        add('npm', 'access', '/data/logs/proxy-host-7_access.log', npmLine('www.example.test') + npmLine('wiki.example.test').repeat(2));
        add('npm', 'error', '/data/logs/proxy-host-8_error.log', '2026/12/19 10:00:00 [error] 1#1: *2 refused, client: 192.0.2.1, server: blog.example.test, request: "GET / HTTP/1.1"\n');
        add('npm', 'access', '/data/logs/fallback_http_access.log', npmLine('other.example.test'));

        const api = base.replace('/log-viewer/plugins', '');
        const { names } = await get<{ names: Record<string, string[]> }>(`${api}/plugins/npm/domain-map?machine=${id}`);
        assert.deepEqual(names, { 7: ['wiki.example.test', 'www.example.test'], 8: ['blog.example.test'] });
        assert.deepEqual((await get<{ names: object }>(`${api}/plugins/npm/domain-map?machine=unknown`)).names, {});

        type Hits = { domains: { domain: string; files: { path: string }[] }[] };
        const found = async (query: string) => (await get<Hits>(`${api}/log-viewer/domains?q=example.test${query}`)).domains.map((hit) => hit.domain);
        assert.deepEqual(await found(''), ['blog.example.test', 'wiki.example.test']);
        assert.deepEqual(await found('&machine=local'), []);

        PluginConfigRepository.upsert({ pluginId: 'npm', enabled: true, settings: { basePath: path.join(dir, 'no-npm-here') } });
        type Largest = { files: { path: string; originPath?: string; domain?: string; machine?: string }[] };
        const { files } = await get<Largest>(`${api}/log-viewer/largest-files?limit=50&machine=${id}`);
        assert.deepEqual(files.filter((f) => f.domain).map((f) => [f.domain, f.machine]), [['wiki.example.test', 'web'], ['blog.example.test', 'web']]);
        assert.equal(files.every((f) => f.machine === 'web'), true);
        assert.equal(files.every((f) => f.originPath?.startsWith('/') && !f.originPath.startsWith('/@remote')), true);

        const stats = (query: string) => get<{ totalFiles: number; readableFiles: number }>(`${base}/npm/stats${query}`);
        assert.deepEqual([(await stats(`?machine=${id}`)).totalFiles, (await stats('?machine=all')).readableFiles, (await stats('')).totalFiles], [3, 3, 0]);
        remoteLogStore.deleteMachine(id);
    });

    it('answers 403 to a path that leaves the logs', async () => {
        for (const filePath of ['/var/log/nginx/../../etc/passwd', '/var/log/nginx/access.log\0']) {
            assert.equal((await read('nginx', filePath)).status, 403);
        }
    });

    it('stays fast on a line made to block the parsers', async () => {
        const { id } = remoteLogStore.createMachine('hostile');
        PluginConfigRepository.upsert({ pluginId: 'apache', enabled: true, settings: { basePath: path.join(dir, 'absent') } });
        const start = Date.now();
        for (const [logType, text] of [
            ['access', `example.org:443 192.0.2.1 - - [${'1'.repeat(900_000)}] "GET / HTTP/1.1" 200 1 "-" "-"`],
            ['error', `[Sat Dec 19 10:00:00.1 2026] ${'['.repeat(900_000)}`],
            ['error', `[Sat Dec 19 10:00:00.1 2026] ${'['.repeat(30_000)}`]
        ]) {
            const stream = remoteLogStore.createStream({ machineId: id, pluginId: 'apache', logType, originPath: `/var/log/apache2/${logType}-${text.length}.log` });
            remoteLogStore.append(stream.id, DAY, Buffer.from(`${text}\n`));
            assert.equal((await read('apache', remoteLogStore.refOf(stream.id, DAY))).status, 200);
        }
        assert.ok(Date.now() - start < 5_000, `${Date.now() - start} ms`);
        PluginConfigRepository.upsert({ pluginId: 'apache', enabled: false, settings: {} });
        remoteLogStore.deleteMachine(id);
    });

    it('refuses a reference of another plugin, an unknown one, and the stored file by its path', async () => {
        const [, , machineId, streamId] = refs.tower.split('/');
        const stored = path.join(dir, machineId, streamId, `${DAY}.log`);
        assert.ok(fs.existsSync(stored));
        for (const [pluginId, ref] of [
            ['apache', refs.tower],
            ['nginx', refs.tower.replace(streamId, '0'.repeat(streamId.length))],
            ['nginx', refs.tower.replace(machineId, refs.proxmox.split('/')[2])],
            ['nginx', `/@remote/${machineId}/${streamId}/passwd`],
            ['nginx', refs.tower.replace('access.log', 'other.log')],
            ['nginx', stored]
        ]) {
            assert.equal((await read(pluginId, ref)).status, 403, `${pluginId} ${ref}`);
        }
    });

    async function get<T>(url: string): Promise<T> {
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
        assert.equal(res.status, 200);
        return (await res.json() as { result: T }).result;
    }

    it('lists the machines, and the logs of one machine for a plugin', async () => {
        const { machines, localName } = await get<{ machines: { id: string; name: string }[]; localName: string }>(base.replace('/plugins', '/machines'));
        assert.deepEqual(machines.map((m) => m.name), ['proxmox', 'tower']);
        assert.ok(localName);
        const tower = machines[1].id;
        type Listing = { files: { path: string; originPath: string; type: string; size: number; readable: boolean }[] };
        const { files } = await get<Listing>(`${base}/nginx/files-direct?machine=${tower}`);
        assert.deepEqual(files.map(({ path: ref, originPath, type, size, readable }) => ({ ref, originPath, type, size, readable })), [
            { ref: refs.tower, originPath: '/var/log/nginx/access.log', type: 'access', size: line('/from-tower').length, readable: true }
        ]);
        assert.deepEqual((await get<Listing>(`${base}/apache/files-direct?machine=${tower}`)).files, []);
        assert.deepEqual((await get<Listing>(`${base}/nginx/files-direct?machine=unknown`)).files, []);
    });

    it('searches the logs of every machine, or of one only', async () => {
        type Match = { filePath: string; fileName: string; content: string; machine?: { id: string; name: string } };
        const search = async (machineId?: string): Promise<Match[]> => {
            const res = await fetch(base.replace('/plugins', '/search-all'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ query: 'GET /from-', pluginIds: ['nginx'], machineId })
            });
            return (await res.json() as { result: { matches: Match[] } }).result.matches;
        };
        const found = (await search()).map((m) => [m.machine?.name, m.filePath, m.fileName]);
        assert.deepEqual(found, [['proxmox', refs.proxmox, 'access.log.20261219'], ['tower', refs.tower, 'access.log.20261219']]);
        assert.deepEqual((await search(refs.tower.split('/')[2])).map((m) => m.filePath), [refs.tower]);
        assert.deepEqual(await search('local'), []);
    });

    it('follows the log of a machine live', async () => {
        const ws = new WebSocket(`${base.replace('http', 'ws').replace('/api/log-viewer/plugins', '')}/ws/log-viewer?ticket=${issueWsTicket(token)}`);
        const streamId = refs.tower.split('/')[3];
        try {
            const url = await new Promise<string | undefined>((resolve, reject) => {
                ws.once('error', reject);
                ws.on('message', (raw) => {
                    const message = JSON.parse(String(raw)) as { type: string; message?: string; log?: { url?: string } };
                    if (message.type === 'connected') {
                        ws.send(JSON.stringify({ type: 'subscribe', fileId: 'a', pluginId: 'nginx', filePath: refs.tower, logType: 'access' }));
                    } else if (message.type === 'subscribed') {
                        // The follow starts just after this answer: lines added later are the ones sent
                        setTimeout(() => remoteLogStore.append(streamId, DAY, Buffer.from(line('/live'))), 200);
                    } else if (message.type === 'log-line') {
                        resolve(message.log?.url);
                    } else if (message.type === 'error') {
                        reject(new Error(message.message));
                    }
                });
            });
            assert.equal(url, '/live');
        } finally {
            ws.terminate();
        }
    });

    it('goes on with the log of the next day when it comes', async () => {
        const machineId = remoteLogStore.createMachine('midnight').id;
        const stream = remoteLogStore.createStream({ machineId, pluginId: 'nginx', logType: 'access', originPath: '/var/log/nginx/midnight.log' });
        remoteLogStore.append(stream.id, '2026-12-18', Buffer.from(line('/old')));
        const ws = new WebSocket(`${base.replace('http', 'ws').replace('/api/log-viewer/plugins', '')}/ws/log-viewer?ticket=${issueWsTicket(token)}`);
        const urls: (string | undefined)[] = [];
        try {
            await new Promise<void>((resolve, reject) => {
                ws.once('error', reject);
                ws.on('message', (raw) => {
                    const message = JSON.parse(String(raw)) as { type: string; message?: string; log?: { url?: string } };
                    if (message.type === 'connected') {
                        ws.send(JSON.stringify({ type: 'subscribe', fileId: 'a', pluginId: 'nginx', filePath: remoteLogStore.refOf(stream.id, '2026-12-18'), logType: 'access' }));
                    } else if (message.type === 'subscribed') {
                        setTimeout(() => {
                            remoteLogStore.append(stream.id, '2026-12-18', Buffer.from(line('/before')));
                            remoteLogStore.append(stream.id, '2026-12-19', Buffer.from(line('/after')));
                        }, 200);
                    } else if (message.type === 'log-line') {
                        urls.push(message.log?.url);
                        if (message.log?.url === '/after') setTimeout(() => remoteLogStore.append(stream.id, '2026-12-19', Buffer.from(line('/live'))), 200);
                        if (message.log?.url === '/live') resolve();
                    } else if (message.type === 'error') {
                        reject(new Error(message.message));
                    }
                });
                setTimeout(() => reject(new Error(`only ${urls.join(' ')}`)), 15_000).unref();
            });
            assert.deepEqual(urls, ['/before', '/after', '/live']);
        } finally {
            ws.terminate();
            remoteLogStore.deleteMachine(machineId);
        }
    });

    it('analyzes the log of a machine, and says which one', async () => {
        const analyze = async (filePath: string): Promise<{ status: number; result?: { fileName: string; machine?: string; errorCount: number } }> => {
            const res = await fetch(base.replace('/plugins', '/error-summary/analyze-file'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ pluginId: 'nginx', filePath })
            });
            return { status: res.status, ...await res.json() as object };
        };
        const { result } = await analyze(refs.proxmox);
        assert.deepEqual([result?.fileName, result?.machine, result?.errorCount], ['access.log.20261219', 'proxmox', 0]);
        assert.equal((await analyze(refs.proxmox.replace('access.log', 'other.log'))).status, 403);
    });

    it('counts the errors of each machine in the error summary, on its newest day', async () => {
        const { setErrorAnalysisConfig } = await import('../../config/errorAnalysisConfig.js');
        const { invalidateErrorSummaryCache } = await import('../../services/errorSummaryService.js');
        setErrorAnalysisConfig({ errorSummaryEnabled: true, enabledPlugins: ['nginx', 'host-system'] });
        for (const id of ['nginx', 'host-system']) PluginConfigRepository.upsert({ pluginId: id, enabled: true, settings: { basePath: path.join(dir, 'absent') } });
        const machine = remoteLogStore.createMachine('web');
        const add = (pluginId: string, logType: string, originPath: string, days: Record<string, string>): void => {
            const { id } = remoteLogStore.createStream({ machineId: machine.id, pluginId, logType, originPath });
            for (const [day, text] of Object.entries(days)) remoteLogStore.append(id, day, Buffer.from(text));
        };
        const failed = line('/gone').replace('" 200 ', '" 500 ');
        add('nginx', 'access', '/var/log/nginx/site_access.log', { '2026-12-18': failed.repeat(9), [DAY]: failed.repeat(2) + line('/ok') });
        const entry = (PRIORITY: string, MESSAGE: string): string => `${JSON.stringify({ PRIORITY, MESSAGE })}\n`;
        add('host-system', 'journald', '/journald/system', { [DAY]: entry('3', 'disk is full') + entry('4', 'slow') + entry('6', 'no error found') });
        invalidateErrorSummaryCache();
        try {
            const res = await fetch(base.replace('/plugins', '/error-summary'), { headers: { Authorization: `Bearer ${token}` } });
            const { result } = await res.json() as { result: { files: { machine?: string; fileName: string; filePath: string; errorCount: number; count5xx?: number; countErrorTag?: number; countWarnTag?: number }[]; analysisErrors: unknown[] } };
            assert.deepEqual(result.analysisErrors, []);
            const ofWeb = result.files.filter((file) => file.filePath.includes(machine.id))
                .map(({ machine: name, fileName, errorCount, count5xx, countErrorTag, countWarnTag }) => [name, fileName, errorCount, count5xx, countErrorTag, countWarnTag])
                .sort((a, b) => String(a[1]).localeCompare(String(b[1])));
            assert.deepEqual(ofWeb, [
                ['web', 'site_access.log.20261219', 2, 2, undefined, undefined],
                ['web', 'system.20261219', 2, undefined, 1, 1]
            ]);
        } finally {
            remoteLogStore.deleteMachine(machine.id);
            invalidateErrorSummaryCache();
        }
    });

    it('lists the logs of the machines for MCP', async () => {
        const listed = await listLogFiles({ pluginId: 'nginx', limit: 100 });
        assert.ok(listed.ok);
        const remote = listed.files.filter((file) => file.machine).map((file) => [file.machine?.name, file.path, file.originPath]).sort();
        assert.deepEqual(remote, [['proxmox', refs.proxmox, '/var/log/nginx/access.log'], ['tower', refs.tower, '/var/log/nginx/access.log']]);
    });

    it('reads a log with the line format saved for its name on its machine', async () => {
        PluginConfigRepository.upsert({ pluginId: 'nginx', enabled: true, settings: { customRegex: { '/var/log/nginx/access.log': { regex: '^(?<url>\\S+)', logType: 'access' } } } });
        // A custom format gives the raw message only, no url
        assert.equal((await read('nginx', refs.tower)).urls[0], undefined);
        PluginConfigRepository.upsert({ pluginId: 'nginx', enabled: true, settings: {} });
        assert.equal((await read('nginx', refs.tower)).urls[0], '/from-tower');
    });

    it('keeps the regex of a path apart on each machine, and the shared one until it is changed', async () => {
        const path = '/var/log/nginx/access.log';
        const raw = { regex: '^(\\S+)', logType: 'access' };
        const regexOf = async (filePath: string): Promise<string | null> =>
            (await get<{ regex: string | null }>(`${base}/nginx/regex-config?filePath=${encodeURIComponent(filePath)}`)).regex;
        const send = async (method: 'PUT' | 'DELETE', filePath: string, regex?: string): Promise<void> => {
            const query = method === 'DELETE' ? `?filePath=${encodeURIComponent(filePath)}` : '';
            const res = await fetch(`${base}/nginx/regex-config${query}`, {
                method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: regex === undefined ? undefined : JSON.stringify({ filePath, regex, logType: 'access' })
            });
            assert.equal(res.status, 200);
        };
        const all = async () => [await regexOf(path), await regexOf(refs.tower), await regexOf(refs.proxmox)];
        try {
            // Saved before v0.23.5: shared by every machine
            PluginConfigRepository.upsert({ pluginId: 'nginx', enabled: true, settings: { customRegex: { [path]: raw } } });
            assert.deepEqual(await all(), [raw.regex, raw.regex, raw.regex]);
            await send('PUT', refs.tower, '^tower');
            assert.deepEqual(await all(), [raw.regex, '^tower', raw.regex]);
            await send('PUT', path, '^local');
            assert.deepEqual(await all(), ['^local', '^tower', raw.regex]);
            await send('DELETE', `/@remote/${refs.proxmox.split('/')[2]}${path}`);
            assert.deepEqual(await all(), ['^local', '^tower', null]);
            // Its own log is read with the plugin format again
            assert.equal((await read('nginx', refs.proxmox)).urls[0], '/from-proxmox');
            assert.equal((await read('nginx', refs.tower)).urls[0], undefined);
            await send('DELETE', path);
            assert.deepEqual(await all(), [null, '^tower', null]);
        } finally {
            PluginConfigRepository.upsert({ pluginId: 'nginx', enabled: true, settings: {} });
        }
    });

    it('counts the requests of each machine apart', async () => {
        const localLogs = path.join(dir, 'local-apache');
        fs.mkdirSync(localLogs);
        PluginConfigRepository.upsert({ pluginId: 'apache', enabled: true, settings: { basePath: localLogs } });
        const now = new Date();
        const today = now.toISOString().slice(0, 10);
        const stamp = `${today.slice(8)}/${now.toUTCString().slice(8, 11)}/${today.slice(0, 4)}:00:00:00 +0000`; // midnight: counted on one day only
        const request = (page: string): Buffer => Buffer.from(line(page).replace(/\[.*\]/, `[${stamp}]`));
        const tower = refs.tower.split('/')[2];
        const proxmox = refs.proxmox.split('/')[2];
        for (const [machineId, pages] of [[tower, ['/t1', '/t2']], [proxmox, ['/p1']]] as const) {
            const stream = remoteLogStore.createStream({ machineId, pluginId: 'apache', logType: 'access', originPath: '/var/log/apache2/access.shop.example.test.log' });
            for (const page of pages) remoteLogStore.append(stream.id, today, request(page));
        }
        await logAnalyticsRollupService.sync();

        type Top = { key: string }[];
        const analytics = base.replace('/plugins', '/analytics');
        const from = `${today}T00:00:00.000Z`;
        const query = (machine?: string): string => `pluginId=apache&from=${from}&to=${new Date(Date.parse(from) + 86_399_000).toISOString()}${machine ? `&machine=${machine}` : ''}`;
        const keys = (top: Top): string[] => top.map((item) => item.key).sort();
        for (const [machine, name, pages] of [[tower, 'tower', ['/t1', '/t2']], [proxmox, 'proxmox', ['/p1']], [undefined, undefined, []]] as const) {
            const full = await get<{ overview: { totalRequests: number }; machine?: string; top: { urlsWithExtras: { url?: string; key: string }[]; host: Top } }>(`${analytics}?${query(machine)}`);
            assert.equal(full.overview.totalRequests, pages.length, `full scan ${name}`);
            if (name) {
                assert.equal(full.machine, name);
                assert.deepEqual(keys(full.top.host), ['shop.example.test']);
            }
            const stored = await get<{ top: { urls: Top }; coverage: { rollupDates: string[] } }>(`${analytics}/rollup?${query(machine)}`);
            assert.deepEqual(stored.coverage.rollupDates, [today]);
            assert.deepEqual(keys(stored.top.urls), [...pages]);
            const calendar = await get<{ buckets: { count: number }[] }>(`${analytics}/calendar?pluginId=apache&windowDays=7${machine ? `&machine=${machine}` : ''}`);
            assert.equal(calendar.buckets.reduce((sum, bucket) => sum + bucket.count, 0), pages.length, `calendar ${name}`);
        }
        for (const url of [`${analytics}?${query('unknown')}`, `${analytics}/rollup?${query('unknown')}`, `${analytics}/calendar?windowDays=7&machine=unknown`]) {
            assert.deepEqual(await get(url), { ok: false, error: 'UNKNOWN_MACHINE' });
        }
    });

    it('counts again the days whose lines came late, and never lowers a day', async () => {
        const machineId = remoteLogStore.createMachine('late').id;
        const log = { machineId, pluginId: 'apache', logType: 'access', originPath: '/var/log/apache2/access.log' };
        const day = new Date(Date.now() - 2 * 86_400_000);
        day.setUTCHours(10, 0, 0, 0);
        const label = day.toISOString().slice(0, 10);
        const request = (page: string): Buffer => Buffer.from(line(page).replace(/\[.*\]/, `[${label.slice(8)}/${day.toUTCString().slice(8, 11)}/${label.slice(0, 4)}:12:00:00 +0000]`));
        const count = (): number | undefined => (getDatabase().prepare('SELECT count FROM log_daily_stats WHERE machine_id = ? AND date = ?').get(machineId, label) as { count: number } | undefined)?.count;
        const store = (value: number): void => {
            getDatabase().prepare("INSERT OR REPLACE INTO log_daily_stats (date, plugin_id, machine_id, count, updated_at) VALUES (?, 'apache', ?, ?, ?)")
                .run(label, machineId, value, Math.floor(day.getTime() / 1000) + 86_400);
        };

        const { position } = remoteLogStore.receive(log, 0, request('/in-time'), { log: 10_000, machine: 10_000 }, day);
        store(1);
        await logAnalyticsRollupService.sync();
        assert.equal(count(), 1);
        remoteLogStore.receive(log, position, request('/late'), { log: 10_000, machine: 10_000 }); // the machine is back, two days later
        assert.ok((await remoteLogStore.compressPastDays()).files > 0); // the day is read from its archive
        await logAnalyticsRollupService.sync();
        assert.equal(count(), 2);
        store(5); // part of its logs have been removed since
        await logAnalyticsRollupService.sync();
        assert.equal(count(), 5);
    });

    it('refuses a stored log replaced by a link', async () => {
        const [, , machineId, streamId] = refs.proxmox.split('/');
        const stored = path.join(dir, machineId, streamId, `${DAY}.log`);
        const outside = path.join(dir, 'outside.txt');
        fs.writeFileSync(outside, line('/outside'));
        fs.rmSync(stored);
        fs.symlinkSync(outside, stored);
        assert.deepEqual(await read('nginx', refs.proxmox), { status: 403, urls: [] });
    });
});
