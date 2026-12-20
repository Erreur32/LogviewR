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
 */

import * as fs from 'node:fs/promises';
import { logger } from '../utils/logger.js';
import { readCompleteLines } from './logReaderService.js';
import { locateListedLog, LogPathDeniedError, type LocatedLog } from './logPathGuard.js';
import {
    accessEntriesFromLines,
    fileHostFor,
    isCompressedFile,
    MAX_FILES_TOTAL,
    MTIME_MARGIN_MS,
    parsePlannedFile,
    planFilesToScan,
    tailCapForPeriod,
    type ParsedAccessEntry
} from './logAnalyticsService.js';
import type { LogFileInfo } from '../plugins/base/LogSourcePluginInterface.js';

/** First read of a plain file: its last 32 MB at most (a day of a busy site fits easily). */
export const FIRST_READ_MAX_BYTES = 32 * 1024 * 1024;
/** Entries kept per (day, file): beyond it the oldest go, so the cache cannot grow without bound. */
export const MAX_ENTRIES_PER_DAY_FILE = 200_000;
/** Longest url, user agent or referer kept in the cache (client-written fields). */
export const MAX_FIELD_CHARS = 512;

/** Entries kept across every (day, file) of the cache; beyond it each file keeps its newest share. */
export const MAX_CACHED_ENTRIES_TOTAL = 1_000_000;

/**
 * Own copy of a field, at most MAX_FIELD_CHARS long. Parser captures and slice() can be views
 * of the whole log line in V8, so keeping them would keep every full line in memory.
 */
function clip(v: string | undefined): string | undefined {
    if (v === undefined) return undefined;
    const kept = v.length > MAX_FIELD_CHARS ? v.slice(0, MAX_FIELD_CHARS) : v;
    return Buffer.from(kept, 'utf8').toString('utf8');
}

/** Keep only the newest MAX_ENTRIES_PER_DAY_FILE entries. */
function capEntries(entries: ParsedAccessEntry[]): ParsedAccessEntry[] {
    return entries.length > MAX_ENTRIES_PER_DAY_FILE ? entries.slice(-MAX_ENTRIES_PER_DAY_FILE) : entries;
}

interface CachedFile {
    ino: number;
    size: number;
    mtimeMs: number;
    /** Byte offset after the last complete line consumed (plain files). */
    offset: number;
    entries: ParsedAccessEntry[];
}

/** Only the fields the daily aggregate uses: keeps the per-day cache small. */
function compact(entries: ParsedAccessEntry[]): ParsedAccessEntry[] {
    return entries.map((e) => ({
        ip: clip(e.ip), status: e.status, size: e.size, url: clip(e.url),
        userAgent: clip(e.userAgent), referer: clip(e.referer), timestamp: e.timestamp
    }));
}

async function parseLines(pluginId: string, file: LogFileInfo, lines: string[], start: Date, end: Date): Promise<ParsedAccessEntry[]> {
    const fileHost = await fileHostFor(pluginId, file);
    return compact(accessEntriesFromLines(pluginId, file, lines, fileHost, start, end));
}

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
        const total = this.entryCount;
        if (total <= MAX_CACHED_ENTRIES_TOTAL) return;
        const ratio = MAX_CACHED_ENTRIES_TOTAL / total;
        for (const cached of this.cache.values()) {
            const keep = Math.floor(cached.entries.length * ratio);
            // slice(-0) would keep everything
            cached.entries = keep > 0 ? cached.entries.slice(-keep) : [];
        }
        logger.warn('LogAnalyticsRollup', `Rollup cache over ${MAX_CACHED_ENTRIES_TOTAL} entries (${total}): oldest entries of each file dropped`);
    }

    /** Entries kept across all cached (day, file) pairs (tests and diagnostics). */
    get entryCount(): number {
        let total = 0;
        for (const cached of this.cache.values()) total += cached.entries.length;
        return total;
    }

    /** Number of cached (day, file) pairs (tests and diagnostics). */
    get size(): number {
        return this.cache.size;
    }

    /** Access entries of one plugin on one machine within [start, end), read incrementally. `label` identifies the day. */
    async collect(pluginId: string, start: Date, end: Date, label: string, machineId?: string): Promise<ParsedAccessEntry[]> {
        const planned = await planFilesToScan([pluginId], 'all', true, start.getTime() - MTIME_MARGIN_MS, machineId);
        planned.sort((a, b) => a.file.size - b.file.size);
        const all: ParsedAccessEntry[] = [];
        for (const { file, readCompressed } of planned.slice(0, MAX_FILES_TOTAL)) {
            const key = `${label}\0${file.path}`;
            try {
                const located = locateListedLog(pluginId, file.path);
                if (!located) throw new LogPathDeniedError();
                // A received log is compressed under the same reference: the file on disk tells
                const cached = isCompressedFile(located.path)
                    ? await this.readCompressed(key, pluginId, file, located, readCompressed || located.machineId !== undefined, start, end)
                    : await this.readPlain(key, pluginId, file, located, start, end);
                if (!cached) continue;
                this.touched.add(key);
                for (const e of cached.entries) all.push(e);
            } catch (err) {
                this.cache.delete(key);
                logger.warn('LogAnalyticsRollup', `Failed to read ${file.path}:`, err);
            }
        }
        return all;
    }

    private async readPlain(key: string, pluginId: string, file: LogFileInfo, located: LocatedLog, start: Date, end: Date): Promise<CachedFile> {
        const st = await fs.stat(located.path);
        const cached = this.cache.get(key);
        if (cached && cached.ino === st.ino && st.size >= cached.offset) {
            if (st.size > cached.offset) {
                // A burst larger than a first read keeps only its newest bytes, like a first read
                const from = Math.max(cached.offset, st.size - FIRST_READ_MAX_BYTES);
                const { lines, end: offset } = await readCompleteLines(located.path, from, st.size, from > cached.offset, located.isAllowedPath);
                for (const e of await parseLines(pluginId, file, lines, start, end)) cached.entries.push(e);
                cached.entries = capEntries(cached.entries);
                cached.offset = offset;
            }
            cached.size = st.size;
            cached.mtimeMs = st.mtimeMs;
            return cached;
        }
        // New, rotated (other inode) or truncated: read from the start, or its last FIRST_READ_MAX_BYTES
        const from = Math.max(0, st.size - FIRST_READ_MAX_BYTES);
        const { lines, end: offset } = await readCompleteLines(located.path, from, st.size, from > 0, located.isAllowedPath);
        const fresh: CachedFile = {
            ino: st.ino, size: st.size, mtimeMs: st.mtimeMs, offset,
            entries: capEntries(await parseLines(pluginId, file, lines, start, end))
        };
        this.cache.set(key, fresh);
        return fresh;
    }

    private async readCompressed(
        key: string,
        pluginId: string,
        file: LogFileInfo,
        located: LocatedLog,
        readCompressed: boolean,
        start: Date,
        end: Date
    ): Promise<CachedFile | null> {
        if (!readCompressed) return null;
        const st = await fs.stat(located.path);
        const cached = this.cache.get(key);
        if (cached && cached.ino === st.ino && cached.size === st.size && cached.mtimeMs === st.mtimeMs) return cached;
        const entries = await parsePlannedFile(pluginId, file, true, tailCapForPeriod(start, end), start, end);
        const fresh: CachedFile = { ino: st.ino, size: st.size, mtimeMs: st.mtimeMs, offset: st.size, entries: compact(entries) };
        this.cache.set(key, fresh);
        return fresh;
    }
}
