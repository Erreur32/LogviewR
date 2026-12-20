/**
 * What reading raw logs may cost, whatever their size and number (another machine writes some of
 * them): memory per scan, one heavy scan at a time, and a few files at once for the searches.
 */

import { getHeapStatistics } from 'node:v8';
import { createError } from '../middleware/errorHandler.js';
import { logger } from '../utils/logger.js';

const MB = 1024 * 1024;
// Follows the memory Node may use: fixed values alone still filled a small one
const heap = getHeapStatistics().heap_size_limit;

export const SCAN_LIMITS = {
    /** Entries kept by one scan, and by the cache of the daily count */
    entries: Math.min(1_000_000, Math.floor(heap / 2048)),
    /** Characters of the lines these entries come from */
    chars: Math.min(256 * MB, Math.floor(heap / 16)),
    /** Read from the end of one file by the statistics */
    fileBytes: Math.min(64 * MB, Math.floor(heap / 16)),
    /** Read from the end of one file by a search */
    searchFileBytes: 16 * MB
};

export interface ScanRoom { entries: number; chars: number }

export const fullRoom = (): ScanRoom => ({ entries: SCAN_LIMITS.entries, chars: SCAN_LIMITS.chars });

/** Part of one file: what the smaller ones left is shared by those still to read */
export const shareOf = (room: ScanRoom, filesLeft: number): ScanRoom => ({
    entries: Math.ceil(room.entries / filesLeft),
    chars: Math.ceil(room.chars / filesLeft)
});

export const takeRoom = (room: ScanRoom, used: ScanRoom): void => {
    room.entries = Math.max(0, room.entries - used.entries);
    room.chars = Math.max(0, room.chars - used.chars);
};

const MAX_WAITING_SCANS = 12;
/** A scan stuck on a dead disk keeps its turn this long, not forever */
const TURN_MS = 5 * 60_000;

const scans = new Map<string, Promise<unknown>>();
let lastTurn: Promise<unknown> = Promise.resolve();

/** One scan at a time, and the same one for those who ask the same thing */
export function sharedScan<T>(what: object, scan: () => Promise<T>): Promise<T> {
    const key = JSON.stringify(what);
    const same = scans.get(key) as Promise<T> | undefined;
    if (same !== undefined) return same;
    if (scans.size >= MAX_WAITING_SCANS) return Promise.reject(createError('Too many statistics are being computed, try again in a moment', 503, 'TOO_MANY_SCANS'));
    const run = lastTurn.then(scan).finally(() => scans.delete(key));
    scans.set(key, run);
    let timer: NodeJS.Timeout | undefined;
    const given = lastTurn.then(() => new Promise<void>((resolve) => {
        timer = setTimeout(() => {
            logger.warn('LogAnalytics', 'A scan takes very long: the next one starts');
            resolve();
        }, TURN_MS);
        timer.unref();
    }));
    lastTurn = Promise.race([run.then(() => undefined, () => undefined), given]).finally(() => clearTimeout(timer));
    return run;
}

const MAX_SEARCH_READS = 4;
let searchReads = 0;
const waitingReads: (() => void)[] = [];

/** A few files at once over all the searches: each holds its last lines in memory */
export async function withSearchRead<T>(read: () => Promise<T>): Promise<T> {
    if (searchReads >= MAX_SEARCH_READS) await new Promise<void>((resolve) => waitingReads.push(resolve));
    else searchReads++;
    try {
        return await read();
    } finally {
        // The place goes straight to the next one
        const next = waitingReads.shift();
        if (next) next();
        else searchReads--;
    }
}
