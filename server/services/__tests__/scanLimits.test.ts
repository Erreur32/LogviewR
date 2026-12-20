/**
 * Memory used by the statistics (full audit of v0.24.0): bounded whatever the logs received, shared
 * between machines, and what did not fit is told instead of being stored as a complete count.
 */

import { describe, it, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-limits-')));
process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.REMOTE_LOGS_DIR = path.join(dir, 'remote');

// Dynamic imports: connection.ts reads DATABASE_PATH at load time.
const { initializeDatabase, closeDatabase, getDatabase } = await import('../../database/connection.js');
const { PluginConfigRepository } = await import('../../database/models/PluginConfig.js');
const { pluginManager } = await import('../pluginManager.js');
const { remoteLogStore } = await import('../remoteLogStore.js');
const { SCAN_LIMITS, sharedScan, withSearchRead } = await import('../scanLimits.js');
const { IncrementalDayReader } = await import('../incrementalDayReader.js');
const { collectParsedEntries, getAllAnalyticsWithMeta } = await import('../logAnalyticsService.js');
const { getCalendarAnalytics } = await import('../logAnalyticsCalendarService.js');
const { getHybridAnalytics } = await import('../logAnalyticsHybridService.js');
const { LogAnalyticsRollupService } = await import('../logAnalyticsRollupService.js');

const DAY_MS = 24 * 60 * 60_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const defaults = { ...SCAN_LIMITS };
const midnight = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
const dayStart = (daysAgo: number) => new Date(midnight.getTime() - daysAgo * DAY_MS);
const label = (date: Date) => date.toISOString().slice(0, 10);

/** `count` lines, one second apart from the start of the day */
function lines(start: Date, count: number, first = 0): string {
    return Array.from({ length: count }, (_, i) => {
        const at = new Date(start.getTime() + ((first + i) % 86_400) * 1000);
        return `192.0.2.1 - - [${label(at).slice(8)}/${MONTHS[at.getUTCMonth()]}/${at.getUTCFullYear()}:${at.toISOString().slice(11, 19)} +0000] "GET /p${first + i} HTTP/1.1" 200 5 "-" "agent"\n`;
    }).join('');
}

let machines = 0;
/** A machine with logs of one day: lines per log */
function machineWith(counts: number[], start: Date) {
    const { id } = remoteLogStore.createMachine(`machine-${++machines}`);
    const streams = counts.map((count, i) => {
        const { id: stream } = remoteLogStore.createStream({ machineId: id, pluginId: 'apache', logType: 'access', originPath: `/var/log/apache2/site${i}_access.log` });
        remoteLogStore.append(stream, label(start), Buffer.from(lines(start, count)));
        return stream;
    });
    return { id, streams };
}

describe('memory of the statistics', () => {
    before(async () => {
        initializeDatabase();
        fs.mkdirSync(path.join(dir, 'apache'));
        PluginConfigRepository.upsert({ pluginId: 'apache', enabled: true, settings: { basePath: path.join(dir, 'apache') } });
        await pluginManager.initializeAllPlugins();
    });
    beforeEach(() => Object.assign(SCAN_LIMITS, defaults));
    after(() => {
        closeDatabase();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const start = dayStart(1);
    const collect = (reader: InstanceType<typeof IncrementalDayReader>, machineId: string) => reader.collect('apache', start, midnight, label(start), machineId);
    const read = (machineId: string, from = start, to = midnight) => collectParsedEntries(['apache'], from, to, { machineId });

    it('counts everything when it fits, a file of 130,000 lines included', async () => {
        const { id } = machineWith([130_000, 10], start);
        const { entries, completeAfter } = await read(id);
        assert.deepEqual([entries.length, completeAfter], [130_010, undefined]);
        const daily = await collect(new IncrementalDayReader(), id);
        assert.deepEqual([daily.entries.length, daily.completeAfter], [130_010, undefined]);
    });

    it('shares its room: small logs stay whole, the largest keep their newest lines', async () => {
        SCAN_LIMITS.entries = 1000;
        const { id } = machineWith([100, 5000, 5000], start);
        for (const { entries, completeAfter } of [await read(id), await collect(new IncrementalDayReader(), id)]) {
            assert.equal(entries.length, 1000);
            assert.ok(completeAfter && completeAfter > start);
            assert.equal(entries.filter((entry) => Number(entry.url?.slice(2)) < 100).length, 100);
            assert.ok(entries.filter((entry) => entry.url === '/p4999').length === 2);
        }
    });

    it('stops on the size of the lines too', async () => {
        SCAN_LIMITS.chars = 50_000;
        const { id } = machineWith([5000], start);
        const { entries, completeAfter } = await read(id);
        assert.ok(entries.length > 300 && entries.length < 700, String(entries.length));
        assert.ok(completeAfter);
    });

    it('does not call partial a file whose lines left out are older than the period', async () => {
        // 50,000 lines read at most for an hour: the file holds 80,000, the hour is in its end
        const { id } = machineWith([80_000], start);
        const from = new Date(start.getTime() + 20 * 60 * 60_000);
        const { entries, completeAfter } = await read(id, from, new Date(from.getTime() + 60 * 60_000));
        assert.deepEqual([entries.length, completeAfter], [3600, undefined]);
    });

    it('goes on past a long connection, dated from its start', async () => {
        const { id, streams } = machineWith([50], start);
        remoteLogStore.append(streams[0], label(start), Buffer.from(lines(dayStart(2), 1) + lines(start, 10, 100)));
        assert.equal((await read(id)).entries.length, 60);
    });

    it('counts appended lines once, over several cycles, even out of the cache', async () => {
        const { id, streams } = machineWith([50, 80], start);
        const reader = new IncrementalDayReader();
        const cycle = async () => {
            reader.beginCycle();
            const { entries } = await collect(reader, id);
            reader.endCycle();
            return [entries.length, new Set(entries.map((entry) => `${entry.url}`)).size];
        };
        assert.deepEqual(await cycle(), [130, 80]);
        remoteLogStore.append(streams[0], label(start), Buffer.from(lines(start, 20, 1000)));
        assert.deepEqual(await cycle(), [150, 100]);
        SCAN_LIMITS.entries = 160;
        remoteLogStore.append(streams[0], label(start), Buffer.from(lines(start, 5, 2000)));
        assert.deepEqual(await cycle(), [155, 105]);
        assert.deepEqual(await cycle(), [155, 105]);
    });

    it('never lets a large machine take the place of the others', async () => {
        SCAN_LIMITS.entries = 1000;
        const large = machineWith([3000, 3000, 3000], start);
        const normal = machineWith([200, 100], start);
        const reader = new IncrementalDayReader();
        for (let i = 0; i < 2; i++) {
            reader.beginCycle();
            assert.ok((await collect(reader, large.id)).completeAfter);
            const { entries, completeAfter } = await collect(reader, normal.id);
            assert.deepEqual([entries.length, completeAfter], [300, undefined]);
            reader.endCycle();
            assert.ok(reader.entryCount <= 1000);
        }
    });

    it('marks a day too large as partial, and keeps the better count it had', async () => {
        const service = new LogAnalyticsRollupService();
        const { id } = machineWith([3000], start);
        const day = () => LogAnalyticsRollupService.getDailyStats('apache', label(start), label(start), id)[0];
        await service.sync();
        assert.deepEqual([day().count, day().partial], [3000, false]);
        // Read again from nothing, with less room: as after a restart
        getDatabase().prepare('UPDATE log_daily_stats SET updated_at = 0 WHERE machine_id = ?').run(id);
        SCAN_LIMITS.entries = 500;
        await new LogAnalyticsRollupService().sync();
        assert.deepEqual([day().count, day().partial], [3000, true]);
        const { partial, overview } = await getHybridAnalytics('apache', start, start, { machineId: id });
        assert.deepEqual([partial, overview.totalRequests], [true, 3000]);
    });

    it('never stores as complete the older days a calendar scan did not reach', async () => {
        const { id, streams } = machineWith([400], dayStart(3));
        remoteLogStore.append(streams[0], label(dayStart(2)), Buffer.from(lines(dayStart(2), 400)));
        SCAN_LIMITS.entries = 300;
        const { partial } = await getCalendarAnalytics('apache', 7, false, id);
        assert.equal(partial, true);
        const rows = LogAnalyticsRollupService.getDailyStats('apache', label(dayStart(3)), label(dayStart(2)), id);
        assert.deepEqual(rows.map((row) => row.partial), [true, true]);
        // Still told once everything comes from the database
        assert.equal((await getCalendarAnalytics('apache', 7, false, id)).partial, true);
    });

    it('answers the same question with one scan, and tells a partial result', async () => {
        const { id } = machineWith([600], start);
        SCAN_LIMITS.entries = 100;
        const ask = () => getAllAnalyticsWithMeta({ pluginId: 'apache', machineId: id, fromDate: start, toDate: midnight, force: true });
        const [a, b] = await Promise.all([ask(), ask()]);
        assert.equal(a.result, b.result);
        assert.deepEqual([a.result.partial, a.result.overview.totalRequests], [true, 100]);
    });
});

describe('turns', () => {
    it('runs one scan at a time, refuses too many, and goes on after a failure', async () => {
        let running = 0;
        let most = 0;
        const scan = async () => {
            most = Math.max(most, ++running);
            await new Promise((resolve) => setImmediate(resolve));
            running--;
            return 'done';
        };
        const failed = sharedScan({ test: 'fails' }, () => Promise.reject(new Error('dead disk')));
        const others = Array.from({ length: 11 }, (_, i) => sharedScan({ test: i }, scan));
        await assert.rejects(sharedScan({ test: 'one more' }, scan), { code: 'TOO_MANY_SCANS' });
        assert.equal(sharedScan({ test: 3 }, scan), others[3]);
        await assert.rejects(failed, /dead disk/);
        assert.deepEqual(new Set(await Promise.all(others)), new Set(['done']));
        assert.equal(most, 1);
        assert.equal(await sharedScan({ test: 'later' }, scan), 'done');
    });

    it('reads four files at once for all the searches', async () => {
        let reading = 0;
        let most = 0;
        await Promise.all(Array.from({ length: 20 }, (_, i) => withSearchRead(async () => {
            most = Math.max(most, ++reading);
            await new Promise((resolve) => setImmediate(resolve));
            reading--;
            if (i === 2) throw new Error('unreadable');
        }).catch(() => undefined)));
        assert.deepEqual([most, reading], [4, 0]);
        assert.equal(await withSearchRead(async () => 'free'), 'free');
    });
});
