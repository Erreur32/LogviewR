/**
 * Tests for the calendar source merge (rollup rows + raw log entries), pure functions only.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    listUtcDays,
    daysNeedingRawScan,
    mergeCalendarSources,
    buildHourlyGrids,
    utcHourCounts,
    type CalendarRollupRow
} from '../calendarSources.js';

const hours = (at: Record<number, number>) => Array.from({ length: 24 }, (_, h) => at[h] ?? 0);

const row = (date: string, pluginId: string, count: number, uniqueIps: number, hourCounts: number[] | null): CalendarRollupRow =>
    ({ date, pluginId, count, uniqueIps, hourCounts });

describe('listUtcDays', () => {
    it('lists every UTC day, both ends included', () => {
        assert.deepEqual(
            listUtcDays(new Date('2026-12-30T22:00:00Z'), new Date('2027-01-02T01:00:00Z')),
            ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']
        );
    });
});

describe('daysNeedingRawScan', () => {
    const days = ['2026-12-13', '2026-12-14', '2026-12-15'];

    it('reads complete rollup days from the database, a day without a row from the files', () => {
        const rows = [
            row('2026-12-13', 'apache', 5, 2, hours({ 1: 5 })),
            row('2026-12-14', 'apache', 3, 1, hours({ 2: 3 }))
        ];
        assert.deepEqual([...daysNeedingRawScan(days, ['apache'], rows, '2026-12-15')], ['2026-12-15']);
    });

    it('rereads today from the files only when asked (refresh button)', () => {
        const rows = days.map((d) => row(d, 'apache', 1, 1, hours({ 1: 1 })));
        assert.equal(daysNeedingRawScan(days, ['apache'], rows, '2026-12-15').size, 0);
        assert.deepEqual([...daysNeedingRawScan(days, ['apache'], rows, '2026-12-15', true)], ['2026-12-15']);
    });

    it('scans a day when one plugin has no row, or a row without hourly counts', () => {
        const rows = [
            row('2026-12-13', 'apache', 5, 2, hours({})),
            row('2026-12-13', 'npm', 5, 2, null),
            row('2026-12-14', 'apache', 3, 1, hours({}))
        ];
        assert.deepEqual(
            [...daysNeedingRawScan(days, ['apache', 'npm'], rows, '2026-12-15')].sort(),
            ['2026-12-13', '2026-12-14', '2026-12-15']
        );
    });

    it('treats "[]" (checked, logs gone) as complete', () => {
        const rows = [row('2026-12-13', 'apache', 7, 3, [])];
        assert.equal(daysNeedingRawScan(['2026-12-13'], ['apache'], rows, '2026-12-15').size, 0);
    });
});

describe('mergeCalendarSources', () => {
    const days = ['2026-12-14', '2026-12-15'];

    it('takes rollup days from the rows and raw days from the entries, never both', () => {
        const rows = [
            row('2026-12-14', 'apache', 10, 4, hours({ 8: 10 })),
            row('2026-12-15', 'apache', 99, 9, hours({ 9: 99 })) // stale row for a raw day: ignored
        ];
        const raw = [
            { timestamp: new Date('2026-12-15T10:15:00Z'), ip: '1.1.1.1' },
            { timestamp: new Date('2026-12-15T10:45:00Z'), ip: '1.1.1.1' },
            { timestamp: new Date('2026-12-14T08:00:00Z'), ip: '9.9.9.9' } // rollup day: ignored
        ];
        const res = mergeCalendarSources(days, new Set(['2026-12-15']), rows, raw);
        assert.deepEqual(res.buckets, [
            { label: '2026-12-14', count: 10, uniqueVisitors: 4 },
            { label: '2026-12-15', count: 2, uniqueVisitors: 1 }
        ]);
        const byHour = new Map(res.hourly.map((h) => [new Date(h.tsMs).toISOString(), h.count]));
        assert.equal(byHour.get('2026-12-14T08:00:00.000Z'), 10);
        assert.equal(byHour.get('2026-12-15T10:00:00.000Z'), 2);
        assert.equal(res.visitorsApproximate, false);
    });

    it('sums plugins on rollup days and flags the visitors as approximate', () => {
        const rows = [
            row('2026-12-14', 'apache', 10, 4, hours({ 8: 10 })),
            row('2026-12-14', 'npm', 5, 3, hours({ 8: 5 }))
        ];
        const res = mergeCalendarSources(days, new Set(['2026-12-15']), rows, []);
        assert.deepEqual(res.buckets[0], { label: '2026-12-14', count: 15, uniqueVisitors: 7 });
        assert.equal(res.hourly.find((h) => h.count > 0)?.count, 15);
        assert.equal(res.visitorsApproximate, true);
    });

    it('counts a row with no hourly data in the days, not in the grids', () => {
        const res = mergeCalendarSources(['2026-12-14'], new Set(), [row('2026-12-14', 'apache', 6, 2, [])], []);
        assert.equal(res.buckets[0].count, 6);
        assert.equal(res.hourly.length, 0);
    });
});

describe('buildHourlyGrids', () => {
    it('fills the window grid and the recent slices', () => {
        const now = Date.parse('2026-12-15T12:00:00Z');
        const recent = Date.parse('2026-12-15T11:00:00Z');
        const old = Date.parse('2026-11-01T11:00:00Z');
        const g = buildHourlyGrids([{ tsMs: recent, count: 3 }, { tsMs: old, count: 5 }], now);
        const sum = (m: number[][]) => m.flat().reduce((a, b) => a + b, 0);
        assert.equal(sum(g.hourDayGrid), 8);
        assert.equal(sum(g.live7dHourDayGrid), 3);
        assert.equal(g.live24hHourOfDay.reduce((a, b) => a + b, 0), 3);
        assert.equal(g.live24hDayOfWeek.reduce((a, b) => a + b, 0), 3);
    });
});

describe('utcHourCounts', () => {
    it('counts timestamps per UTC hour', () => {
        const h = utcHourCounts([new Date('2026-12-15T00:10:00Z'), new Date('2026-12-15T23:59:00Z'), new Date('2026-12-15T23:00:00Z')]);
        assert.equal(h.length, 24);
        assert.equal(h[0], 1);
        assert.equal(h[23], 2);
    });
});
