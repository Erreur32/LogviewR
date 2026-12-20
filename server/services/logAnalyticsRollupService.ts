/**
 * Log Analytics Rollup Service
 *
 * Periodically persists a daily summary (count/unique IPs/bytes/status groups, plus
 * top-20 URLs/IPs/referers/user-agents) per machine and log-source plugin into `log_daily_stats`, so
 * long-term stats stop depending on raw log files still being present on disk
 * (rotation/retention/multi-vhost file selection all limit how far back
 * `collectParsedEntries` can actually see).
 *
 * No retroactive backfill: rotated logs have already destroyed most of that history, which
 * is exactly the problem this table exists to stop from recurring for future days.
 *
 * Runs every ROLLUP_INTERVAL_MS. Each cycle recomputes "today" and "yesterday" only —
 * today because it's still accumulating, yesterday to absorb log lines written right around
 * midnight that a run a few minutes earlier could have missed. Older days are left untouched
 * once written, except those another machine spent cut off: its lines come when it is back.
 *
 * Files are read incrementally between cycles (see incrementalDayReader.ts): only the bytes
 * appended since the previous cycle are parsed.
 */

import { getDatabase } from '../database/connection.js';
import { logger } from '../utils/logger.js';
import { utcHourCounts, type CalendarRollupRow } from './calendarSources.js';
import { IncrementalDayReader } from './incrementalDayReader.js';
import { LOCAL_MACHINE_ID, remoteLogStore } from './remoteLogStore.js';
import {
    LOG_SOURCE_PLUGINS,
    computeTop,
    isStaticFileUrl,
    type ParsedAccessEntry,
    type AnalyticsTopItem
} from './logAnalyticsService.js';

const ROLLUP_INTERVAL_MS = 15 * 60_000;
/** A past day is final once rolled up this long after it ended (lines written around midnight). */
const FINAL_AFTER_MS = 30 * 60_000;
/** Oldest day counted again when a machine is back */
const MAX_LATE_DAYS = 7;
const DAY_MS = 24 * 60 * 60_000;
const TOP_N = 20;

export interface DailyStatsAggregate {
    count: number;
    uniqueIps: number;
    totalBytes: number;
    /** All 4xx, including 404 (matches AnalyticsStatusGroups.s4xx semantics). */
    status4xx: number;
    /** Subset of status4xx: requests that returned exactly 404. */
    status404: number;
    status2xx: number;
    status3xx: number;
    status5xx: number;
    statusOther: number;
    staticFiles: number;
    topUrls: AnalyticsTopItem[];
    topIps: AnalyticsTopItem[];
    topReferers: AnalyticsTopItem[];
    topUserAgents: AnalyticsTopItem[];
    /** Requests per UTC hour (24 numbers) */
    hourCounts: number[];
    /** The logs of that day were too large to be counted entirely */
    partial: boolean;
}

export interface DailyStatsRow extends Omit<DailyStatsAggregate, 'hourCounts'> {
    date: string;
    pluginId: string;
}

function dayBounds(daysAgo: number): { start: Date; end: Date; label: string } {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysAgo));
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    return { start, end, label: start.toISOString().slice(0, 10) };
}

type StatusBucket = 'status2xx' | 'status3xx' | 'status4xx' | 'status5xx' | 'statusOther';

function statusBucket(status: number | undefined): StatusBucket {
    if (status === undefined) return 'statusOther';
    if (status >= 200 && status < 300) return 'status2xx';
    if (status >= 300 && status < 400) return 'status3xx';
    if (status >= 400 && status < 500) return 'status4xx';
    if (status >= 500 && status < 600) return 'status5xx';
    return 'statusOther';
}

export function aggregateEntries(entries: ParsedAccessEntry[], partial = false): DailyStatsAggregate {
    const agg: DailyStatsAggregate = {
        count: 0, uniqueIps: 0, totalBytes: 0,
        status2xx: 0, status3xx: 0, status4xx: 0, status404: 0, status5xx: 0, statusOther: 0,
        staticFiles: 0,
        topUrls: [], topIps: [], topReferers: [], topUserAgents: [], hourCounts: [], partial
    };
    const ips = new Set<string>();
    const timestamps: Date[] = [];

    for (const e of entries) {
        agg.count++;
        if (e.ip) ips.add(e.ip);
        if (typeof e.size === 'number') agg.totalBytes += e.size;
        if (isStaticFileUrl(e.url)) agg.staticFiles++;
        const ts = e.timestamp instanceof Date ? e.timestamp : (e.timestamp ? new Date(e.timestamp) : null);
        if (ts && !Number.isNaN(ts.getTime())) timestamps.push(ts);

        const bucket = statusBucket(e.status);
        agg[bucket]++;
        if (bucket === 'status4xx' && e.status === 404) agg.status404++;
    }

    agg.uniqueIps = ips.size;
    agg.hourCounts = utcHourCounts(timestamps);
    agg.topUrls = computeTop(entries, 'urls', TOP_N);
    agg.topIps = computeTop(entries, 'ips', TOP_N);
    agg.topReferers = computeTop(entries, 'referrer', TOP_N);
    agg.topUserAgents = computeTop(entries, 'ua', TOP_N);
    return agg;
}

/** null stays null (never filled); anything unreadable counts as "no hourly data". */
function parseHourCounts(json: string | null): number[] | null {
    if (json === null) return null;
    try {
        const parsed = JSON.parse(json);
        return Array.isArray(parsed) && parsed.length === 24 && parsed.every((n) => typeof n === 'number') ? parsed : [];
    } catch { return []; }
}

export class LogAnalyticsRollupService {
    private timer: ReturnType<typeof setInterval> | null = null;
    private running = false;
    private readonly reader = new IncrementalDayReader();

    start(): void {
        if (this.timer) return;
        setTimeout(() => this.sync(), 10_000);
        this.timer = setInterval(() => this.sync(), ROLLUP_INTERVAL_MS);
    }

    stop(): void {
        if (this.timer) { clearInterval(this.timer); this.timer = null; }
    }

    async sync(): Promise<void> {
        if (this.running) return;
        this.running = true;
        const startedAt = Date.now();
        this.reader.beginCycle();
        try {
            for (const machineId of [LOCAL_MACHINE_ID, ...remoteLogStore.listMachines().map((machine) => machine.id)]) {
                for (const pluginId of LOG_SOURCE_PLUGINS) {
                    await this.rollupDay(pluginId, 0, machineId); // today
                    await this.rollupPastDays(pluginId, machineId);
                }
            }
        } catch (e) {
            logger.error('LogAnalyticsRollup', `Sync failed: ${e instanceof Error ? e.message : String(e)}`);
        } finally {
            this.reader.endCycle();
            this.running = false;
            logger.debug('LogAnalyticsRollup', `Cycle done in ${Date.now() - startedAt} ms (${this.reader.size} cached files)`);
        }
    }

    /**
     * Yesterday absorbs lines written around midnight, and a machine that was cut off sends the
     * lines of the days it missed. Once a pass has run well after the last lines came, a day is
     * final: rereading it every 15 min all day only cost CPU.
     */
    private async rollupPastDays(pluginId: string, machineId: string): Promise<void> {
        const gap = machineId === LOCAL_MACHINE_ID ? null : remoteLogStore.lastGapOf(machineId);
        const missedDays = gap ? Math.ceil((dayBounds(0).start.getTime() - gap.from) / DAY_MS) : 1;
        for (let daysAgo = 1; daysAgo <= Math.min(Math.max(missedDays, 1), MAX_LATE_DAYS); daysAgo++) {
            const { end, label } = dayBounds(daysAgo);
            const isLate = gap !== null && gap.from < end.getTime() + FINAL_AFTER_MS && gap.to > end.getTime();
            const lastLines = isLate ? gap.to : end.getTime();
            const row = this.storedDay(label, pluginId, machineId);
            if (!row || row.updated_at * 1000 < lastLines + FINAL_AFTER_MS) await this.rollupDay(pluginId, daysAgo, machineId);
        }
    }

    private storedDay(date: string, pluginId: string, machineId: string): { updated_at: number; count: number } | undefined {
        return getDatabase()
            .prepare('SELECT updated_at, count FROM log_daily_stats WHERE date = ? AND plugin_id = ? AND machine_id = ?')
            .get(date, pluginId, machineId) as { updated_at: number; count: number } | undefined;
    }

    private async rollupDay(pluginId: string, daysAgo: number, machineId: string): Promise<void> {
        const { start, end, label } = dayBounds(daysAgo);
        try {
            const { entries, completeAfter } = await this.reader.collect(pluginId, start, end, label, machineId);
            const agg = aggregateEntries(entries, completeAfter !== undefined);
            // Part of an older day may have been removed since it was counted, and a day too large
            // to be read again after a restart had a better count before
            if ((daysAgo > 1 || agg.partial) && (this.storedDay(label, pluginId, machineId)?.count ?? 0) > agg.count) {
                this.markChecked(label, pluginId, machineId, agg.partial);
                return;
            }
            this.upsert(label, pluginId, agg, machineId);
        } catch (e) {
            logger.warn('LogAnalyticsRollup', `Rollup failed for ${pluginId} on ${label}: ${e instanceof Error ? e.message : String(e)}`);
        }
    }

    /** Keeps the totals of a day, checked again now */
    private markChecked(date: string, pluginId: string, machineId: string, partial: boolean): void {
        getDatabase()
            .prepare("UPDATE log_daily_stats SET updated_at = strftime('%s','now'), partial = MAX(partial, ?) WHERE date = ? AND plugin_id = ? AND machine_id = ?")
            .run(Number(partial), date, pluginId, machineId);
    }

    private upsert(date: string, pluginId: string, agg: DailyStatsAggregate, machineId: string = LOCAL_MACHINE_ID): void {
        getDatabase().prepare(`
            INSERT INTO log_daily_stats
                (date, plugin_id, machine_id, count, unique_ips, total_bytes, status_2xx, status_3xx, status_4xx, status_404, status_5xx, status_other,
                 static_files, top_urls, top_ips, top_referers, top_user_agents, hour_counts, partial, updated_at)
            VALUES (@date, @pluginId, @machineId, @count, @uniqueIps, @totalBytes, @status2xx, @status3xx, @status4xx, @status404, @status5xx, @statusOther,
                 @staticFiles, @topUrls, @topIps, @topReferers, @topUserAgents, @hourCounts, @partial, strftime('%s','now'))
            ON CONFLICT(date, plugin_id, machine_id) DO UPDATE SET
                count = excluded.count,
                unique_ips = excluded.unique_ips,
                total_bytes = excluded.total_bytes,
                status_2xx = excluded.status_2xx,
                status_3xx = excluded.status_3xx,
                status_4xx = excluded.status_4xx,
                status_404 = excluded.status_404,
                status_5xx = excluded.status_5xx,
                status_other = excluded.status_other,
                static_files = excluded.static_files,
                top_urls = excluded.top_urls,
                top_ips = excluded.top_ips,
                top_referers = excluded.top_referers,
                top_user_agents = excluded.top_user_agents,
                hour_counts = excluded.hour_counts,
                partial = excluded.partial,
                updated_at = excluded.updated_at
        `).run({
            date, pluginId, machineId,
            count: agg.count, uniqueIps: agg.uniqueIps, totalBytes: agg.totalBytes,
            status2xx: agg.status2xx, status3xx: agg.status3xx, status4xx: agg.status4xx, status404: agg.status404,
            status5xx: agg.status5xx, statusOther: agg.statusOther, staticFiles: agg.staticFiles,
            topUrls: JSON.stringify(agg.topUrls), topIps: JSON.stringify(agg.topIps),
            topReferers: JSON.stringify(agg.topReferers), topUserAgents: JSON.stringify(agg.topUserAgents),
            hourCounts: JSON.stringify(agg.hourCounts),
            partial: Number(agg.partial)
        });
    }

    /**
     * Stores what a raw scan found for a past day (older than yesterday, which the timer
     * keeps refreshing), so the calendar reads it from the database next time:
     * - no row yet: the whole day aggregate (also a zero day: "checked, nothing found");
     * - row written before v0.18.8 (hour_counts NULL): only its hourly counts, '[]' when the
     *   raw logs of that day are gone, so the row's own totals are never overwritten.
     */
    backfillDay(date: string, pluginId: string, entries: ParsedAccessEntry[], machineId: string = LOCAL_MACHINE_ID, partial = false): void {
        const db = getDatabase();
        const existing = db.prepare('SELECT hour_counts FROM log_daily_stats WHERE date = ? AND plugin_id = ? AND machine_id = ?')
            .get(date, pluginId, machineId) as { hour_counts: string | null } | undefined;
        if (!existing) {
            this.upsert(date, pluginId, aggregateEntries(entries, partial), machineId);
            return;
        }
        if (existing.hour_counts !== null) return;
        const hours = entries.length > 0 ? JSON.stringify(aggregateEntries(entries).hourCounts) : '[]';
        db.prepare('UPDATE log_daily_stats SET hour_counts = ?, partial = MAX(partial, ?) WHERE date = ? AND plugin_id = ? AND machine_id = ? AND hour_counts IS NULL')
            .run(hours, Number(partial), date, pluginId, machineId);
    }

    /** Rows the calendar needs (count, unique IPs, hourly counts) for some plugins over an inclusive date range. */
    static getCalendarRows(pluginIds: string[], fromDate: string, toDate: string, machineId: string = LOCAL_MACHINE_ID): CalendarRollupRow[] {
        if (pluginIds.length === 0) return [];
        const placeholders = pluginIds.map(() => '?').join(', ');
        const rows = getDatabase().prepare(`
            SELECT date, plugin_id, count, unique_ips, hour_counts, partial FROM log_daily_stats
            WHERE machine_id = ? AND plugin_id IN (${placeholders}) AND date >= ? AND date <= ?
        `).all(machineId, ...pluginIds, fromDate, toDate) as { date: string; plugin_id: string; count: number; unique_ips: number; hour_counts: string | null; partial: number }[];
        return rows.map((r) => ({
            date: r.date,
            pluginId: r.plugin_id,
            count: r.count,
            uniqueIps: r.unique_ips,
            hourCounts: parseHourCounts(r.hour_counts),
            partial: r.partial === 1
        }));
    }

    /** Read rollup rows for a plugin filter (or all plugins) over an inclusive date range. */
    static getDailyStats(pluginId: string | undefined, fromDate: string, toDate: string, machineId: string = LOCAL_MACHINE_ID): DailyStatsRow[] {
        const db = getDatabase();
        const rows = (
            pluginId && pluginId !== 'all'
                ? db.prepare(`
                    SELECT date, plugin_id, count, unique_ips, total_bytes, status_2xx, status_3xx, status_4xx, status_404, status_5xx, status_other,
                           static_files, top_urls, top_ips, top_referers, top_user_agents, partial
                    FROM log_daily_stats WHERE machine_id = ? AND plugin_id = ? AND date >= ? AND date <= ? ORDER BY date ASC
                `).all(machineId, pluginId, fromDate, toDate)
                : db.prepare(`
                    SELECT date, plugin_id, count, unique_ips, total_bytes, status_2xx, status_3xx, status_4xx, status_404, status_5xx, status_other,
                           static_files, top_urls, top_ips, top_referers, top_user_agents, partial
                    FROM log_daily_stats WHERE machine_id = ? AND date >= ? AND date <= ? ORDER BY date ASC
                `).all(machineId, fromDate, toDate)
        ) as {
            date: string; plugin_id: string; count: number; unique_ips: number; total_bytes: number;
            status_2xx: number; status_3xx: number; status_4xx: number; status_404: number; status_5xx: number; status_other: number;
            static_files: number; top_urls: string; top_ips: string; top_referers: string; top_user_agents: string; partial: number;
        }[];

        const parseTop = (json: string): AnalyticsTopItem[] => {
            try {
                const parsed = JSON.parse(json);
                return Array.isArray(parsed) ? parsed as AnalyticsTopItem[] : [];
            } catch { return []; }
        };

        return rows.map((r) => ({
            date: r.date, pluginId: r.plugin_id, count: r.count, uniqueIps: r.unique_ips, totalBytes: r.total_bytes,
            status2xx: r.status_2xx, status3xx: r.status_3xx, status4xx: r.status_4xx, status404: r.status_404,
            status5xx: r.status_5xx, statusOther: r.status_other, staticFiles: r.static_files,
            topUrls: parseTop(r.top_urls), topIps: parseTop(r.top_ips),
            topReferers: parseTop(r.top_referers), topUserAgents: parseTop(r.top_user_agents), partial: r.partial === 1
        }));
    }
}

export const logAnalyticsRollupService = new LogAnalyticsRollupService();
