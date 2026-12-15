/**
 * Short cache of GET /api/log-viewer/plugins/:id/stats: the header and the dashboard ask for
 * them on every page load. Cleared when a plugin's settings are saved.
 */

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; result: unknown }>();

export function getCachedPluginStats(key: string): unknown | undefined {
    const hit = cache.get(key);
    return hit && Date.now() - hit.at < TTL_MS ? hit.result : undefined;
}

export function setCachedPluginStats(key: string, result: unknown): void {
    cache.set(key, { at: Date.now(), result });
}

export function clearPluginStatsCache(): void {
    cache.clear();
}
