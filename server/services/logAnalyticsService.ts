/**
 * Log Analytics Service
 *
 * Aggregates parsed access logs for the LogAnalytics page statistics.
 * Supports: overview (KPI), timeseries (requests over time), top metrics (URLs, IPs, status, UA, referrers).
 */

import * as path from 'node:path';
import { pluginManager } from './pluginManager.js';
import { logParserService } from './logParserService.js';
import { logReaderService } from './logReaderService.js';
import { fullRoom, SCAN_LIMITS, sharedScan, shareOf, takeRoom, type ScanRoom } from './scanLimits.js';
import { locateListedLog, LogPathDeniedError } from './logPathGuard.js';
import { LOCAL_MACHINE_ID, remoteLogStore, senderOf } from './remoteLogStore.js';
import { PluginConfigRepository } from '../database/models/PluginConfig.js';
import { getConfiguredBasePath } from './logFileListService.js';
import type { LogSourcePlugin, LogFileInfo } from '../plugins/base/LogSourcePluginInterface.js';
import { logger } from '../utils/logger.js';
import { apacheVhostsByLogFile } from './apacheVhosts.js';
import { extractVhostFromLogPath, baseLogName } from './logFileDomain.js';

/** Web access log plugins only (NPM, Apache). Nginx excluded for now - focus on NPM first. */
export const LOG_SOURCE_PLUGINS = ['npm', 'apache'] as const;
// Files read by one statistics scan, shared between the plugins. Memory is bounded by the scan
// room (scanLimits.ts), so this only bounds the time; round-robin selection (selectFilesRoundRobin)
// shares it across sites, and the files left out make the result partial.
export const MAX_FILES_TOTAL = 500;
export const MTIME_MARGIN_MS = 60 * 60_000;

/** Lines read from the end of each file, scaled to the period. scanLimits.ts bounds the memory. */
export function tailCapForPeriod(dateFrom?: Date, dateTo?: Date): number {
    if (!dateFrom) return 10_000;
    const spanHours = ((dateTo?.getTime() ?? Date.now()) - dateFrom.getTime()) / 3_600_000;
    return Math.min(spanHours <= 2 ? 50_000 : 500_000, SCAN_LIMITS.entries);
}

/**
 * Long windows (>24h) typically need rotated .gz files to reach enough calendar days.
 * Still gated by the plugin's own `readCompressed` setting — this only auto-enables the request.
 */
function shouldAutoIncludeCompressed(dateFrom?: Date, dateTo?: Date): boolean {
    if (!dateFrom) return false;
    const spanHours = ((dateTo?.getTime() ?? Date.now()) - dateFrom.getTime()) / 3_600_000;
    return spanHours > 26;
}

export interface AnalyticsOverview {
    totalRequests: number;
    uniqueIps: number;
    status4xx: number;
    status5xx: number;
    totalBytes: number;
    filesAnalyzed: number;
    dateFrom?: string;
    dateTo?: string;
    /** Valid requests (2xx). */
    validRequests?: number;
    /** Failed requests (4xx + 5xx). */
    failedRequests?: number;
    /** Not found (404). */
    notFound?: number;
    /** Static file requests (js, css, images, etc.). */
    staticFiles?: number;
}

export interface AnalyticsDistribution {
    key: string;
    count: number;
    percent: number;
}

/** Distribution item with unique visitors for dual bar charts (hits + visitors). */
export interface AnalyticsDistributionWithVisitors extends AnalyticsDistribution {
    uniqueVisitors: number;
}

export interface AnalyticsStatusGroups {
    s2xx: number;
    s3xx: number;
    s4xx: number;
    s5xx: number;
}

export interface AnalyticsTimeseriesBucket {
    label: string;
    count: number;
    /** Unique visitors (unique IPs) per bucket for dual-line charts. */
    uniqueVisitors?: number;
    /** HTTP status code group counts per bucket. */
    statusGroups?: AnalyticsStatusGroups;
    /** Total bytes transferred in this bucket. */
    totalBytes?: number;
}

export interface AnalyticsTopItem {
    key: string;
    count: number;
    percent?: number;
}

/** Top item with unique visitors for dual bar charts. */
export interface AnalyticsTopItemWithVisitors extends AnalyticsTopItem {
    uniqueVisitors: number;
}

/**
 * Where a URL was requested: the domain and log file that saw it most, and how many distinct
 * domains / files saw it (count > 1 = also requested elsewhere). host is empty when the log
 * format has no virtual host field.
 */
export interface AnalyticsUrlOrigin {
    host?: string;
    hostCount?: number;
    file?: string;
    fileCount?: number;
}

/** Top 404 URL with where it was requested. */
export interface AnalyticsTopUrlOriginItem extends AnalyticsTopItemWithVisitors, AnalyticsUrlOrigin {}

/** Extended URL item for Requested Files panel (hits, visitors, tx amount, method, protocol, origin). */
export interface AnalyticsTopUrlItem extends AnalyticsTopItemWithVisitors, AnalyticsUrlOrigin {
    txAmount?: number;
    method?: string;
    protocol?: string;
}

/** Status by host/domain for detailed HTTP codes panel. */
export interface AnalyticsStatusByHostItem {
    host: string;
    status: string;
    count: number;
    uniqueVisitors: number;
}

export interface ParsedAccessEntry {
    ip?: string;
    status?: number;
    size?: number;
    url?: string;
    userAgent?: string;
    referer?: string;
    method?: string;
    host?: string;
    protocol?: string;
    timestamp?: Date | string;
    responseTime?: number;
    /** Log file the line was read from (same string for every line of a file). */
    file?: string;
}

function isLogSourcePlugin(plugin: unknown): plugin is LogSourcePlugin {
    return (
        typeof plugin === 'object' &&
        plugin !== null &&
        typeof (plugin as LogSourcePlugin).scanLogFiles === 'function' &&
        typeof (plugin as LogSourcePlugin).parseLogLine === 'function'
    );
}

export function isCompressedFile(path: string): boolean {
    return /\.(gz|bz2|xz)$/i.test(path);
}

/** Strip rotation suffixes (.N, .gz/.bz2/.xz, or both) so a file groups with its own rotation history. */
function rotationFamilyKey(filePath: string): string {
    return filePath.replace(/\.\d+(\.(?:gz|bz2|xz))?$/i, '').replace(/\.(?:gz|bz2|xz)$/i, '');
}

type ScannableFile = Pick<LogFileInfo, 'path' | 'originPath' | 'modified'>;

const modifiedMs = (f: ScannableFile): number => (f.modified instanceof Date ? f.modified.getTime() : 0);

/** Groups files by rotation family and sorts each family newest-first. */
function groupFilesByFamily<F extends ScannableFile>(files: F[]): F[][] {
    const families = new Map<string, F[]>();
    for (const f of files) {
        const key = rotationFamilyKey(f.originPath ?? f.path);
        const arr = families.get(key);
        if (arr) arr.push(f); else families.set(key, [f]);
    }
    for (const arr of families.values()) {
        arr.sort((a, b) => modifiedMs(b) - modifiedMs(a));
    }
    return Array.from(families.values());
}

/**
 * Select up to `limit` files, favoring breadth across distinct log "families" (e.g. one
 * access.log per vhost) over depth in a single family. A flat most-recent-first sort would
 * let a handful of frequently-touched files (e.g. every vhost's *current* access.log, all
 * modified "today") crowd out every family's older rotations, capping effective history at
 * ~1 day on multi-vhost installs regardless of the requested date range or readCompressed
 * setting. Round-robining each family's own rotations (newest first) guarantees every family
 * gets a fair share of the cap instead of all-or-nothing.
 * `completeAfter`: last modification of the newest file left out. Its lines are missing up to
 * then, so the counts are only complete after it.
 */
export function selectFilesRoundRobin<F extends ScannableFile>(files: F[], limit: number): { selected: F[]; completeAfter?: Date } {
    const familyArrays = groupFilesByFamily(files);
    const maxRounds = Math.max(0, ...familyArrays.map((arr) => arr.length));
    const selected: F[] = [];
    for (let round = 0; round < maxRounds && selected.length < limit; round++) {
        for (const arr of familyArrays) {
            if (round >= arr.length) continue;
            selected.push(arr[round]);
            if (selected.length >= limit) break;
        }
    }
    if (selected.length === files.length) return { selected };
    const kept = new Set<F>(selected);
    const newestLeftOut = Math.max(...files.filter((f) => !kept.has(f)).map(modifiedMs));
    return { selected, completeAfter: new Date(newestLeftOut) };
}

function hasAccessFields(entry: ParsedAccessEntry): boolean {
    return (
        (typeof entry.ip === 'string' || typeof entry.status === 'number') &&
        entry.status !== undefined
    );
}

export function toDate(ts: Date | string | undefined): Date | null {
    if (!ts) return null;
    if (ts instanceof Date) return ts;
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? null : d;
}

export type FileScopeOption = 'latest' | 'all';
export type IncludeCompressedOption = boolean;

export type PlannedFile = { pluginId: string; file: LogFileInfo; readCompressed: boolean };

/** Files to read, and from when the counts are complete when some had to be left out */
export type ScanPlan = { files: PlannedFile[]; completeAfter?: Date };

/** Resolves, scans, and selects which files to read for each plugin (planning phase of collectParsedEntries). */
export async function planFilesToScan(
    pluginIds: string[],
    fileScope: FileScopeOption,
    includeCompressed: boolean,
    /** Skip files last modified before this time (ms), before the per-plugin cap is applied. */
    modifiedFloor: number | null = null,
    machineId: string = LOCAL_MACHINE_ID
): Promise<ScanPlan> {
    const planned: PlannedFile[] = [];
    let completeAfter: Date | undefined;

    for (const pluginId of pluginIds) {
        const plugin = pluginManager.getPlugin(pluginId);
        if (!plugin || !isLogSourcePlugin(plugin)) continue;

        const pluginConfig = PluginConfigRepository.findByPluginId(pluginId);
        const readCompressed = (pluginConfig?.settings?.readCompressed as boolean) ?? false;
        const canReadCompressed = includeCompressed && readCompressed;

        try {
            const scannedFiles: LogFileInfo[] = machineId === LOCAL_MACHINE_ID
                ? await plugin.scanLogFiles(getConfiguredBasePath(pluginId, plugin), plugin.getDefaultFilePatterns())
                : remoteLogStore.listFiles(machineId, pluginId);

            const matchedFiles = scannedFiles.filter(
                (f) => (f.type || 'access') === 'access' && (canReadCompressed || !isCompressedFile(f.path))
                    && (modifiedFloor === null || !(f.modified instanceof Date) || f.modified.getTime() >= modifiedFloor)
            );
            const perPluginLimit = Math.floor(MAX_FILES_TOTAL / pluginIds.length);
            let accessFiles: LogFileInfo[];
            if (fileScope === 'latest') {
                matchedFiles.sort((a, b) => (b.modified instanceof Date ? b.modified.getTime() : 0) - (a.modified instanceof Date ? a.modified.getTime() : 0));
                accessFiles = matchedFiles.slice(0, 1);
            } else {
                const chosen = selectFilesRoundRobin(matchedFiles, perPluginLimit);
                accessFiles = chosen.selected;
                completeAfter = latest(completeAfter, chosen.completeAfter);
            }

            for (const file of accessFiles) {
                planned.push({ pluginId, file, readCompressed });
            }
        } catch (err) {
            logger.warn('LogAnalytics', `Failed to scan plugin ${pluginId}:`, err);
        }
    }

    return { files: planned, completeAfter };
}

/** dateTo is excluded: a line at midnight belongs to one day only. */
function isWithinDateRange(ts: Date | null, dateFrom?: Date, dateTo?: Date): boolean {
    if (dateFrom && ts && ts < dateFrom) return false;
    if (dateTo && ts && ts >= dateTo) return false;
    return true;
}

/** What a log is called: here, and on its machine when it comes from another one */
type NamedLog = Pick<LogFileInfo, 'path' | 'originPath'>;

/** Vhost used for lines without a host field (Apache combined, Nginx default): Apache config, else the file name. */
export async function fileHostFor(pluginId: string, file: NamedLog): Promise<string | undefined> {
    if (pluginId !== 'apache' && pluginId !== 'nginx') return undefined;
    // The Apache config read here is the one of this machine
    const vhost = pluginId === 'apache' && !file.originPath ? (await apacheVhostsByLogFile()).get(baseLogName(file.path)) : undefined;
    return vhost?.serverName ?? extractVhostFromLogPath(file.originPath ?? file.path);
}

/** Access entry of a raw line, or null when it is something else. */
function accessEntryOf(pluginId: string, file: NamedLog, line: string, fileHost: string | undefined): ParsedAccessEntry | null {
    const parsed = logParserService.parseLogLine(pluginId, line, 'access', file.originPath ?? file.path, senderOf(file.path));
    if (!parsed) return null;
    const p = parsed as ParsedAccessEntry;
    if (!hasAccessFields(p)) return null;

    const ext = p as { host?: string; vhost?: string; protocol?: string; responseTime?: number };
    return {
        ip: p.ip,
        status: p.status,
        size: typeof p.size === 'number' ? p.size : 0,
        url: p.url,
        userAgent: p.userAgent,
        referer: p.referer,
        method: p.method,
        host: ext.host ?? ext.vhost ?? fileHost,
        protocol: ext.protocol,
        timestamp: p.timestamp,
        responseTime: typeof ext.responseTime === 'number' ? ext.responseTime : undefined,
        file: file.path
    };
}

/** Lines parsed before the other requests get their turn */
const LINES_PER_TURN = 5_000;
/** Lines in a row from well before the period that end the reading: a long connection alone is dated from its start */
const OLD_LINES_TO_STOP = 1_000;

export interface ParsedLines {
    /** Oldest first */
    entries: ParsedAccessEntry[];
    /** Characters of the lines these entries come from */
    chars: number;
    /** Set when older lines of the period were left out: only what comes after this time is complete */
    cutAt?: Date;
}

const isWellBefore = (ts: Date | null, from: Date | undefined): boolean =>
    ts !== null && from !== undefined && ts.getTime() < from.getTime() - MTIME_MARGIN_MS;

/**
 * Entries of one file within [dateFrom, dateTo), from its newest line until the room given is used.
 * `isCut`: the lines are not the whole file, older ones were not read.
 */
export async function parseNewestLines(
    pluginId: string,
    file: NamedLog,
    lines: string[],
    period: { from?: Date; to?: Date },
    room: ScanRoom,
    isCut: boolean
): Promise<ParsedLines> {
    const fileHost = await fileHostFor(pluginId, file);
    const entries: ParsedAccessEntry[] = [];
    let chars = 0;
    let oldest: Date | null = null;
    let isFull = false;
    let oldLines = 0;
    for (let i = lines.length - 1; i >= 0; i--) {
        if ((lines.length - i) % LINES_PER_TURN === 0) await new Promise((resolve) => setImmediate(resolve));
        const entry = accessEntryOf(pluginId, file, lines[i], fileHost);
        if (!entry) continue;
        const ts = toDate(entry.timestamp);
        oldest = ts ?? oldest;
        // Logs are written in order: well before the period, the older lines hold nothing of it
        oldLines = isWellBefore(ts, period.from) ? oldLines + 1 : 0;
        if (oldLines >= OLD_LINES_TO_STOP) break;
        if (!isWithinDateRange(ts, period.from, period.to)) continue;
        if (entries.length >= room.entries || chars + lines[i].length > room.chars) {
            isFull = true;
            break;
        }
        entries.push(entry);
        chars += lines[i].length;
    }
    entries.reverse();
    // Lines left out only matter when the period goes back further than those read
    const isMissing = isFull || (isCut && (!oldest || !period.from || oldest >= period.from));
    return { entries, chars, cutAt: isMissing ? (oldest ?? new Date()) : undefined };
}

/** Reads and parses a single planned file into access-log entries within [dateFrom, dateTo] (processing phase of collectParsedEntries). */
export async function parsePlannedFile(
    pluginId: string,
    file: LogFileInfo,
    readCompressed: boolean,
    tailCap: number,
    dateFrom?: Date,
    dateTo?: Date,
    room: ScanRoom = fullRoom()
): Promise<ParsedLines> {
    const located = locateListedLog(pluginId, file.path);
    if (!located) throw new LogPathDeniedError();
    const { lines, cut } = await logReaderService.readTail(located.path, tailCap, {
        readCompressed: readCompressed && isCompressedFile(file.path),
        isAllowedPath: located.isAllowedPath,
        maxBytes: SCAN_LIMITS.fileBytes
    });
    return parseNewestLines(pluginId, file, lines.map((l) => l.line), { from: dateFrom, to: dateTo }, room, cut);
}

export interface CollectedEntries {
    entries: ParsedAccessEntry[];
    filesAnalyzed: number;
    /** Set when some logs were too large to be read entirely: complete only after this time */
    completeAfter?: Date;
}

/** The later of two times, either may be missing */
export function latest(a: Date | undefined, b: Date | undefined): Date | undefined {
    if (!a || !b) return a ?? b;
    return a > b ? a : b;
}

/**
 * Collect and parse access logs from plugin(s), then aggregate into analytics data.
 * - fileScope 'latest': only the most recent file per plugin (access.log or access.log.1)
 * - fileScope 'all': MAX_FILES_TOTAL files shared by the plugins (includes rotated .1, .2, etc.)
 * - includeCompressed: when true and plugin has readCompressed enabled, include .gz/.bz2/.xz files
 */
export async function collectParsedEntries(
    pluginIds: string[],
    dateFrom?: Date,
    dateTo?: Date,
    options?: { fileScope?: FileScopeOption; includeCompressed?: boolean; machineId?: string; onProgress?: (event: LogAnalyticsProgressEvent) => void }
): Promise<CollectedEntries> {
    const allEntries: ParsedAccessEntry[] = [];
    let filesAnalyzed = 0;
    const fileScope = options?.fileScope ?? 'all';
    const includeCompressed = options?.includeCompressed ?? false;
    const onProgress = options?.onProgress;

    // A line is written before its file's last modification: a file last modified before the
    // period starts cannot hold lines of it. Skipping those first also keeps MAX_FILES_TOTAL for
    // the files that matter (NPM keeps 1500 files; the cap used to keep only the smallest ones).
    // One hour of margin for clock or timezone drift.
    const modifiedFloor = dateFrom ? dateFrom.getTime() - MTIME_MARGIN_MS : null;
    const plan = await planFilesToScan(pluginIds, fileScope, includeCompressed, modifiedFloor, options?.machineId);
    const files = plan.files;
    let completeAfter = plan.completeAfter;

    // Process smallest files first across all plugins: cheap files finish fast so the
    // progress UI fills up quickly instead of stalling on the very first large file.
    files.sort((a, b) => a.file.size - b.file.size);

    onProgress?.({
        type: 'init',
        files: files.map((p) => ({
            pluginId: p.pluginId,
            fileName: path.basename(p.file.path),
            sizeBytes: p.file.size
        }))
    });

    const tailCap = tailCapForPeriod(dateFrom, dateTo);
    const room = fullRoom();
    for (const [index, { pluginId, file, readCompressed }] of files.entries()) {
        const fileName = path.basename(file.path);
        try {
            onProgress?.({ type: 'update', pluginId, fileName, status: 'reading' });
            // Tail from the end of the file: recent entries come first, which matches
            // how users think of "7d of logs" (the last 7 days, not the first 5000 lines).
            const { entries, chars, cutAt } = await parsePlannedFile(pluginId, file, readCompressed, tailCap, dateFrom, dateTo, shareOf(room, files.length - index));
            for (const entry of entries) allEntries.push(entry);
            takeRoom(room, { entries: entries.length, chars });
            completeAfter = latest(completeAfter, cutAt);
            filesAnalyzed++;
            onProgress?.({ type: 'update', pluginId, fileName, status: 'done' });
        } catch (err) {
            logger.warn('LogAnalytics', `Failed to parse ${file.path}:`, err);
            onProgress?.({ type: 'update', pluginId, fileName, status: 'error' });
        }
    }

    return { entries: allEntries, filesAnalyzed, completeAfter };
}

/** In-memory cache for analytics results to avoid re-scanning on every dashboard load/revisit. */
const ANALYTICS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
let analyticsCache: { key: string; result: AnalyticsResult; timestamp: number } | null = null;

/** Per-file scan progress for live UI (main analytics path only, not calendar). */
export interface LogAnalyticsProgressFile {
    pluginId: string;
    fileName: string;
    sizeBytes: number;
    status: 'pending' | 'reading' | 'done' | 'error';
}

export type LogAnalyticsProgressEvent =
    | { type: 'init'; files: { pluginId: string; fileName: string; sizeBytes: number }[] }
    | { type: 'update'; pluginId: string; fileName: string; status: 'reading' | 'done' | 'error' }
    | { type: 'aggregating' };

let logAnalyticsProgressMap = new Map<string, LogAnalyticsProgressFile>();
let logAnalyticsProgressPhase: 'idle' | 'scanning' | 'aggregating' = 'idle';

/** Bumped on every new scan; lets stale events from a superseded/concurrent scan be dropped. */
let logAnalyticsScanToken = 0;

function progressKey(pluginId: string, fileName: string): string {
    return `${pluginId}/${fileName}`;
}

function handleLogAnalyticsProgressEvent(scanToken: number, event: LogAnalyticsProgressEvent): void {
    if (scanToken !== logAnalyticsScanToken) return; // superseded by a newer scan, ignore

    if (event.type === 'init') {
        logAnalyticsProgressMap = new Map(
            event.files.map((f) => [progressKey(f.pluginId, f.fileName), { ...f, status: 'pending' as const }])
        );
        logAnalyticsProgressPhase = 'scanning';
    } else if (event.type === 'update') {
        const entry = logAnalyticsProgressMap.get(progressKey(event.pluginId, event.fileName));
        if (entry) entry.status = event.status;
    } else {
        logAnalyticsProgressPhase = 'aggregating';
    }
}

/** Get current scan progress for log analytics (for polling from frontend). */
export function getLogAnalyticsProgress(): { files: LogAnalyticsProgressFile[]; phase: 'idle' | 'scanning' | 'aggregating' } {
    return { files: [...logAnalyticsProgressMap.values()], phase: logAnalyticsProgressPhase };
}

/** Clear progress and mint a new scan token (call before starting a new computation). */
export function clearLogAnalyticsProgress(): number {
    logAnalyticsProgressMap = new Map();
    logAnalyticsProgressPhase = 'idle';
    return ++logAnalyticsScanToken;
}

/**
 * Compute overview (KPI) from parsed entries.
 */
export function computeOverview(
    entries: ParsedAccessEntry[],
    filesAnalyzed: number
): AnalyticsOverview {
    const ips = new Set<string>();
    let status4xx = 0;
    let status5xx = 0;
    let totalBytes = 0;
    let validRequests = 0;
    let notFound = 0;
    let staticFiles = 0;
    let dateFrom: string | undefined;
    let dateTo: string | undefined;

    for (const e of entries) {
        if (e.ip) ips.add(e.ip);
        if (typeof e.status === 'number') {
            if (e.status >= 200 && e.status < 300) validRequests++;
            else if (e.status === 404) notFound++;
            else if (e.status >= 400 && e.status < 500) status4xx++;
            else if (e.status >= 500) status5xx++;
        }
        if (typeof e.size === 'number') totalBytes += e.size;
        if (isStaticFileUrl(e.url)) staticFiles++;
        const ts = toDate(e.timestamp);
        if (ts) {
            const iso = ts.toISOString();
            if (!dateFrom || iso < dateFrom) dateFrom = iso;
            if (!dateTo || iso > dateTo) dateTo = iso;
        }
    }

    return {
        totalRequests: entries.length,
        uniqueIps: ips.size,
        status4xx,
        status5xx,
        totalBytes,
        filesAnalyzed,
        dateFrom,
        dateTo,
        validRequests,
        failedRequests: status4xx + status5xx,
        notFound,
        staticFiles
    };
}

/**
 * Compute timeseries buckets (per minute, hour, or day) from parsed entries.
 * Includes uniqueVisitors, statusGroups, and totalBytes per bucket.
 */
export function computeTimeseries(
    entries: ParsedAccessEntry[],
    bucket: 'minute' | 'hour' | 'day'
): AnalyticsTimeseriesBucket[] {
    const bucketMs =
        bucket === 'minute' ? 60 * 1000 : bucket === 'hour' ? 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
    const countMap = new Map<string, number>();
    const visitorsMap = new Map<string, Set<string>>();
    const statusMap = new Map<string, AnalyticsStatusGroups>();
    const bytesMap = new Map<string, number>();

    for (const e of entries) {
        const ts = toDate(e.timestamp);
        if (!ts) continue;
        const key = Math.floor(ts.getTime() / bucketMs) * bucketMs;
        // Full ISO string (with the "Z" suffix) — unambiguous UTC instant. The previous
        // `.slice(0, 10|13|16)` cut off the "Z", turning the label into a bare/offset-less
        // datetime string; the frontend's `new Date(label)` then parsed it as browser-LOCAL
        // time instead of UTC, silently shifting every hour/minute bucket by the browser's
        // UTC offset (e.g. +2h in CEST) — charts showed real data under the wrong time label.
        const label = new Date(key).toISOString();
        countMap.set(label, (countMap.get(label) ?? 0) + 1);
        if (e.ip) {
            let set = visitorsMap.get(label);
            if (!set) {
                set = new Set<string>();
                visitorsMap.set(label, set);
            }
            set.add(e.ip);
        }

        if (typeof e.status === 'number') {
            let sg = statusMap.get(label);
            if (!sg) {
                sg = { s2xx: 0, s3xx: 0, s4xx: 0, s5xx: 0 };
                statusMap.set(label, sg);
            }
            if (e.status >= 200 && e.status < 300) sg.s2xx++;
            else if (e.status >= 300 && e.status < 400) sg.s3xx++;
            else if (e.status >= 400 && e.status < 500) sg.s4xx++;
            else if (e.status >= 500) sg.s5xx++;
        }

        if (typeof e.size === 'number') {
            bytesMap.set(label, (bytesMap.get(label) ?? 0) + e.size);
        }
    }

    return Array.from(countMap.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([label, count]) => ({
            label,
            count,
            uniqueVisitors: visitorsMap.get(label)?.size ?? 0,
            statusGroups: statusMap.get(label) ?? { s2xx: 0, s3xx: 0, s4xx: 0, s5xx: 0 },
            totalBytes: bytesMap.get(label) ?? 0
        }));
}

/**
 * Hour-of-day distribution (24 buckets) computed from raw entries.
 * Independent of the timeseries bucket — needed for the Peak Hours chart when
 * the main timeline is in day-mode (7d/30d), which otherwise collapses all counts to midnight.
 */
export function computeHourOfDay(entries: ParsedAccessEntry[]): number[] {
    const hours = new Array<number>(24).fill(0);
    for (const e of entries) {
        const ts = toDate(e.timestamp);
        if (!ts) continue;
        hours[ts.getHours()]++;
    }
    return hours;
}

/**
 * Extract referring site domain from referer URL (e.g. https://google.com/search -> google.com).
 */
function extractReferringSiteDomain(referer: string | undefined): string {
    if (!referer || referer === '-') return 'Direct';
    try {
        const u = referer.trim();
        if (!u || u.startsWith('-')) return 'Direct';
        const url = new URL(u);
        return url.hostname || 'Direct';
    } catch {
        return referer.length > 60 ? referer.slice(0, 57) + '...' : referer;
    }
}

/**
 * Check if URL points to a static file (common extensions).
 */
export function isStaticFileUrl(url: string | undefined): boolean {
    if (!url || url === '-') return false;
    const ext = url.split('?')[0].toLowerCase();
    return /\.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot|map|webp|avif)$/.test(ext);
}

/**
 * Extract browser family from User-Agent string (simple heuristic, no external lib).
 */
function extractBrowser(ua: string | undefined): string {
    if (!ua || ua === '-') return 'Direct/Unknown';
    const u = ua.toLowerCase();
    if (u.includes('edg/')) return 'Edge';
    if (u.includes('opr/') || u.includes('opera')) return 'Opera';
    if (u.includes('chrome') && !u.includes('chromium')) return 'Chrome';
    if (u.includes('firefox') || u.includes('fxios')) return 'Firefox';
    if (u.includes('safari') && !u.includes('chrome')) return 'Safari';
    if (u.includes('curl')) return 'curl';
    if (u.includes('wget')) return 'Wget';
    if (u.includes('bot') || u.includes('crawler') || u.includes('spider')) return 'Bot/Crawler';
    return 'Other';
}

/**
 * Compute distribution (methods, status, browsers) for bar charts.
 */
export function computeDistribution(
    entries: ParsedAccessEntry[],
    metric: 'method' | 'status' | 'browser'
): AnalyticsDistribution[] {
    const map = new Map<string, number>();
    const total = entries.length;

    for (const e of entries) {
        let key: string;
        switch (metric) {
            case 'method':
                key = (e.method || 'UNKNOWN').trim() || 'UNKNOWN';
                break;
            case 'status':
                key = String(e.status ?? '-');
                break;
            case 'browser':
                key = extractBrowser(e.userAgent);
                break;
            default:
                continue;
        }
        map.set(key, (map.get(key) ?? 0) + 1);
    }

    return Array.from(map.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([key, count]) => ({
            key,
            count,
            percent: total > 0 ? Math.round((count / total) * 100) : 0
        }));
}

/**
 * Compute distribution with unique visitors per key (for dual bar charts: hits + visitors).
 */
export function computeDistributionWithVisitors(
    entries: ParsedAccessEntry[],
    metric: 'status'
): AnalyticsDistributionWithVisitors[] {
    const countMap = new Map<string, number>();
    const visitorsMap = new Map<string, Set<string>>();
    const total = entries.length;

    for (const e of entries) {
        const key = String(e.status ?? '-');
        countMap.set(key, (countMap.get(key) ?? 0) + 1);
        if (e.ip) {
            let set = visitorsMap.get(key);
            if (!set) {
                set = new Set<string>();
                visitorsMap.set(key, set);
            }
            set.add(e.ip);
        }
    }

    return Array.from(countMap.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([key, count]) => ({
            key,
            count,
            percent: total > 0 ? Math.round((count / total) * 100) : 0,
            uniqueVisitors: visitorsMap.get(key)?.size ?? 0
        }));
}

/**
 * Compute status by host/domain (for detailed HTTP codes panel with domain breakdown).
 */
export function computeStatusByHost(
    entries: ParsedAccessEntry[],
    limit: number
): AnalyticsStatusByHostItem[] {
    const map = new Map<string, { count: number; visitors: Set<string> }>();

    for (const e of entries) {
        const host = (e.host || '-').trim() || '-';
        const status = String(e.status ?? '-');
        const key = `${host}\t${status}`;
        const existing = map.get(key);
        if (!existing) {
            map.set(key, {
                count: 1,
                visitors: e.ip ? new Set([e.ip]) : new Set()
            });
        } else {
            existing.count++;
            if (e.ip) existing.visitors.add(e.ip);
        }
    }

    return Array.from(map.entries())
        .sort((a, b) => b[1].count - a[1].count)
        .slice(0, limit)
        .map(([key, val]) => {
            const [host, status] = key.split('\t');
            return {
                host,
                status,
                count: val.count,
                uniqueVisitors: val.visitors.size
            };
        });
}

/**
 * Compute top N items with unique visitors (for dual bar charts).
 */
export function computeTopWithVisitors(
    entries: ParsedAccessEntry[],
    metric: 'referrer' | 'referringSite' | 'host' | 'urls',
    limit: number
): AnalyticsTopItemWithVisitors[] {
    const countMap = new Map<string, number>();
    const visitorsMap = new Map<string, Set<string>>();
    const total = entries.length;

    for (const e of entries) {
        let key: string;
        switch (metric) {
            case 'referrer':
                key = (e.referer || '-').trim() || '-';
                if (key.length > 80) key = key.slice(0, 77) + '...';
                break;
            case 'referringSite':
                key = extractReferringSiteDomain(e.referer);
                break;
            case 'host':
                key = (e.host || '-').trim() || '-';
                break;
            case 'urls':
                key = (e.url || '-').trim() || '-';
                if (key.length > 80) key = key.slice(0, 77) + '...';
                break;
            default:
                continue;
        }
        countMap.set(key, (countMap.get(key) ?? 0) + 1);
        if (e.ip) {
            let set = visitorsMap.get(key);
            if (!set) {
                set = new Set<string>();
                visitorsMap.set(key, set);
            }
            set.add(e.ip);
        }
    }

    return Array.from(countMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([key, count]) => ({
            key,
            count,
            percent: total > 0 ? Math.round((count / total) * 100) : 0,
            uniqueVisitors: visitorsMap.get(key)?.size ?? 0
        }));
}

/**
 * Compute top URLs with extended fields (hits, visitors, tx amount, method, protocol) for Requested Files panel.
 */
/** Where a URL was requested: main domain and log file, plus how many others (see AnalyticsUrlOrigin). */
class UrlOriginTracker {
    private hosts = new Map<string, Map<string, number>>();
    private files = new Map<string, Map<string, number>>();

    add(urlKey: string, e: ParsedAccessEntry): void {
        const bump = (all: Map<string, Map<string, number>>, value: string | undefined) => {
            const v = value?.trim();
            if (!v || v === '-') return;
            let m = all.get(urlKey);
            if (!m) {
                m = new Map<string, number>();
                all.set(urlKey, m);
            }
            m.set(v, (m.get(v) ?? 0) + 1);
        };
        bump(this.hosts, e.host);
        bump(this.files, e.file);
    }

    origin(urlKey: string): AnalyticsUrlOrigin {
        const top = (m: Map<string, number> | undefined) =>
            m && m.size > 0 ? Array.from(m.entries()).sort((a, b) => b[1] - a[1])[0][0] : undefined;
        const hosts = this.hosts.get(urlKey);
        const files = this.files.get(urlKey);
        return {
            host: top(hosts),
            hostCount: hosts?.size ?? 0,
            file: top(files),
            fileCount: files?.size ?? 0
        };
    }
}

/**
 * Count one request of a URL (cut to 80 chars): hits, unique visitor IPs and where it was
 * requested. Returns the URL key used.
 */
function countUrlHit(
    e: ParsedAccessEntry,
    countMap: Map<string, number>,
    visitorsMap: Map<string, Set<string>>,
    origins: UrlOriginTracker
): string {
    const key = (e.url || '-').trim() || '-';
    const urlKey = key.length > 80 ? key.slice(0, 77) + '...' : key;
    countMap.set(urlKey, (countMap.get(urlKey) ?? 0) + 1);
    origins.add(urlKey, e);
    if (e.ip) {
        let set = visitorsMap.get(urlKey);
        if (!set) {
            set = new Set<string>();
            visitorsMap.set(urlKey, set);
        }
        set.add(e.ip);
    }
    return urlKey;
}

export function computeTopUrlsWithExtras(
    entries: ParsedAccessEntry[],
    limit: number
): AnalyticsTopUrlItem[] {
    const countMap = new Map<string, number>();
    const visitorsMap = new Map<string, Set<string>>();
    const txMap = new Map<string, number>();
    const methodMap = new Map<string, Map<string, number>>();
    const protocolMap = new Map<string, Map<string, number>>();
    const origins = new UrlOriginTracker();
    const total = entries.length;

    for (const e of entries) {
        const urlKey = countUrlHit(e, countMap, visitorsMap, origins);
        txMap.set(urlKey, (txMap.get(urlKey) ?? 0) + (typeof e.size === 'number' ? e.size : 0));
        const method = (e.method || 'UNKNOWN').trim() || 'UNKNOWN';
        let m = methodMap.get(urlKey);
        if (!m) {
            m = new Map<string, number>();
            methodMap.set(urlKey, m);
        }
        m.set(method, (m.get(method) ?? 0) + 1);
        const protocol = (e.protocol || '-').trim() || '-';
        let p = protocolMap.get(urlKey);
        if (!p) {
            p = new Map<string, number>();
            protocolMap.set(urlKey, p);
        }
        p.set(protocol, (p.get(protocol) ?? 0) + 1);
    }

    return Array.from(countMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([key, count]) => {
            const methods = methodMap.get(key);
            const protocols = protocolMap.get(key);
            const topMethod = methods
                ? Array.from(methods.entries()).sort((a, b) => b[1] - a[1])[0]?.[0]
                : undefined;
            const topProtocol = protocols
                ? Array.from(protocols.entries()).sort((a, b) => b[1] - a[1])[0]?.[0]
                : undefined;
            return {
                key,
                count,
                percent: total > 0 ? Math.round((count / total) * 100) : 0,
                uniqueVisitors: visitorsMap.get(key)?.size ?? 0,
                txAmount: txMap.get(key) ?? 0,
                method: topMethod,
                protocol: topProtocol,
                ...origins.origin(key)
            };
        });
}

/**
 * Compute top N items for a given metric.
 */
export function computeTop(
    entries: ParsedAccessEntry[],
    metric: 'urls' | 'ips' | 'status' | 'ua' | 'referrer' | 'browser' | 'host',
    limit: number
): AnalyticsTopItem[] {
    const map = new Map<string, number>();

    for (const e of entries) {
        let key: string;
        switch (metric) {
            case 'urls':
                key = (e.url || '-').trim() || '-';
                break;
            case 'ips':
                key = (e.ip || '-').trim() || '-';
                break;
            case 'status':
                key = String(e.status ?? '-');
                break;
            case 'ua':
                key = (e.userAgent || '-').trim() || '-';
                if (key.length > 80) key = key.slice(0, 77) + '...';
                break;
            case 'referrer':
                key = (e.referer || '-').trim() || '-';
                if (key.length > 80) key = key.slice(0, 77) + '...';
                break;
            case 'browser':
                key = extractBrowser(e.userAgent);
                break;
            case 'host':
                key = (e.host || '-').trim() || '-';
                break;
            default:
                continue;
        }
        map.set(key, (map.get(key) ?? 0) + 1);
    }

    const total = entries.length;
    return Array.from(map.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([key, count]) => ({
            key,
            count,
            percent: total > 0 ? Math.round((count / total) * 100) : 0
        }));
}

/**
 * Compute top URLs returning 404 (broken links / not found).
 */
export function computeTop404Urls(
    entries: ParsedAccessEntry[],
    limit: number
): AnalyticsTopUrlOriginItem[] {
    const notFoundEntries = entries.filter((e) => e.status === 404);
    const countMap = new Map<string, number>();
    const visitorsMap = new Map<string, Set<string>>();
    const origins = new UrlOriginTracker();
    const total = notFoundEntries.length;

    for (const e of notFoundEntries) {
        const urlKey = countUrlHit(e, countMap, visitorsMap, origins);
    }

    return Array.from(countMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([key, count]) => ({
            key,
            count,
            percent: total > 0 ? Math.round((count / total) * 100) : 0,
            uniqueVisitors: visitorsMap.get(key)?.size ?? 0,
            ...origins.origin(key)
        }));
}

/**
 * Classify user-agent as bot or human.
 */
function isBot(ua: string | undefined): boolean {
    if (!ua || ua === '-') return false;
    const u = ua.toLowerCase();
    return /bot|crawler|spider|curl|wget|python|go-http|java\/|libwww|scrapy|headless|phant|slurp|fetch|http-client|axios|node-fetch/.test(u);
}

/**
 * Compute bot vs human traffic distribution.
 */
export interface AnalyticsBotVsHuman {
    bots: number;
    humans: number;
    botPercent: number;
    topBots: AnalyticsTopItem[];
}

export function computeBotVsHuman(entries: ParsedAccessEntry[]): AnalyticsBotVsHuman {
    let bots = 0;
    let humans = 0;
    const botUaMap = new Map<string, number>();

    for (const e of entries) {
        if (isBot(e.userAgent)) {
            bots++;
            const ua = (e.userAgent || 'Unknown Bot').trim();
            const key = ua.length > 60 ? ua.slice(0, 57) + '...' : ua;
            botUaMap.set(key, (botUaMap.get(key) ?? 0) + 1);
        } else {
            humans++;
        }
    }

    const total = bots + humans;
    const topBots = Array.from(botUaMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([key, count]) => ({
            key,
            count,
            percent: total > 0 ? Math.round((count / total) * 100) : 0
        }));

    return {
        bots,
        humans,
        botPercent: total > 0 ? Math.round((bots / total) * 100) : 0,
        topBots
    };
}

/**
 * Compute response time distribution with percentiles.
 */
export interface AnalyticsResponseTimeBucket {
    range: string;
    count: number;
    percent: number;
}

export interface AnalyticsResponseTimeDistribution {
    avg: number;
    p50: number;
    p95: number;
    p99: number;
    max: number;
    buckets: AnalyticsResponseTimeBucket[];
}

export function computeResponseTimeDistribution(entries: ParsedAccessEntry[]): AnalyticsResponseTimeDistribution | null {
    const times = entries
        .filter((e) => typeof e.responseTime === 'number' && e.responseTime >= 0)
        .map((e) => e.responseTime!);

    if (times.length === 0) return null;

    times.sort((a, b) => a - b);
    const sum = times.reduce((s, t) => s + t, 0);
    const avg = sum / times.length;
    const p50 = times[Math.floor(times.length * 0.5)];
    const p95 = times[Math.floor(times.length * 0.95)];
    const p99 = times[Math.floor(times.length * 0.99)];
    const max = times[times.length - 1];

    const ranges: [string, number, number][] = [
        ['0-100ms', 0, 100],
        ['100-500ms', 100, 500],
        ['500ms-1s', 500, 1000],
        ['1-2s', 1000, 2000],
        ['2-5s', 2000, 5000],
        ['>5s', 5000, Infinity]
    ];

    const buckets: AnalyticsResponseTimeBucket[] = ranges.map(([range, lo, hi]) => {
        const count = times.filter((t) => t >= lo && t < hi).length;
        return {
            range,
            count,
            percent: times.length > 0 ? Math.round((count / times.length) * 100) : 0
        };
    });

    return { avg, p50, p95, p99, max, buckets };
}

/** Return shape of {@link getAllAnalytics}, named so the cache slot can be typed cleanly. */
export interface AnalyticsResult {
    /** Logs too large to be counted entirely over this period */
    partial: boolean;
    overview: AnalyticsOverview;
    timeseries: { buckets: AnalyticsTimeseriesBucket[] };
    /** 24-number array: count per hour-of-day aggregated over the selected period (independent of main bucket). */
    hourOfDay: number[];
    distribution: {
        methods: AnalyticsDistribution[];
        status: AnalyticsDistribution[];
        statusWithVisitors: AnalyticsDistributionWithVisitors[];
        botVsHuman: AnalyticsBotVsHuman;
        responseTime: AnalyticsResponseTimeDistribution | null;
    };
    top: {
        ips: AnalyticsTopItem[];
        status: AnalyticsTopItem[];
        ua: AnalyticsTopItem[];
        browser: AnalyticsTopItem[];
        host: AnalyticsTopItem[];
        referringSites: AnalyticsTopItemWithVisitors[];
        referrerWithVisitors: AnalyticsTopItemWithVisitors[];
        hostWithVisitors: AnalyticsTopItemWithVisitors[];
        urlsWithExtras: AnalyticsTopUrlItem[];
        statusByHost: AnalyticsStatusByHostItem[];
        notFoundUrls: AnalyticsTopUrlOriginItem[];
    };
}

/**
 * Resolve which enabled log-source plugin(s) to query for a given filter value
 * (`undefined`/`'all'` = every enabled plugin, otherwise just that one if it's enabled).
 * Shared by every entry point that takes a `pluginId` filter (analytics, calendar, rollup).
 */
export function resolveLogSourcePluginIds(pluginId?: string): string[] {
    const enabledPluginIds = LOG_SOURCE_PLUGINS.filter((id) => {
        const cfg = PluginConfigRepository.findByPluginId(id);
        return cfg?.enabled === true;
    });

    const isLogSourceId = (id: string): id is (typeof LOG_SOURCE_PLUGINS)[number] =>
        (LOG_SOURCE_PLUGINS as readonly string[]).includes(id);

    if (!pluginId || pluginId === 'all') return enabledPluginIds;
    return isLogSourceId(pluginId) && enabledPluginIds.includes(pluginId) ? [pluginId] : [];
}

/**
 * Main entry: fetch all analytics for the given plugin filter and time range.
 * Returns overview, timeseries, and top metrics in one pass (single parse).
 */
export async function getAllAnalytics(
    pluginId: string | undefined,
    fromDate?: Date,
    toDate?: Date,
    options?: {
        bucket?: 'minute' | 'hour' | 'day';
        topLimit?: number;
        fileScope?: FileScopeOption;
        includeCompressed?: boolean;
        machineId?: string;
        onProgress?: (event: LogAnalyticsProgressEvent) => void;
    }
): Promise<AnalyticsResult> {
    const pluginIds = resolveLogSourcePluginIds(pluginId);

    // Auto-enable compressed reads for long windows (>26h) so rotated .gz files contribute.
    // Still gated by each plugin's own `readCompressed` setting inside collectParsedEntries.
    const effectiveIncludeCompressed =
        (options?.includeCompressed ?? false) || shouldAutoIncludeCompressed(fromDate, toDate);

    const { entries, filesAnalyzed, completeAfter } = await collectParsedEntries(
        pluginIds,
        fromDate,
        toDate,
        {
            fileScope: options?.fileScope ?? 'all',
            includeCompressed: effectiveIncludeCompressed,
            machineId: options?.machineId,
            onProgress: options?.onProgress
        }
    );
    const bucket = options?.bucket ?? 'hour';
    const topLimit = Math.min(options?.topLimit ?? 10, 50);

    return {
        partial: completeAfter !== undefined,
        overview: computeOverview(entries, filesAnalyzed),
        timeseries: {
            buckets: computeTimeseries(entries, bucket)
        },
        hourOfDay: computeHourOfDay(entries),
        distribution: {
            methods: computeDistribution(entries, 'method'),
            status: computeDistribution(entries, 'status'),
            statusWithVisitors: computeDistributionWithVisitors(entries, 'status'),
            botVsHuman: computeBotVsHuman(entries),
            responseTime: computeResponseTimeDistribution(entries)
        },
        top: {
            ips: computeTop(entries, 'ips', topLimit),
            status: computeTop(entries, 'status', topLimit),
            ua: computeTop(entries, 'ua', topLimit),
            browser: computeTop(entries, 'browser', topLimit),
            host: computeTop(entries, 'host', topLimit),
            referringSites: computeTopWithVisitors(entries, 'referringSite', topLimit),
            referrerWithVisitors: computeTopWithVisitors(entries, 'referrer', topLimit),
            hostWithVisitors: computeTopWithVisitors(entries, 'host', topLimit),
            urlsWithExtras: computeTopUrlsWithExtras(entries, topLimit),
            statusByHost: computeStatusByHost(entries, topLimit * 2),
            notFoundUrls: computeTop404Urls(entries, topLimit)
        }
    };
}

export interface AnalyticsQueryParams {
    pluginId?: string;
    /** Machine whose logs are counted (default: the one LogviewR runs on) */
    machineId?: string;
    fromDate?: Date;
    toDate?: Date;
    bucket?: 'minute' | 'hour' | 'day';
    topLimit?: number;
    fileScope?: FileScopeOption;
    includeCompressed?: boolean;
    /** Bypass the cache and force a fresh computation (used by the "Rafraîchir" button). */
    force?: boolean;
}

function buildAnalyticsCacheKey(params: AnalyticsQueryParams): string {
    return JSON.stringify({
        pluginId: params.pluginId ?? 'all',
        machineId: params.machineId ?? LOCAL_MACHINE_ID,
        fromDate: params.fromDate?.toISOString() ?? null,
        toDate: params.toDate?.toISOString() ?? null,
        bucket: params.bucket ?? 'hour',
        topLimit: params.topLimit ?? 10,
        fileScope: params.fileScope ?? 'all',
        includeCompressed: params.includeCompressed ?? false
    });
}

/**
 * Same as {@link getAllAnalytics}, with an in-memory cache (TTL 60s) keyed by the query params.
 * Returns cache metadata so the UI can show "Résultat en cache (il y a X s)" when applicable.
 */
export async function getAllAnalyticsWithMeta(params: AnalyticsQueryParams): Promise<{
    result: AnalyticsResult;
    fromCache: boolean;
    cacheAgeMs: number;
}> {
    const key = buildAnalyticsCacheKey(params);
    const cached = () => {
        const age = Date.now() - (analyticsCache?.timestamp ?? 0);
        if (params.force || analyticsCache?.key !== key || age >= ANALYTICS_CACHE_TTL_MS) return null;
        return { result: analyticsCache.result, fromCache: true, cacheAgeMs: age };
    };
    return cached() ?? sharedScan({ analytics: key, force: params.force === true }, async () => {
        // The scan that ran meanwhile may have given the answer
        const ready = cached();
        if (ready) return ready;
        const scanToken = clearLogAnalyticsProgress();
        const result = await getAllAnalytics(params.pluginId, params.fromDate, params.toDate, {
            bucket: params.bucket,
            topLimit: params.topLimit,
            fileScope: params.fileScope,
            includeCompressed: params.includeCompressed,
            machineId: params.machineId,
            onProgress: (event) => handleLogAnalyticsProgressEvent(scanToken, event)
        });
        handleLogAnalyticsProgressEvent(scanToken, { type: 'aggregating' });
        analyticsCache = { key, result, timestamp: Date.now() };
        return { result, fromCache: false, cacheAgeMs: 0 };
    });
}
