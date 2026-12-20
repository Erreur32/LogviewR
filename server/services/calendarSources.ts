/**
 * Pure helpers for the Log analytics calendar: decide which days come from the daily rollup
 * (`log_daily_stats`) and which need a raw log scan, then merge both into day buckets and
 * hourly counts. No database or file access here, so it can be unit tested directly.
 *
 * Days and hours are UTC (same as the rollup). Hour-of-day / day-of-week grids are built
 * from hourly buckets converted to the server's local time, like the raw-scan path did.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** One rollup row as the calendar needs it. `hourCounts`: null = never filled, [] = no hourly data, else 24 UTC hours. */
export interface CalendarRollupRow {
    date: string;
    pluginId: string;
    count: number;
    uniqueIps: number;
    hourCounts: number[] | null;
    /** The logs of that day were too large to be counted entirely */
    partial?: boolean;
}

/** Raw log line reduced to what the calendar uses. */
export interface CalendarRawEntry {
    timestamp: Date;
    ip?: string;
}

export interface CalendarDayBucket {
    label: string;
    count: number;
    uniqueVisitors: number;
}

export interface HourlyCount {
    /** Start of the UTC hour, in ms */
    tsMs: number;
    count: number;
}

export function utcDayKey(d: Date): string {
    return d.toISOString().slice(0, 10);
}

/** Every UTC day (YYYY-MM-DD) from `from` to `to`, both included. */
export function listUtcDays(from: Date, to: Date): string[] {
    const days: string[] = [];
    const day = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
    const end = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
    while (day.getTime() <= end) {
        days.push(utcDayKey(day));
        day.setTime(day.getTime() + DAY_MS);
    }
    return days;
}

/** A rollup row is usable for the calendar once its hourly counts were filled. */
function isComplete(row: CalendarRollupRow | undefined): boolean {
    return !!row && row.hourCounts !== null;
}

/**
 * Days that need a raw log scan: every day for which at least one plugin has no complete
 * rollup row, plus today when `liveToday` (the rollup of today lags up to 15 min).
 */
export function daysNeedingRawScan(days: string[], pluginIds: string[], rows: CalendarRollupRow[], today: string, liveToday = false): Set<string> {
    const byKey = new Map(rows.map((r) => [`${r.date}|${r.pluginId}`, r]));
    const missing = new Set<string>();
    for (const day of days) {
        if ((liveToday && day === today) || pluginIds.some((p) => !isComplete(byKey.get(`${day}|${p}`)))) missing.add(day);
    }
    return missing;
}

/**
 * Merges rollup rows (days not in `rawDays`) and raw entries (days in `rawDays`) into one
 * bucket per day and hourly counts. Visitors from the rollup are summed across plugins
 * (an IP seen by two plugins counts twice): `visitorsApproximate` says when that happened.
 */
export function mergeCalendarSources(
    days: string[],
    rawDays: Set<string>,
    rows: CalendarRollupRow[],
    rawEntries: CalendarRawEntry[]
): { buckets: CalendarDayBucket[]; hourly: HourlyCount[]; visitorsApproximate: boolean } {
    const counts = new Map<string, number>();
    const visitors = new Map<string, number>();
    const hourly = new Map<number, number>();
    const rollupPluginsPerDay = new Map<string, number>();
    const window = new Set(days);

    for (const row of rows) {
        if (!window.has(row.date) || rawDays.has(row.date)) continue;
        counts.set(row.date, (counts.get(row.date) ?? 0) + row.count);
        visitors.set(row.date, (visitors.get(row.date) ?? 0) + row.uniqueIps);
        rollupPluginsPerDay.set(row.date, (rollupPluginsPerDay.get(row.date) ?? 0) + 1);
        if (row.hourCounts?.length === 24) {
            const dayStart = Date.parse(`${row.date}T00:00:00Z`);
            row.hourCounts.forEach((n, h) => {
                if (n > 0) hourly.set(dayStart + h * 3_600_000, (hourly.get(dayStart + h * 3_600_000) ?? 0) + n);
            });
        }
    }

    const rawIps = new Map<string, Set<string>>();
    for (const e of rawEntries) {
        const day = utcDayKey(e.timestamp);
        if (!rawDays.has(day) || !window.has(day)) continue;
        counts.set(day, (counts.get(day) ?? 0) + 1);
        if (e.ip) {
            let set = rawIps.get(day);
            if (!set) rawIps.set(day, (set = new Set()));
            set.add(e.ip);
        }
        const hourStart = Math.floor(e.timestamp.getTime() / 3_600_000) * 3_600_000;
        hourly.set(hourStart, (hourly.get(hourStart) ?? 0) + 1);
    }
    for (const [day, set] of rawIps) visitors.set(day, set.size);

    return {
        buckets: days.map((label) => ({ label, count: counts.get(label) ?? 0, uniqueVisitors: visitors.get(label) ?? 0 })),
        hourly: [...hourly].map(([tsMs, count]) => ({ tsMs, count })),
        visitorsApproximate: [...rollupPluginsPerDay.values()].some((n) => n > 1)
    };
}

/** Monday = 0 ... Sunday = 6, local time */
function localDayIdx(d: Date): number {
    const js = d.getDay();
    return js === 0 ? 6 : js - 1;
}

/** Hour x day grids over the window, the last 7 days and the last 24 h, from hourly counts. */
export function buildHourlyGrids(hourly: HourlyCount[], nowMs: number): {
    hourDayGrid: number[][];
    live7dHourDayGrid: number[][];
    live24hHourOfDay: number[];
    live24hDayOfWeek: number[];
} {
    const grid = () => Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
    const hourDayGrid = grid();
    const live7dHourDayGrid = grid();
    const live24hHourOfDay = new Array<number>(24).fill(0);
    const live24hDayOfWeek = new Array<number>(7).fill(0);
    const cut24h = nowMs - DAY_MS;
    const cut7d = nowMs - 7 * DAY_MS;

    for (const { tsMs, count } of hourly) {
        const d = new Date(tsMs);
        const dayIdx = localDayIdx(d);
        const hour = d.getHours();
        hourDayGrid[dayIdx][hour] += count;
        // An hour bucket counts as recent when it ends after the cut-off
        if (tsMs + 3_600_000 > cut7d) {
            live7dHourDayGrid[dayIdx][hour] += count;
            if (tsMs + 3_600_000 > cut24h) {
                live24hHourOfDay[hour] += count;
                live24hDayOfWeek[dayIdx] += count;
            }
        }
    }
    return { hourDayGrid, live7dHourDayGrid, live24hHourOfDay, live24hDayOfWeek };
}

/** UTC hour (0-23) histogram of entries, stored with each rollup row. */
export function utcHourCounts(timestamps: Date[]): number[] {
    const hours = new Array<number>(24).fill(0);
    for (const t of timestamps) hours[t.getUTCHours()]++;
    return hours;
}
