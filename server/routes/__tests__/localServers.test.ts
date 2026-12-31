/**
 * Several web servers on this machine: settings, list of the logs, domains of each NPM.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';
// Not under /tmp: the domains of NPM are only read in the usual folders (/home, /var, /opt...)
const dir = fs.realpathSync(fs.mkdtempSync('/var/tmp/logviewr-servers-'));
process.env.CONFIG_FILE_PATH = path.join(dir, 'logviewr.conf');

// Dynamic imports: connection.ts reads DATABASE_PATH at load time.
const { initializeDatabase, closeDatabase } = await import('../../database/connection.js');
const { authService } = await import('../../services/authService.js');
const { PluginConfigRepository } = await import('../../database/models/PluginConfig.js');
const { pluginManager } = await import('../../services/pluginManager.js');
const { default: logViewerRoutes } = await import('../log-viewer.js');
const { default: pluginRoutes } = await import('../plugins.js');
const { checkServers, serverFinder } = await import('../../services/localServers.js');
const { exportConfigToFile, importConfigFromFile } = await import('../../services/configService.js');
const { searchDomains } = await import('../../services/domainSearchService.js');
const { enrichFileDomains } = await import('../../services/logFileDomainEnrich.js');

const PW = 'dummy-pass-1';
const main = path.join(dir, 'main');
const shop = path.join(main, 'shop');
const blog = path.join(dir, 'blog');

function write(file: string, content = 'x\n'): string {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
}

describe('checkServers', () => {
    it('keeps valid servers, trimmed', () => {
        assert.deepEqual(checkServers([{ name: ' Shop ', path: ' /srv/shop ', extra: 1 }], '/var/log/apache2'), { servers: [{ name: 'Shop', path: '/srv/shop' }] });
    });
    it('refuses the others', () => {
        const problemOf = (value: unknown) => (checkServers(value, '/var/log/apache2') as { problem?: string }).problem;
        for (const bad of ['x', [null], [{ name: '', path: '/a' }], [{ name: 'a', path: 'logs' }], [{ name: 'a', path: '/' }], [{ name: 'a', path: '/a/../etc' }], [{ name: 'a', path: '/a\0' }], [{ name: 'a'.repeat(61), path: '/a' }]]) {
            assert.equal(problemOf(bad), 'invalid', JSON.stringify(bad));
        }
        assert.equal(problemOf([{ name: 'a', path: '/var/log/apache2/' }]), 'duplicate');
        assert.equal(problemOf(Array.from({ length: 21 }, (_, i) => ({ name: 'a', path: `/a${i}` }))), 'tooMany');
    });
});

it('serverFinder: the closest folder, seen from the container or not', () => {
    const find = serverFinder([{ name: '', path: '/logs' }, { name: 'b', path: '/logs/b' }, { name: 'c', path: '/c' }]);
    assert.deepEqual(['/logs/a.log', '/logs/b/a.log', '/host/c/a.log', '/logs/bb/a.log', '/other'].map(find), ['/logs', '/logs/b', '/c', '/logs', '/logs']);
    const inVarLog = serverFinder([{ name: '', path: '/var/log/apache2' }, { name: 'b', path: '/var/log/apache2-b' }]);
    assert.equal(inVarLog('/host/logs/apache2-b/access.log'), '/var/log/apache2-b');
});

describe('several servers of a plugin', () => {
    let server: http.Server;
    let base = '';
    let token = '';

    before(async () => {
        initializeDatabase();
        await authService.registerFirstAdmin({ username: 'alice', email: 'a@example.test', password: PW });
        token = (await authService.login('alice', PW)).token;
        for (const folder of [main, shop, blog]) write(path.join(folder, 'access.log'));
        PluginConfigRepository.upsert({ pluginId: 'apache', enabled: true, settings: { basePath: main, serverName: 'Main' } });
        PluginConfigRepository.upsert({ pluginId: 'nginx', enabled: true, settings: { basePath: blog } });
        await pluginManager.initializeAllPlugins();
        const app = express();
        app.use(express.json());
        app.use('/api/log-viewer', logViewerRoutes);
        app.use('/api/plugins', pluginRoutes);
        app.use((_err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => { res.status(400).json({ success: false }); });
        server = app.listen(0, '127.0.0.1');
        await new Promise<void>((r) => { server.once('listening', () => r()); });
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
    });
    after(async () => {
        await new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); });
        closeDatabase();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    async function call<T>(route: string, body?: object): Promise<{ status: number; result: T }> {
        const res = await fetch(`${base}/${route}`, {
            method: body ? 'POST' : 'GET',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: body && JSON.stringify(body)
        });
        return { status: res.status, result: (await res.json() as { result: T }).result };
    }
    type Files = { files: { path: string; server?: string }[] };
    const listed = async (pluginId: string) => (await call<Files>(`log-viewer/plugins/${pluginId}/files-direct`)).result.files
        .map((file) => [file.path, file.server]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const save = (pluginId: string, settings: object) => call(`plugins/${pluginId}/config`, { settings });

    it('refuses a bad list and keeps the saved one', async () => {
        assert.equal((await save('apache', { servers: [{ name: 'Shop', path: '../x' }] })).status, 400);
        assert.equal(PluginConfigRepository.findByPluginId('apache')?.settings.servers, undefined);
    });

    it('lists each log once, with its server, and names the servers', async () => {
        assert.equal((await save('apache', { servers: [{ name: 'Shop', path: shop }, { name: 'Blog', path: blog }] })).status, 200);
        assert.deepEqual(await listed('apache'), [[path.join(blog, 'access.log'), blog], [path.join(main, 'access.log'), main], [path.join(shop, 'access.log'), shop]]);
        const { result } = await call<{ servers: Record<string, unknown> }>('log-viewer/machines/services');
        assert.deepEqual(result.servers, { apache: [{ name: 'Main', path: main }, { name: 'Shop', path: shop }, { name: 'Blog', path: blog }] });
    });

    it('says nothing of the server when there is only one', async () => {
        assert.deepEqual(await listed('nginx'), [[path.join(blog, 'access.log'), undefined]]);
    });

    it('opens the logs of an added server', async () => {
        const { result } = await call<{ ok?: boolean; lines?: string[] }>('log-viewer/plugins/apache/read-raw', { filePath: path.join(blog, 'access.log'), logType: 'access', maxLines: 10 });
        assert.deepEqual(result.lines, ['x']);
    });

    it('exports the servers and reads them back', async () => {
        const text = exportConfigToFile();
        const saved = PluginConfigRepository.findByPluginId('apache')!;
        PluginConfigRepository.upsert({ pluginId: 'apache', enabled: true, settings: { ...saved.settings, servers: [] } });
        write(process.env.CONFIG_FILE_PATH!, text);
        assert.deepEqual((await importConfigFromFile(process.env.CONFIG_FILE_PATH!)).errors, []);
        assert.deepEqual(PluginConfigRepository.findByPluginId('apache')!.settings.servers, saved.settings.servers);
        write(process.env.CONFIG_FILE_PATH!, text.replace(/^servers=.*$/m, 'servers=[object Object]'));
        await importConfigFromFile(process.env.CONFIG_FILE_PATH!);
        assert.deepEqual(PluginConfigRepository.findByPluginId('apache')!.settings.servers, saved.settings.servers);
    });

    it('leaves out a folder replaced by a link, and keeps the others', async () => {
        const moved = path.join(dir, 'moved');
        fs.renameSync(blog, moved);
        fs.symlinkSync(moved, blog);
        assert.deepEqual((await listed('apache')).map(([, name]) => name), [main, shop]);
        fs.unlinkSync(blog);
        fs.renameSync(moved, blog);
    });

    it('gives each NPM its own domains', async () => {
        const npm = (name: string, domain: string): string => {
            write(path.join(dir, name, 'nginx/proxy_host/1.conf'), `server {\n  server_name ${domain};\n}\n`);
            write(path.join(dir, name, 'logs/proxy-host-1_access.log'));
            return path.join(dir, name, 'logs');
        };
        const first = npm('npm1', 'one.example.com');
        const second = npm('npm2', 'two.example.com');
        assert.equal((await save('npm', { basePath: first, servers: [{ name: 'Second', path: second }] })).status, 200);
        await pluginManager.updatePluginConfig('npm', { enabled: true });

        const domainsOf = async (query: string) => (await call<{ map: object }>(`plugins/npm/domain-map${query}`)).result.map;
        assert.deepEqual(await domainsOf(''), { 1: 'one.example.com' });
        assert.deepEqual(await domainsOf(`?dir=${encodeURIComponent(second)}`), { 1: 'two.example.com' });
        assert.deepEqual(await domainsOf('?dir=/etc'), { 1: 'one.example.com' });

        const logs = [first, second].map((folder) => ({ path: path.join(folder, 'proxy-host-1_access.log'), pluginId: 'npm', domain: undefined as string | undefined }));
        await enrichFileDomains(logs);
        assert.deepEqual(logs.map((log) => log.domain), ['one.example.com', 'two.example.com']);

        const hits = await searchDomains('example.com', 'local');
        assert.deepEqual(hits.map((hit) => [hit.domain, hit.files.map((file) => file.path)]), [['one.example.com', [logs[0].path]], ['two.example.com', [logs[1].path]]]);
    });
});
