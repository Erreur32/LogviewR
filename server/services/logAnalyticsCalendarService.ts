/**
 * Log analytics calendar (12-month heatmap, hour x day grids).
 *
 * Since v0.18.8 it reads the daily rollup (`log_daily_stats`) first and only scans raw log
 * files for the days the rollup does not hold yet (past days never rolled up, and today
 * on a forced refresh since its rollup lags up to 15 min).
 * Past days found by that scan are written back to the rollup, so each one is read from
 * the files once. Before, every request re-read every log file (.gz included) of the
 * window and lost the days that rotation had already deleted.
 */

import { LOCAL_MACHINE_ID } from './remoteLogStore.js';
import {
    collectParsedEntries,
    latest,
    resolveLogSourcePluginIds,
    toDate,
    type ParsedAccessEntry
} from './logAnalyticsService.js';
import { sharedScan } from './scanLimits.js';
import { logAnalyticsRollupService, LogAnalyticsRollupService } from './logAnalyticsRollupService.js';
import {
    buildHourlyGrids,
    daysNeedingRawScan,
    listUtcDays,
    mergeCalendarSources,
    utcDayKey,
    type CalendarRawEntry
} from './calendarSources.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const CALENDAR_CACHE_TTL_MS = 60 * 1000;

/** Calendar heatmap response shape: one bucket per calendar day over a fixed sliding window. */
export interface AnalyticsCalendarBucket {
    /** YYYY-MM-DD */
    label: string;
    count: number;
    uniqueVisitors: number;
}

export interface AnalyticsCalendarStats {
    total: number;
    totalVisitors: number;
    avgPerDay: number;
    /** Peak day-of-week (0 = Monday, 6 = Sunday) and its request count. */
    peakDayOfWeekIdx: number;
    peakDayOfWeekCount: number;
    /** Peak single day (ISO date) over the window. */
    peakDayLabel: string | null;
    peakDayCount: number;
    /** Number of days in the window that had at least one request. */
    activeDays: number;
    /** Range actually covered by log data (narrower than the 365d window when logs don't go that far back). */
    firstDay: string | null;
    lastDay: string | null;
}

export interface AnalyticsCalendarResponse {
    buckets: AnalyticsCalendarBucket[];
    stats: AnalyticsCalendarStats;
    /** 7×24 matrix (Mon→Sun × 0h→23h) aggregated over the whole window. Always filled when logs exist. */
    hourDayGrid: number[][];
    /** Last-24h slice: hourOfDay (24) + dayOfWeek (7) — "live" view toggle for the fixed charts. */
    live24h: {
        hourOfDay: number[];
        dayOfWeek: number[];
    };
    /** Last-7d slice: hourDayGrid (7×24) — "live week" toggle for the Hour×Day heatmap. */
    live7d: {
        hourDayGrid: number[][];
    };
    /** Number of files scanned. Useful to detect "no rotated logs available" scenarios client-side. */
    filesAnalyzed: number;
    /** Window actually requested (informational). */
    windowDays: number;
    /** Where the days came from: rollup = log_daily_stats, raw = log files read for this request. */
    sources: { rollupDays: number; rawDays: number };
    /** Visitors summed across plugins on rollup days (an IP seen by two plugins counts twice). */
    visitorsApproximate: boolean;
    /** Logs too large to be counted entirely over this window */
    partial: boolean;
}

interface ActiveBucketsSummary {
    total: number;
    totalVisitors: number;
    activeDays: number;
    peakDayLabel: string | null;
    peakDayCount: number;
    firstDay: string | null;
    lastDay: string | null;
    dowCounts: number[];
}

function emptyCalendarStats(): AnalyticsCalendarStats {
    return {
        total: 0, totalVisitors: 0, avgPerDay: 0,
        peakDayOfWeekIdx: 0, peakDayOfWeekCount: 0,
        peakDayLabel: null, peakDayCount: 0, activeDays: 0,
        firstDay: null, lastDay: null
    };
}

function dayOfWeekIdx(isoDate: string): number {
    const d = new Date(`${isoDate}T00:00:00`);
    return d.getDay() === 0 ? 6 : d.getDay() - 1;
}

function summarizeBuckets(buckets: AnalyticsCalendarBucket[]): ActiveBucketsSummary {
    const summary: ActiveBucketsSummary = {
        total: 0, totalVisitors: 0, activeDays: 0,
        peakDayLabel: null, peakDayCount: 0,
        firstDay: null, lastDay: null,
        dowCounts: [0, 0, 0, 0, 0, 0, 0]
    };
    for (const b of buckets) {
        summary.total += b.count;
        // Approximate: sum of daily uniques. True global uniqueness would need the raw entries.
        summary.totalVisitors += b.uniqueVisitors;
        if (b.count <= 0) continue;
        summary.activeDays++;
        if (!summary.firstDay) summary.firstDay = b.label;
        summary.lastDay = b.label;
        if (b.count > summary.peakDayCount) {
            summary.peakDayCount = b.count;
            summary.peakDayLabel = b.label;
        }
        summary.dowCounts[dayOfWeekIdx(b.label)] += b.count;
    }
    return summary;
}

function computeCalendarStats(buckets: AnalyticsCalendarBucket[]): AnalyticsCalendarStats {
    if (buckets.length === 0) return emptyCalendarStats();

    const s = summarizeBuckets(buckets);
    const { total, totalVisitors, activeDays, peakDayLabel, peakDayCount, firstDay, lastDay, dowCounts } = s;

    let peakDayOfWeekIdx = 0;
    let peakDayOfWeekCount = 0;
    for (let i = 0; i < 7; i++) {
        if (dowCounts[i] > peakDayOfWeekCount) {
            peakDayOfWeekCount = dowCounts[i];
            peakDayOfWeekIdx = i;
        }
    }

    return {
        total,
        totalVisitors,
        avgPerDay: activeDays > 0 ? Math.round(total / activeDays) : 0,
        peakDayOfWeekIdx,
        peakDayOfWeekCount,
        peakDayLabel,
        peakDayCount,
        activeDays,
        firstDay,
        lastDay
    };
}

interface RawScanResult {
    entries: CalendarRawEntry[];
    filesAnalyzed: number;
    completeAfter?: Date;
}

/**
 * Reads the raw logs of `rawDays` plugin by plugin, then backfills the past ones (older
 * than yesterday: today and yesterday belong to the rollup timer) into the rollup.
 */
async function scanRawDays(pluginIds: string[], rawDays: Set<string>, windowEnd: Date, machineId?: string): Promise<RawScanResult> {
    if (rawDays.size === 0) return { entries: [], filesAnalyzed: 0 };
    const sorted = [...rawDays].sort((a, b) => a.localeCompare(b));
    const from = new Date(`${sorted[0]}T00:00:00Z`);
    const lastDayEnd = new Date(Date.parse(`${sorted.at(-1)}T00:00:00Z`) + DAY_MS);
    const to = lastDayEnd < windowEnd ? lastDayEnd : windowEnd;
    // .gz only when the scan reaches further back than the current files
    const includeCompressed = to.getTime() - from.getTime() > 26 * 3_600_000;
    const yesterday = utcDayKey(new Date(windowEnd.getTime() - DAY_MS));

    const entries: CalendarRawEntry[] = [];
    let filesAnalyzed = 0;
    let completeAfter: Date | undefined;
    for (const pluginId of pluginIds) {
        const res = await collectParsedEntries([pluginId], from, to, { fileScope: 'all', includeCompressed, machineId });
        filesAnalyzed += res.filesAnalyzed;
        completeAfter = latest(completeAfter, res.completeAfter);
        const perDay = new Map<string, ParsedAccessEntry[]>();
        for (const e of res.entries) {
            const ts = toDate(e.timestamp);
            if (!ts) continue;
            const day = utcDayKey(ts);
            if (!rawDays.has(day)) continue;
            entries.push({ timestamp: ts, ip: e.ip });
            if (day < yesterday) {
                const list = perDay.get(day);
                if (list) list.push(e);
                else perDay.set(day, [e]);
            }
        }
        for (const day of sorted) {
            // Stored as partial when the scan did not go back that far: never as a complete day
            const isPartial = res.completeAfter !== undefined && new Date(`${day}T00:00:00Z`) <= res.completeAfter;
            if (day < yesterday) logAnalyticsRollupService.backfillDay(day, pluginId, perDay.get(day) ?? [], machineId, isPartial);
        }
    }
    return { entries, filesAnalyzed, completeAfter };
}

/** What the database already holds for a window, and the days left to read from the logs */
function planCalendar(pluginIds: string[], windowDays: number, liveToday: boolean, machineId?: string) {
    const windowEnd = new Date();
    const days = listUtcDays(new Date(windowEnd.getTime() - windowDays * DAY_MS), windowEnd);
    const rows = LogAnalyticsRollupService.getCalendarRows(pluginIds, days[0], days.at(-1) ?? days[0], machineId);
    return { windowEnd, days, rows, rawDays: daysNeedingRawScan(days, pluginIds, rows, utcDayKey(windowEnd), liveToday) };
}

/**
 * Calendar heatmap analytics over a sliding window (default 365 days = 12 months).
 * The client syncs `windowDays` with the page's 7d/30d selector.
 */
export async function getCalendarAnalytics(pluginId?: string, windowDays = 365, liveToday = false, machineId?: string): Promise<AnalyticsCalendarResponse> {
    const pluginIds = resolveLogSourcePluginIds(pluginId);
    const build = async () => buildCalendar(pluginIds, windowDays, liveToday, machineId);
    // Only a window that needs the logs waits for its turn; planned again then, days may be stored by now
    if (planCalendar(pluginIds, windowDays, liveToday, machineId).rawDays.size === 0) return build();
    return sharedScan({ calendar: pluginIds, windowDays, liveToday, machineId }, build);
}

async function buildCalendar(pluginIds: string[], windowDays: number, liveToday: boolean, machineId?: string): Promise<AnalyticsCalendarResponse> {
    const { windowEnd, days, rows, rawDays } = planCalendar(pluginIds, windowDays, liveToday, machineId);
    const { entries, filesAnalyzed, completeAfter } = await scanRawDays(pluginIds, rawDays, windowEnd, machineId);

    const { buckets, hourly, visitorsApproximate } = mergeCalendarSources(days, rawDays, rows, entries);
    const grids = buildHourlyGrids(hourly, windowEnd.getTime());

    return {
        buckets,
        stats: computeCalendarStats(buckets),
        hourDayGrid: grids.hourDayGrid,
        live24h: { hourOfDay: grids.live24hHourOfDay, dayOfWeek: grids.live24hDayOfWeek },
        live7d: { hourDayGrid: grids.live7dHourDayGrid },
        filesAnalyzed,
        windowDays,
        sources: { rollupDays: days.length - rawDays.size, rawDays: rawDays.size },
        visitorsApproximate,
        partial: completeAfter !== undefined || rows.some((row) => row.partial && !rawDays.has(row.date))
    };
}

export interface CalendarQueryParams {
    pluginId?: string;
    machineId?: string;
    windowDays?: number;
    /** Bypass the cache and force a fresh computation. */
    force?: boolean;
}

let calendarCache: { key: string; result: AnalyticsCalendarResponse; timestamp: number } | null = null;

/** Same as {@link getCalendarAnalytics}, with an in-memory cache (TTL 60 s) keyed by machine, pluginId and windowDays. */
export async function getCalendarAnalyticsWithMeta(params: CalendarQueryParams): Promise<{
    result: AnalyticsCalendarResponse;
    fromCache: boolean;
    cacheAgeMs: number;
}> {
    const windowDays = params.windowDays ?? 365;
    const key = `${params.machineId ?? LOCAL_MACHINE_ID}:${params.pluginId ?? 'all'}:${windowDays}`;
    const now = Date.now();
    if (!params.force && calendarCache && calendarCache.key === key && (now - calendarCache.timestamp) < CALENDAR_CACHE_TTL_MS) {
        return { result: calendarCache.result, fromCache: true, cacheAgeMs: now - calendarCache.timestamp };
    }
    // A forced refresh also rereads today from the files (its rollup lags up to 15 min)
    const result = await getCalendarAnalytics(params.pluginId, windowDays, params.force === true, params.machineId);
    calendarCache = { key, result, timestamp: now };
    return { result, fromCache: false, cacheAgeMs: 0 };
}
