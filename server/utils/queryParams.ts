/**
 * Bounded integer query parameters (fail2ban stats routes): both ends clamped, so a negative
 * `limit` never reaches SQLite (LIMIT -1 = no limit) and cache keys stay a bounded set.
 */

/** Integer query parameter within [min, max]; `fallback` when missing or not a number. */
export function intQuery(raw: unknown, fallback: number, min: number, max: number): number {
    const n = Number.parseInt(String(raw ?? ''), 10);
    if (Number.isNaN(n)) return fallback;
    return Math.min(max, Math.max(min, n));
}

/** Longest period the stats routes distinguish; longer (or <= 0) means all time. */
export const MAX_PERIOD_DAYS = 3650;

/**
 * Period in days for the cached stats routes: 0 = all time (also for negative values or more
 * than MAX_PERIOD_DAYS, which those routes already treated as all time). Keeps the route cache
 * keys bounded: a raw integer per request created a new, never-evicted cache entry each time.
 */
export function daysQuery(raw: unknown, fallback: number): number {
    const n = Number.parseInt(String(raw ?? ''), 10);
    if (Number.isNaN(n)) return fallback;
    return n <= 0 || n > MAX_PERIOD_DAYS ? 0 : n;
}
