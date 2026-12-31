/**
 * Tests for the log path guard: reads are limited to the configured log directories.
 */

import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { LogSourcePlugin } from '../../plugins/base/LogSourcePluginInterface.js';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';

// Dynamic import: logPathGuard -> repositories -> connection.ts reads DATABASE_PATH at load time.
const { initializeDatabase, closeDatabase } = await import('../../database/connection.js');
const { PluginConfigRepository } = await import('../../database/models/PluginConfig.js');
const { pluginManager } = await import('../pluginManager.js');
const { allowedLogRoots, isPathUnderRoots, rememberSourceTargets } = await import('../logPathGuard.js');
const { isReplacedPath } = await import('../listedFileTargets.js');
const { scanConfiguredLogs } = await import('../logFileListService.js');
const { LogSourceRepository } = await import('../../database/models/LogSource.js');

const nginx = pluginManager.getPlugin('nginx') as unknown as LogSourcePlugin;

const ROOTS = ['/var/log', '/home/docker/npm/data/logs', '/opt/app/custom.log'];

describe('isPathUnderRoots', () => {
    it('accepts files under a root, the root itself and a listed file', () => {
        assert.ok(isPathUnderRoots('/var/log/nginx/access.log', ROOTS));
        assert.ok(isPathUnderRoots('/home/docker/npm/data/logs/proxy-host-1_access.log', ROOTS));
        assert.ok(isPathUnderRoots('/opt/app/custom.log', ROOTS));
    });

    it('maps the container prefix /host back to host paths', () => {
        assert.ok(isPathUnderRoots('/host/var/log/syslog', ROOTS));
        assert.ok(!isPathUnderRoots('/host/etc/shadow', ROOTS));
    });

    it('rejects other files, prefix tricks, traversal and null bytes', () => {
        for (const bad of ['/etc/shadow', '/var/logs-other/x.log', '/var/log/../../etc/passwd', '/opt/app/custom.log.bak', '/var/log/a\0b']) {
            assert.ok(!isPathUnderRoots(bad, ROOTS), bad);
        }
    });

    it('never treats / as an allowed root', () => {
        assert.ok(!isPathUnderRoots('/etc/shadow', ['/']));
    });
});

describe('isPathUnderRoots with symlinks', () => {
    it('refuses a link inside an allowed directory that points outside it', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvr-guard-'));
        const logs = path.join(dir, 'logs');
        const secret = path.join(dir, 'secret.txt');
        fs.mkdirSync(logs);
        fs.writeFileSync(secret, 'x');
        fs.writeFileSync(path.join(logs, 'real.log'), 'x');
        fs.symlinkSync(secret, path.join(logs, 'evil.log'));
        try {
            const roots = [logs];
            assert.ok(isPathUnderRoots(path.join(logs, 'real.log'), roots));
            assert.ok(!isPathUnderRoots(path.join(logs, 'evil.log'), roots));
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('files listed in the plugin settings', () => {
    let dir = '';
    let app = '';
    let secret = '';
    const readable = (file: string): boolean => isPathUnderRoots(file, allowedLogRoots('nginx', nginx));
    const save = (...files: string[]): Promise<void> =>
        pluginManager.updatePluginConfig('nginx', { settings: { customFiles: files.map((p) => ({ path: p })) } });

    before(() => {
        initializeDatabase();
        PluginConfigRepository.upsert({ pluginId: 'nginx', enabled: false, settings: {} });
    });
    after(() => { closeDatabase(); });
    beforeEach(() => {
        dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lvr-listed-')));
        app = path.join(dir, 'app.log');
        secret = path.join(dir, 'secret.txt');
        fs.writeFileSync(app, 'x');
        fs.writeFileSync(secret, 'x');
    });
    afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

    it('refuses a listed file replaced by a link, even after another save of the settings', async () => {
        await save(app);
        assert.ok(readable(app));
        fs.rmSync(app);
        fs.symlinkSync(secret, app);
        assert.ok(!readable(app));
        assert.ok(!readable(secret));
        await save(app, path.join(dir, 'other.log'));
        assert.ok(!readable(app));
    });

    it('accepts a link added on purpose, until its target changes', async () => {
        const link = path.join(dir, 'current.log');
        fs.symlinkSync(app, link);
        await save(link);
        assert.ok(readable(link));
        fs.rmSync(link);
        fs.symlinkSync(secret, link);
        assert.ok(!readable(link));
        await save();
        await save(link);
        assert.ok(readable(link), 'removed, then added again by an admin');
    });

    it('accepts a listed file created later, or rotated', async () => {
        const late = path.join(dir, 'late.log');
        await save(late);
        fs.writeFileSync(late, 'x');
        assert.ok(readable(late));
        fs.renameSync(late, `${late}.1`);
        fs.writeFileSync(late, 'y');
        assert.ok(readable(late));
    });
});

describe('logs folders', () => {
    let dir = '';
    let logs = '';
    let secrets = '';
    const readable = (file: string): boolean => isPathUnderRoots(file, allowedLogRoots('nginx', nginx));
    const saveFolder = (basePath: string): Promise<void> => pluginManager.updatePluginConfig('nginx', { settings: { basePath } });
    const replaceByLink = (): void => {
        fs.renameSync(logs, `${logs}.old`);
        fs.symlinkSync(secrets, logs);
    };

    before(() => {
        initializeDatabase();
        PluginConfigRepository.upsert({ pluginId: 'nginx', enabled: false, settings: {} });
    });
    after(() => { closeDatabase(); });
    beforeEach(() => {
        dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lvr-folder-')));
        logs = path.join(dir, 'logs');
        secrets = path.join(dir, 'secrets');
        for (const folder of [logs, secrets]) {
            fs.mkdirSync(folder);
            fs.writeFileSync(path.join(folder, 'access.log'), 'x');
        }
    });
    afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

    it('refuses the folder of the plugin once replaced by a link, read and listed', async () => {
        await saveFolder(logs);
        assert.ok(readable(path.join(logs, 'access.log')));
        assert.equal((await scanConfiguredLogs('nginx', nginx)).length, 1);
        replaceByLink();
        await saveFolder(logs);
        assert.ok(!readable(path.join(logs, 'access.log')));
        assert.ok(!readable(path.join(secrets, 'access.log')));
        assert.ok(isReplacedPath('nginx', logs));
        await assert.rejects(scanConfiguredLogs('nginx', nginx), /replaced by a link/);
        await saveFolder('/var/log/nginx');
        await saveFolder(logs);
        assert.ok(readable(path.join(logs, 'access.log')), 'chosen again by an admin');
        assert.ok(!isReplacedPath('nginx', logs));
    });

    it('accepts a folder that is a link from the start', async () => {
        const link = path.join(dir, 'current');
        fs.symlinkSync(logs, link);
        await saveFolder(link);
        assert.ok(readable(path.join(link, 'access.log')));
        assert.equal((await scanConfiguredLogs('nginx', nginx)).length, 1);
    });

    it('refuses the folder of a log source once replaced by a link', async () => {
        await saveFolder('/var/log/nginx');
        const source = LogSourceRepository.create({ name: 's', pluginId: 'nginx', type: 'nginx', basePath: logs, filePatterns: ['*.log'] });
        rememberSourceTargets('nginx');
        assert.ok(readable(path.join(logs, 'access.log')));
        replaceByLink();
        assert.ok(!readable(path.join(logs, 'access.log')));
        LogSourceRepository.delete(source.id);
    });
});
