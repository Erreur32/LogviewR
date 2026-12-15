/** Lines read for format detection: 50 by default, 1..1000 whatever the body says */
export function detectSampleSize(raw: unknown): number {
    let n = Number.NaN;
    if (typeof raw === 'number') n = raw;
    else if (typeof raw === 'string') n = Number.parseInt(raw, 10);
    if (!Number.isFinite(n) || n <= 0) return 50;
    return Math.min(Math.floor(n), 1000);
}
