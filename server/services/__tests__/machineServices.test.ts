/**
 * Services of each machine: what a stopped service left behind does not count.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-services-')));
process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.REMOTE_LOGS_DIR = path.join(dir, 'remote');

// Dynamic imports: connection.ts reads DATABASE_PATH at load time.
const { initializeDatabase, closeDatabase } = await import('../../database/connection.js');
const { PluginConfigRepository } = await import('../../database/models/PluginConfig.js');
const { pluginManager } = await import('../pluginManager.js');
const { remoteLogStore } = await import('../remoteLogStore.js');
const { hasRecentLog, servicesByMachine } = await import('../machineServices.js');

const DAY_MS = 24 * 60 * 60_000;

describe('services of each machine', () => {
    before(async () => {
        initializeDatabase();
        for (const id of ['apache', 'npm', 'nginx']) {
            fs.mkdirSync(path.join(dir, id));
            PluginConfigRepository.upsert({ pluginId: id, enabled: true, settings: { basePath: path.join(dir, id) } });
        }
        await pluginManager.initializeAllPlugins();
    });
    after(() => {
        closeDatabase();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('counts a log only when it has lines and changed lately', () => {
        const now = Date.now();
        const log = (size: number, days: number) => [{ size, modified: new Date(now - days * DAY_MS) }];
        assert.deepEqual([log(10, 1), log(10, 29), log(10, 31), log(0, 1), []].map((files) => hasRecentLog(files, now)), [true, true, false, false, false]);
    });

    it('leaves out a service stopped long ago, and keeps each machine apart', async () => {
        const old = path.join(dir, 'apache', 'access.log');
        fs.writeFileSync(old, 'x\n');
        fs.utimesSync(old, new Date(), new Date(Date.now() - 300 * DAY_MS));
        fs.writeFileSync(path.join(dir, 'nginx', 'access.log'), 'x\n');
        const { id } = remoteLogStore.createMachine('tower');
        const stream = remoteLogStore.createStream({ machineId: id, pluginId: 'apache', logType: 'access', originPath: '/var/log/apache2/access.log' });
        remoteLogStore.append(stream.id, '2026-12-19', Buffer.from('x\n'));

        const services = await servicesByMachine();
        const web = (machine: string) => services[machine].filter((plugin) => plugin !== 'host-system');
        assert.deepEqual([web('local'), web(id)], [['nginx'], ['apache']]);
    });
});
