/**
 * Which files a statistics scan reads when a machine has more access logs than the cap:
 * every site keeps its newest file first, and the files left out make the result partial.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';

// Dynamic import: logAnalyticsService imports connection.ts, which reads DATABASE_PATH once
const { selectFilesRoundRobin, MAX_FILES_TOTAL } = await import('../logAnalyticsService.js');

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 21, 12);

/** Suffix of the i-th file of a site: '' (current), '.1', then '.2.gz', '.3.gz'... */
function rotationSuffix(i: number): string {
    if (i === 0) return '';
    return i === 1 ? '.1' : `.${i}.gz`;
}

/** One site with its current file and `rotations` older ones (.1, .2.gz, ...) */
function site(name: string, rotations: number): { path: string; size: number; modified: Date }[] {
    return Array.from({ length: rotations + 1 }, (_, i) => ({
        path: `/logs/${name}_access.log${rotationSuffix(i)}`,
        size: 1000,
        modified: new Date(now - i * DAY)
    }));
}

describe('selectFilesRoundRobin', () => {
    it('reads every file when they fit, and the result is complete', () => {
        const files = [...site('a', 3), ...site('b', 2)];
        const { selected, completeAfter } = selectFilesRoundRobin(files, 10);
        assert.equal(selected.length, 7);
        assert.equal(completeAfter, undefined);
    });

    it('keeps the current file of every site before any rotation', () => {
        const files = Array.from({ length: 120 }, (_, i) => site(`host${i}`, 4)).flat();
        const { selected } = selectFilesRoundRobin(files, 150);
        const current = selected.filter((f) => f.path.endsWith('_access.log'));
        assert.equal(current.length, 120);
    });

    it('marks the result partial from the newest file left out', () => {
        const files = [...site('a', 3), ...site('b', 3)];
        const { selected, completeAfter } = selectFilesRoundRobin(files, 4);
        assert.equal(selected.length, 4);
        // Rounds 0 and 1 are read; the newest left out are the .2.gz of both sites, two days old
        assert.deepEqual(completeAfter, new Date(now - 2 * DAY));
    });

    it('marks the result partial up to now when a current file is left out', () => {
        const files = Array.from({ length: 5 }, (_, i) => site(`host${i}`, 0)).flat();
        const { completeAfter } = selectFilesRoundRobin(files, 3);
        assert.deepEqual(completeAfter, new Date(now));
    });

    it('allows far more than 100 files: memory is bounded by the scan room, not the count', () => {
        assert.ok(MAX_FILES_TOTAL >= 500);
    });
});
