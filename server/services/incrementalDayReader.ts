/**
 * Incremental access-log reading for the daily rollup.
 *
 * The rollup recomputes "today" (and "yesterday" until it is final) every 15 minutes. Rereading
 * every active file each time cost about 1.4 s for NPM and 0.7 s for Apache per cycle. This
 * keeps, per day and per file, the entries already parsed and the byte offset reached:
 * - unchanged file (same inode and size): entries reused, nothing read;
 * - file that grew: only the bytes appended since the last offset are read and parsed;
 * - new, rotated (other inode) or truncated file: read again from the start (last
 *   FIRST_READ_MAX_BYTES at most);
 * - compressed files are never appended to: parsed once, reused while inode, size and mtime match.
 * Only complete lines are consumed; a line still being written is read on the next cycle.
 *
 * Other machines write some of these files: one day takes a bounded room, shared between its
 * files, and so does the cache. What did not fit is told (completeAfter), never counted as zero.
 */

import * as fs from 'node:fs/promises';
import { logger } from '../utils/logger.js';
import { readCompleteLines } from './logReaderService.js';
import { locateListedLog, LogPathDeniedError, type LocatedLog } from './logPathGuard.js';
import {
    isCompressedFile,
    latest,
    MAX_FILES_TOTAL,
    MTIME_MARGIN_MS,
    parseNewestLines,
    parsePlannedFile,
    planFilesToScan,
    tailCapForPeriod,
    type ParsedAccessEntry,
    type ParsedLines
} from './logAnalyticsService.js';
import { fullRoom, SCAN_LIMITS, shareOf, takeRoom, type ScanRoom } from './scanLimits.js';
import type { LogFileInfo } from '../plugins/base/LogSourcePluginInterface.js';

/** First read of a plain file: its last 32 MB at most (a day of a busy site fits easily). */
export const FIRST_READ_MAX_BYTES = Math.min(32 * 1024 * 1024, SCAN_LIMITS.fileBytes);
/** Longest url, user agent or referer kept in the cache (client-written fields). */
export const MAX_FIELD_CHARS = 512;

/**
 * Own copy of a field, at most MAX_FIELD_CHARS long. Parser captures and slice() can be views
 * of the whole log line in V8, so keeping them would keep every full line in memory.
 */
function clip(v: string | undefined): string | undefined {
    if (v === undefined) return undefined;
    const kept = v.length > MAX_FIELD_CHARS ? v.slice(0, MAX_FIELD_CHARS) : v;
    return Buffer.from(kept, 'utf8').toString('utf8');
}

interface CachedFile {
    machineId?: string;
    ino: number;
    size: number;
    mtimeMs: number;
    /** Byte offset after the last complete line consumed (plain files). */
    offset: number;
    entries: ParsedAccessEntry[];
    /** Characters of the lines these entries come from */
    chars: number;
    /** Older lines of the day were left out: complete only after this time */
    cutAt?: Date;
}

/** Only the fields the daily aggregate uses: keeps the per-day cache small. */
function compact({ entries, ...rest }: ParsedLines): ParsedLines {
    return {
        ...rest,
        entries: entries.map((e) => ({
            ip: clip(e.ip), status: e.status, size: e.size, url: clip(e.url),
            userAgent: clip(e.userAgent), referer: clip(e.referer), timestamp: e.timestamp
        }))
    };
}

/** What reading one file for one day needs */
interface DayFile {
    key: string;
    pluginId: string;
    file: LogFileInfo;
    located: LocatedLog;
    start: Date;
    end: Date;
    room: ScanRoom;
}

/** Name with the largest weight; the list is never empty */
const heaviestOf = <T>(weights: (readonly [T, number])[]): T => weights.reduce((a, b) => (b[1] > a[1] ? b : a), weights[0])[0];

export class IncrementalDayReader {
    private readonly cache = new Map<string, CachedFile>();
    private touched = new Set<string>();

    /** Start of a rollup cycle: entries not used again before endCycle() are dropped. */
    beginCycle(): void {
        this.touched = new Set();
    }

    /** End of a rollup cycle: drop days and files no longer read (past final days, removed files). */
    endCycle(): void {
        for (const key of this.cache.keys()) {
            if (!this.touched.has(key)) this.cache.delete(key);
        }
    }

    /** Entries kept across all cached (day, file) pairs. */
    get entryCount(): number {
        return this.used().entries;
    }

    /** Number of cached (day, file) pairs (tests and diagnostics). */
    get size(): number {
        return this.cache.size;
    }

    private used(machineId?: string): ScanRoom {
        const total: ScanRoom = { entries: 0, chars: 0 };
        for (const cached of this.cache.values()) {
            if (machineId !== undefined && cached.machineId !== machineId) continue;
            total.entries += cached.entries.length;
            total.chars += cached.chars;
        }
        return total;
    }

    /**
     * Keeps the cache within its room: the machine that fills it the most loses its largest files,
     * read again at the next cycle. The others keep theirs, so one machine cannot slow them down.
     */
    private makeRoom(): void {
        for (let used = this.used(); used.entries > SCAN_LIMITS.entries || used.chars > SCAN_LIMITS.chars; used = this.used()) {
            const weight = (kept: ScanRoom): number => Math.max(kept.entries / SCAN_LIMITS.entries, kept.chars / SCAN_LIMITS.chars);
            const weights = new Map<string | undefined, number>();
            for (const { machineId, entries, chars } of this.cache.values()) {
                weights.set(machineId, (weights.get(machineId) ?? 0) + weight({ entries: entries.length, chars }));
            }
            const heaviest = heaviestOf([...weights]);
            const ofMachine = [...this.cache]
                .filter(([, cached]) => cached.machineId === heaviest)
                .map(([name, cached]) => [name, weight({ entries: cached.entries.length, chars: cached.chars })] as const);
            this.cache.delete(heaviestOf(ofMachine));
        }
    }

    /**
     * Access entries of one plugin on one machine within [start, end), read incrementally. `label`
     * identifies the day. `completeAfter` is set when the logs of that day did not fit.
     */
    async collect(pluginId: string, start: Date, end: Date, label: string, machineId?: string): Promise<{ entries: ParsedAccessEntry[]; completeAfter?: Date }> {
        const planned = await planFilesToScan([pluginId], 'all', true, start.getTime() - MTIME_MARGIN_MS, machineId);
        planned.sort((a, b) => a.file.size - b.file.size);
        const files = planned.slice(0, MAX_FILES_TOTAL);
        const room = fullRoom();
        const all: ParsedAccessEntry[] = [];
        let completeAfter: Date | undefined;
        for (const [index, { file, readCompressed }] of files.entries()) {
            const key = `${label}\0${file.path}`;
            try {
                const located = locateListedLog(pluginId, file.path);
                if (!located) throw new LogPathDeniedError();
                const day: DayFile = { key, pluginId, file, located, start, end, room: shareOf(room, files.length - index) };
                // A received log is compressed under the same reference: the file on disk tells
                const read = isCompressedFile(located.path)
                    ? await this.readCompressed(day, readCompressed || located.machineId !== undefined)
                    : await this.readPlain(day);
                if (!read) continue;
                read.machineId = machineId;
                this.touched.add(key);
                for (const e of read.entries) all.push(e);
                takeRoom(room, { entries: read.entries.length, chars: read.chars });
                completeAfter = latest(completeAfter, read.cutAt);
                this.cache.set(key, read);
                this.makeRoom();
            } catch (err) {
                this.cache.delete(key);
                logger.warn('LogAnalyticsRollup', `Failed to read ${file.path}:`, err);
            }
        }
        if (completeAfter) logger.warn('LogAnalyticsRollup', `Logs of ${pluginId} on ${label} too large: counted from ${completeAfter.toISOString()} only`);
        return { entries: all, completeAfter };
    }

    private async readPlain({ key, pluginId, file, located, start, end, room }: DayFile): Promise<CachedFile> {
        const st = await fs.stat(located.path);
        const cached = this.cache.get(key);
        const isKnown = cached !== undefined && cached.ino === st.ino && st.size >= cached.offset;
        if (isKnown && st.size === cached.offset) return cached;
        // New, rotated (other inode) or truncated: read from the start. A read larger than the limit
        // keeps only the newest bytes.
        const wanted = isKnown ? cached.offset : 0;
        const from = Math.max(wanted, st.size - FIRST_READ_MAX_BYTES);
        const { lines, end: offset } = await readCompleteLines(located.path, from, st.size, from > wanted, located.isAllowedPath);
        const read = compact(await parseNewestLines(pluginId, file, lines, { from: start, to: end }, room, from > wanted));
        const fresh: CachedFile = { ino: st.ino, size: st.size, mtimeMs: st.mtimeMs, offset, ...read };
        // Nothing left out since the last read: what was kept before still counts, within the room
        if (isKnown) this.prepend(cached, fresh, room);
        return fresh;
    }

    /** Puts the entries kept before in front of the new ones, as many as the room allows (newest first) */
    private prepend(before: CachedFile, fresh: CachedFile, room: ScanRoom): void {
        const perEntry = before.entries.length > 0 ? before.chars / before.entries.length : 0;
        const byChars = perEntry > 0 ? Math.floor((room.chars - fresh.chars) / perEntry) : before.entries.length;
        const kept = Math.max(0, Math.min(before.entries.length, room.entries - fresh.entries.length, byChars));
        if (kept < before.entries.length) {
            const dropped = before.entries[before.entries.length - kept - 1].timestamp;
            fresh.cutAt = latest(fresh.cutAt, new Date(dropped ?? Date.now()));
        }
        fresh.cutAt = latest(fresh.cutAt, before.cutAt);
        fresh.entries = before.entries.slice(before.entries.length - kept).concat(fresh.entries);
        fresh.chars += Math.round(kept * perEntry);
    }

    private async readCompressed({ key, pluginId, file, located, start, end, room }: DayFile, readCompressed: boolean): Promise<CachedFile | null> {
        if (!readCompressed) return null;
        const st = await fs.stat(located.path);
        const cached = this.cache.get(key);
        if (cached && cached.ino === st.ino && cached.size === st.size && cached.mtimeMs === st.mtimeMs) return cached;
        const read = compact(await parsePlannedFile(pluginId, file, true, tailCapForPeriod(start, end), start, end, room));
        return { ino: st.ino, size: st.size, mtimeMs: st.mtimeMs, offset: st.size, ...read };
    }
}
