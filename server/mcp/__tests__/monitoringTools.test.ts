/**
 * Tests for the MCP tools made for dashboards: log_error_summary, log_machines, web_stats.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-monitoring-')));
process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.REMOTE_LOGS_DIR = path.join(dir, 'remote');

// Dynamic imports: connection.ts reads DATABASE_PATH at load time.
const { initializeDatabase, closeDatabase } = await import('../../database/connection.js');
const { getRemoteDatabase } = await import('../../database/remoteDatabase.js');
const { PluginConfigRepository } = await import('../../database/models/PluginConfig.js');
const { LogAnalyticsRollupService, aggregateEntries } = await import('../../services/logAnalyticsRollupService.js');
const { remoteAgents } = await import('../../services/remoteAgents.js');
const { errorSummary, listMachines, summarizeErrors, topPages, webStats } = await import('../tools/monitoringTools.js');

type Summary = Parameters<typeof summarizeErrors>[0];

const errorFile = (filePath: string, counts: object) => ({
    pluginId: 'apache', filePath, fileName: filePath, logType: 'error', errorCount: 1,
    uniqueErrorsBySeverity: { error: [{ message: 'secret text', level: 'error', count: 1 }], warn: [], info: [], debug: [] },
    topErrors: [{ message: 'secret text', level: 'error', count: 1 }],
    ...counts,
});

function seedToday(machineId: string, entries: { ip: string; url: string; status: number; size: number }[]): void {
    const service = new LogAnalyticsRollupService() as unknown as {
        upsert: (date: string, pluginId: string, agg: ReturnType<typeof aggregateEntries>, machineId: string) => void;
    };
    service.upsert(new Date().toISOString().slice(0, 10), 'apache', aggregateEntries(entries), machineId);
}

describe('MCP tools for dashboards', () => {
    before(() => {
        initializeDatabase();
    });
    after(() => {
        closeDatabase();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    describe('log_error_summary', () => {
        const summary = {
            files: [
                errorFile('/redirects.log', { count3xx: 900 }),
                errorFile('/warn.log', { countWarnTag: 50 }),
                errorFile('/down.log', { count5xx: 2, countErrorTag: 1, machine: 'web1' }),
            ],
            analysisErrors: [{ pluginId: 'apache', filePath: '/x', fileName: 'x', errorMessage: 'no' }],
            skippedLargeFiles: [],
        } as unknown as Summary;

        it('puts errors before warnings, leaves redirects out and names the machine', () => {
            const result = summarizeErrors(summary, 'here');
            assert.deepEqual(result.files.map(({ path: file, machine }) => [file, machine]), [['/down.log', 'web1'], ['/warn.log', 'here']]);
            assert.deepEqual([result.files[0].errors, result.files[0].status5xx], [1, 2]);
            assert.deepEqual([result.totalFiles, result.unreadableFiles, result.skippedLargeFiles], [2, 1, 0]);
        });

        it('never returns the text of an error', () => {
            assert.ok(!JSON.stringify(summarizeErrors(summary, 'here')).includes('secret text'));
        });

        it('applies the limit but tells how many files there are', () => {
            const result = summarizeErrors(summary, 'here', 1);
            assert.deepEqual([result.files.length, result.totalFiles], [1, 2]);
        });

        it('scans nothing when the error summary is off', async () => {
            assert.deepEqual(await errorSummary(), { enabled: false, files: [] });
        });
    });

    it('log_machines: this machine first, then the agents, without any secret', async () => {
        const { machineId, code } = remoteAgents.createEnrollCode('web1');
        remoteAgents.enroll(code);
        remoteAgents.noteVersion(machineId, '0.25.5');
        getRemoteDatabase().prepare('UPDATE machines SET last_seen_at = ? WHERE id = ?').run(Date.parse('2026-12-31T10:00:00Z') / 1000, machineId);

        const [local, agent, ...others] = await listMachines();
        assert.deepEqual([local.id, local.status, others.length], ['local', 'local', 0]);
        assert.deepEqual(agent, {
            id: machineId, name: 'web1', status: 'active', agentVersion: '0.25.5', lastSeenAt: '2026-12-31T10:00:00.000Z', services: [],
        });
    });

    describe('web_stats', () => {
        it('tells when no web plugin is enabled', async () => {
            const result = await webStats({});
            assert.equal(result.ok, false);
        });

        it('counts the 404 in the 4xx, keeps machines apart and refuses an unknown one', async () => {
            PluginConfigRepository.upsert({ pluginId: 'apache', enabled: true, settings: {} });
            const { machineId } = remoteAgents.createEnrollCode('web2');
            const hit = (url: string, status: number) => ({ ip: '192.0.2.1', url, status, size: 10 });
            seedToday('local', [hit('/a?token=1', 200), hit('/a?token=2', 404), hit('/b', 403), hit('/b', 502)]);
            seedToday(machineId, [hit('/c', 200)]);

            const local = await webStats({ pluginId: 'apache' });
            assert.ok(local.ok);
            assert.deepEqual(local.totals, { requests: 4, uniqueIps: 1, status4xx: 2, status404: 1, status5xx: 1, bytes: 40 });
            assert.deepEqual([local.byDay.length, local.byDay[0].status4xx, local.byDay[0].status5xx], [1, 2, 1]);
            assert.ok(!JSON.stringify(local).includes('token'));

            const remote = await webStats({ pluginId: 'apache', machineId });
            assert.ok(remote.ok);
            assert.deepEqual([remote.machine, remote.totals.requests], ['web2', 1]);
            assert.deepEqual(await webStats({ machineId: 'nope' }), { ok: false, error: 'Unknown machine: nope' });
        });

        it('adds up the pages that differ only by their query', () => {
            const item = (key: string, count: number) => ({ key, count, percent: 0 });
            assert.deepEqual(topPages([item('/b', 4), item('/a?x=1', 3), item('/a?x=2', 2), item('/c', 1)], 2), [{ url: '/a', count: 5 }, { url: '/b', count: 4 }]);
        });
    });
});
