/**
 * BanviewR client
 *
 * Read-only bridge to a BanviewR instance (fail2ban web UI, multi-host). LogviewR never changes
 * fail2ban through it: only GET routes from a fixed allow-list are forwarded, with a token that
 * should carry BanviewR's `read` scope. The token stays on the server, the browser never sees it.
 *
 * BanviewR answers { success: true, result: { ok: true, ...fields } } and reports errors with
 * HTTP 200 too: { success: true, result: { ok: false, code, error } }.
 */

import { isIP } from 'node:net';
import { AppConfigRepository } from '../database/models/AppConfig.js';
import { PluginConfigRepository } from '../database/models/PluginConfig.js';
import { logger } from '../utils/logger.js';

const CONFIG_KEY = 'banviewr_config';
/** Plugin id in Settings > Plugins: its plugin_configs row holds the on/off switch */
export const BANVIEWR_PLUGIN_ID = 'banviewr';
const REQUEST_TIMEOUT_MS = 8000;
const MAX_CACHE_ENTRIES = 500;

export interface BanviewrConfig {
    enabled: boolean;
    /** Base URL of the BanviewR UI, e.g. https://banviewr.example.lan (the API lives under /api) */
    url: string;
    /** API token, `read` scope expected */
    token: string;
}

/** What the browser may see: never the token itself */
export interface BanviewrPublicConfig {
    enabled: boolean;
    url: string;
    hasToken: boolean;
    tokenHint: string;
}

export interface BanviewrError { ok: false; code: string; error: string }
export type BanviewrResult<T = Record<string, unknown>> = { ok: true; data: T } | BanviewrError;

/** Type guard: the project does not run in strict mode, so `!r.ok` does not narrow the union */
export function isBanviewrError<T>(r: BanviewrResult<T>): r is BanviewrError {
    return r.ok === false;
}

const DEFAULT_CONFIG: BanviewrConfig = { enabled: false, url: '', token: '' };

// ── Config ───────────────────────────────────────────────────────────────────

/** Shape of a BanviewR API token: "bvr_" then the secret (about 47 characters in all) */
export function isBanviewrToken(token: string): boolean {
    return /^bvr_[\w-]{20,}$/.test(token);
}

export function getBanviewrConfig(): BanviewrConfig {
    const envUrl = process.env.BANVIEWR_URL?.trim();
    const envToken = process.env.BANVIEWR_TOKEN?.trim();
    let stored: Partial<BanviewrConfig> = {};
    const raw = AppConfigRepository.get(CONFIG_KEY);
    if (raw) {
        try {
            stored = JSON.parse(raw) as Partial<BanviewrConfig>;
        } catch {
            logger.warn('BanviewR', 'Stored config is not valid JSON, ignored');
        }
    }
    const config: BanviewrConfig = { ...DEFAULT_CONFIG, ...stored };
    // Environment wins, so a compose file can pin the connection
    if (envUrl) config.url = envUrl;
    if (envToken) config.token = envToken;
    if (envUrl && envToken && stored.enabled === undefined) config.enabled = true;
    // Since 0.17.1 BanviewR is a plugin: its plugin row holds on/off. The flag stored above
    // is only used until that row exists (first start after an upgrade).
    const row = PluginConfigRepository.findByPluginId(BANVIEWR_PLUGIN_ID);
    if (row) config.enabled = row.enabled;
    return config;
}

export function toPublicConfig(config: BanviewrConfig): BanviewrPublicConfig {
    return {
        enabled: config.enabled,
        url: config.url,
        hasToken: config.token.length > 0,
        tokenHint: config.token.length > 8 ? `…${config.token.slice(-4)}` : '',
    };
}

/** Returns an error message, or null when the URL can be used */
export function validateBanviewrUrl(url: string): string | null {
    if (url === '') return null;
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        return 'Invalid URL';
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'Only http and https are allowed';
    if (parsed.username || parsed.password) return 'Credentials in the URL are not allowed, use the token field';
    if (parsed.search || parsed.hash) return 'No query string or fragment expected';
    return null;
}

/** Drops trailing slashes without a regex (a `/\/+$/` scan backtracks on long inputs) */
function trimTrailingSlashes(value: string): string {
    let end = value.length;
    while (end > 0 && value[end - 1] === '/') end--;
    return value.slice(0, end);
}

export function normalizeBanviewrUrl(url: string): string {
    const trimmed = trimTrailingSlashes(url.trim());
    return trimmed.endsWith('/api') ? trimmed.slice(0, -4) : trimmed;
}

export function saveBanviewrConfig(patch: { enabled?: boolean; url?: string; token?: string; clearToken?: boolean }): BanviewrConfig {
    const current = getBanviewrConfig();
    const next: BanviewrConfig = {
        enabled: patch.enabled ?? current.enabled,
        url: patch.url === undefined ? current.url : normalizeBanviewrUrl(patch.url),
        token: current.token,
    };
    if (patch.clearToken) next.token = '';
    else if (patch.token) next.token = patch.token.trim();
    AppConfigRepository.set(CONFIG_KEY, JSON.stringify(next));
    if (patch.enabled !== undefined) {
        const row = PluginConfigRepository.findByPluginId(BANVIEWR_PLUGIN_ID);
        PluginConfigRepository.upsert({ pluginId: BANVIEWR_PLUGIN_ID, enabled: patch.enabled, settings: row?.settings ?? {} });
    }
    clearBanviewrCache();
    return next;
}

export function isBanviewrReady(config: BanviewrConfig = getBanviewrConfig()): boolean {
    return config.enabled && config.url !== '' && config.token !== '';
}

// ── Allow-list of forwarded reads ────────────────────────────────────────────

const HOST_ID = String.raw`\d{1,9}`;
const IP_SEGMENT = '[0-9a-fA-F.:]{2,45}';

/** Every BanviewR path LogviewR may read, with its cache lifetime in seconds */
const READ_ROUTES: Array<{ pattern: RegExp; ttl: number }> = [
    { pattern: /^\/health$/, ttl: 30 },
    { pattern: /^\/hosts$/, ttl: 30 },
    // Live reads: BanviewR asks every fail2ban (socket or agent), keep them at 60 s
    { pattern: /^\/all\/bans$/, ttl: 60 },
    { pattern: /^\/all\/jails$/, ttl: 60 },
    // BanviewR's own SQLite: cheap
    { pattern: /^\/all\/(stats|history|threats)$/, ttl: 30 },
    { pattern: new RegExp(`^/hosts/${HOST_ID}/firewall$`), ttl: 60 },
    { pattern: new RegExp(`^/hosts/${HOST_ID}/firewall/sets(/entries)?$`), ttl: 60 },
    { pattern: new RegExp(`^/hosts/${HOST_ID}/(blocklists|blocklists/manual)$`), ttl: 60 },
    { pattern: new RegExp(`^/hosts/${HOST_ID}/(logs|attempts)$`), ttl: 15 },
    { pattern: new RegExp(`^/hosts/${HOST_ID}/ips/${IP_SEGMENT}/blocklists$`), ttl: 60 },
];

const QUERY_KEY = /^[a-zA-Z]{1,20}$/;
const MAX_QUERY_VALUE = 200;

const IP_IN_PATH = /^\/hosts\/\d+\/ips\/([^/]+)\/blocklists$/;

export function findReadRoute(path: string): { ttl: number } | null {
    // fetch() resolves dot segments: /hosts/1/ips/../x must not slip past the patterns
    if (path.split('/').some((seg) => seg === '.' || seg === '..')) return null;
    const ip = IP_IN_PATH.exec(path)?.[1];
    if (ip !== undefined && isIP(ip) === 0) return null;
    const route = READ_ROUTES.find((r) => r.pattern.test(path));
    return route ? { ttl: route.ttl } : null;
}

/**
 * Fields BanviewR gives a read token but LogviewR does not pass on to its own users:
 * a blocklist URL can carry a provider key in its query string.
 */
export function redactForClients(path: string, data: Record<string, unknown>): Record<string, unknown> {
    if (!path.endsWith('/blocklists') || !Array.isArray(data.blocklists)) return data;
    return {
        ...data,
        blocklists: (data.blocklists as Array<Record<string, unknown>>).map(({ url: _url, ...rest }) => rest),
    };
}

/** Keeps only plain query keys and short values, so the forwarded URL stays predictable */
export function sanitizeQuery(query: Record<string, unknown>): URLSearchParams {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
        if (!QUERY_KEY.test(key)) continue;
        const values = Array.isArray(value) ? value : [value];
        for (const v of values.slice(0, 4)) {
            if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') continue;
            const s = String(v);
            if (s.length <= MAX_QUERY_VALUE) params.append(key, s);
        }
    }
    params.sort();
    return params;
}

// ── Cache ────────────────────────────────────────────────────────────────────

const cache = new Map<string, { expires: number; value: BanviewrResult }>();

export function clearBanviewrCache(): void {
    cache.clear();
}

function cacheGet(key: string): BanviewrResult | null {
    const hit = cache.get(key);
    if (!hit) return null;
    if (hit.expires < Date.now()) {
        cache.delete(key);
        return null;
    }
    return hit.value;
}

function cacheSet(key: string, value: BanviewrResult, ttlSeconds: number): void {
    if (cache.size >= MAX_CACHE_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, { expires: Date.now() + ttlSeconds * 1000, value });
}

// ── Requests ─────────────────────────────────────────────────────────────────

async function rawGet(config: BanviewrConfig, path: string, params: URLSearchParams, withToken: boolean): Promise<BanviewrResult> {
    const qs = params.toString();
    const search = qs ? `?${qs}` : '';
    const url = `${config.url}/api${path}${search}`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (withToken) headers.Authorization = `Bearer ${config.token}`;
    try {
        const response = await fetch(url, { headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), redirect: 'error' });
        const body = (await response.json().catch(() => null)) as
            | { success?: boolean; result?: { ok?: boolean; code?: string; error?: string } & Record<string, unknown>; error?: { code?: string; message?: string } }
            | null;
        if (!body || typeof body !== 'object') {
            return { ok: false, code: 'INVALID_RESPONSE', error: `BanviewR answered HTTP ${response.status} without JSON` };
        }
        if (body.success && body.result && body.result.ok !== false) {
            return { ok: true, data: body.result };
        }
        const code = body.result?.code ?? body.error?.code ?? `HTTP_${response.status}`;
        const error = body.result?.error ?? body.error?.message ?? 'BanviewR refused the request';
        return { ok: false, code, error };
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
        return { ok: false, code: timedOut ? 'TIMEOUT' : 'UNREACHABLE', error: message };
    }
}

/**
 * GET an allow-listed BanviewR path. Results (errors included) are cached for the route's TTL,
 * so polling pages and many browser tabs cost BanviewR one request per window.
 */
export async function banviewrGet<T = Record<string, unknown>>(
    path: string,
    query: Record<string, unknown> = {},
    options: { config?: BanviewrConfig; noCache?: boolean } = {},
): Promise<BanviewrResult<T>> {
    const config = options.config ?? getBanviewrConfig();
    if (!config.url) return { ok: false, code: 'NOT_CONFIGURED', error: 'BanviewR URL is not set' };
    const route = findReadRoute(path);
    if (!route) return { ok: false, code: 'NOT_ALLOWED', error: 'This BanviewR route is not readable from LogviewR' };
    const isHealth = path === '/health';
    if (!isHealth && !isBanviewrReady(config)) {
        return { ok: false, code: 'NOT_CONFIGURED', error: 'BanviewR integration is disabled or has no token' };
    }
    const params = sanitizeQuery(query);
    const key = `${config.url}${path}?${params.toString()}`;
    if (!options.noCache) {
        const hit = cacheGet(key);
        if (hit) return hit as BanviewrResult<T>;
    }
    const result = await rawGet(config, path, params, !isHealth);
    if (isBanviewrError(result)) logger.debug('BanviewR', `GET ${path} failed: ${result.code}`);
    // Errors are kept shorter, so a BanviewR restart does not stay visible for a full window
    if (!options.noCache) cacheSet(key, result, result.ok ? route.ttl : Math.min(route.ttl, 10));
    return result as BanviewrResult<T>;
}

// ── Derived reads ────────────────────────────────────────────────────────────

interface LocatedBan {
    ip: string;
    jail: string;
    bannedAt: string;
    bantime: number;
    failures: number;
    hostId?: number;
    geo: Record<string, unknown> | null;
    safe?: string | null;
}

/** Active bans per address (jails that hold it), for the "banned" badges of the log viewer */
export async function getBannedIpSet(): Promise<BanviewrResult<{ bans: Record<string, string[]>; unreachable: unknown[] }>> {
    const res = await banviewrGet<{ bans: LocatedBan[]; unreachable: unknown[] }>('/all/bans');
    if (isBanviewrError(res)) return res;
    const bans: Record<string, string[]> = {};
    for (const b of res.data.bans ?? []) {
        const jails = bans[b.ip] ?? (bans[b.ip] = []);
        if (!jails.includes(b.jail)) jails.push(b.jail);
    }
    return { ok: true, data: { bans, unreachable: res.data.unreachable ?? [] } };
}

/** Everything BanviewR knows about one address: history, active bans and blocklists holding it */
export async function getIpSummary(ip: string): Promise<BanviewrResult<{
    ip: string;
    history: LocatedBan[];
    active: LocatedBan[];
    blocklists: Array<{ hostId: number; result: Record<string, unknown> }>;
}>> {
    if (isIP(ip) === 0) return { ok: false, code: 'VALIDATION', error: 'Not an IP address' };
    const [history, bans, hosts] = await Promise.all([
        banviewrGet<{ bans: LocatedBan[] }>('/all/history', { ip, limit: 200 }),
        banviewrGet<{ bans: LocatedBan[] }>('/all/bans'),
        banviewrGet<{ hosts: Array<{ id: number }> }>('/hosts'),
    ]);
    if (isBanviewrError(history)) return history;
    const active = bans.ok ? (bans.data.bans ?? []).filter((b) => b.ip === ip) : [];
    const hostIds = hosts.ok ? (hosts.data.hosts ?? []).map((h) => h.id).slice(0, 20) : [];
    const lists = await Promise.all(hostIds.map(async (hostId) => {
        const res = await banviewrGet(`/hosts/${hostId}/ips/${ip}/blocklists`);
        return res.ok ? { hostId, result: res.data } : null;
    }));
    return {
        ok: true,
        data: {
            ip,
            history: history.data.bans ?? [],
            active,
            blocklists: lists.filter((l): l is { hostId: number; result: Record<string, unknown> } => l !== null),
        },
    };
}

/** Connection test for the settings page: health (public) then an authenticated read */
export async function testBanviewrConnection(config: BanviewrConfig): Promise<{
    ok: boolean;
    version?: string;
    readOnly?: boolean;
    hosts?: number;
    error?: string;
    code?: string;
}> {
    const urlError = validateBanviewrUrl(config.url);
    if (urlError || !config.url) return { ok: false, code: 'VALIDATION', error: urlError ?? 'URL is required' };
    const health = await banviewrGet<{ version: string; readOnly: boolean }>('/health', {}, { config, noCache: true });
    if (isBanviewrError(health)) return { ok: false, code: health.code, error: health.error };
    if (!config.token) {
        return { ok: false, code: 'NO_TOKEN', error: 'BanviewR answers, but no token is set', version: health.data.version };
    }
    const hosts = await banviewrGet<{ hosts: unknown[] }>('/hosts', {}, { config: { ...config, enabled: true }, noCache: true });
    if (isBanviewrError(hosts)) {
        return { ok: false, code: hosts.code, error: hosts.error, version: health.data.version, readOnly: health.data.readOnly };
    }
    return { ok: true, version: health.data.version, readOnly: health.data.readOnly, hosts: hosts.data.hosts?.length ?? 0 };
}
