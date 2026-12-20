/**
 * Favicon service
 *
 * Fetches a domain's favicon straight from the site itself (no third-party
 * favicon service), so LAN-only domains (NPM hosts, *.lan, private IPs) get
 * their real icon and no domain name leaves the network.
 *
 * Fetch is deliberately narrow: hostname only (no IP literal, no port, no path),
 * GET only, redirects and <link rel="icon"> targets must stay on the same base
 * domain (last two labels), image/* responses only, size and time capped.
 * Certificates are verified; a host whose certificate fails is retried over http.
 */

import * as http from 'node:http';
import * as https from 'node:https';
import * as dns from 'node:dns';
import * as net from 'node:net';

const TIMEOUT_MS = 3000;
const MAX_ICON_BYTES = 200 * 1024;
const MAX_HTML_BYTES = 256 * 1024;
const MAX_REDIRECTS = 3;
/** Declared icons tried per page, and time for a whole lookup: the page decides neither. */
const MAX_DECLARED_ICONS = 4;
const LOOKUP_MS = 12_000;
const HIT_TTL_MS = 7 * 24 * 3600 * 1000;
const MISS_TTL_MS = 24 * 3600 * 1000;
/** A lookup cut by its deadline says little: tried again sooner than a real miss */
const CUT_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 1000;
/** Data URIs can reach ~270 KB each: cap total memory, not just the entry count. */
const MAX_CACHE_CHARS = 20 * 1024 * 1024;

/** '' = checked, nothing found (see the NULL vs '' rule). */
interface CacheEntry { dataUri: string; expires: number; }

const cache = new Map<string, CacheEntry>();
let cacheChars = 0;
const inFlight = new Map<string, Promise<string>>();

const HOSTNAME_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

/** Normalise and validate a domain; returns null when it is not a plain hostname. */
export function normalizeDomain(input: string): string | null {
    const d = input.trim().toLowerCase().replace(/\.$/, '');
    if (!HOSTNAME_RE.test(d)) return null;
    // Reject IP literals in every form the URL parser accepts (192.168.1.10, 127.0.1, 2130706433,
    // 0x7f.1...): Node never calls the guarded DNS lookup for an IP literal. A numeric last label
    // makes WHATWG URL read the host as IPv4; a host the parser rewrites is not a plain name.
    if (/^(?:\d+|0x[0-9a-f]*)$/.test(d.split('.').pop() ?? '')) return null;
    try {
        if (new URL(`http://${d}/`).hostname !== d) return null;
    } catch { return null; }
    return d;
}

/** Last two labels of a hostname (`nas.lan.example.fr` -> `example.fr`); no public suffix list. */
export function baseDomain(domain: string): string {
    return domain.split('.').slice(-2).join('.');
}

/**
 * True when `host` shares the base domain of `domain`: home32.example.fr may redirect
 * to nextcloud.lan.example.fr (common behind a LAN reverse proxy), not to another site.
 */
export function isSameSite(host: string, domain: string): boolean {
    const h = host.toLowerCase();
    const base = baseDomain(domain);
    return h === base || h.endsWith('.' + base);
}

/** Icon URLs declared in an HTML page, best first (rel=icon before apple-touch-icon). */
export function extractIconHrefs(html: string): string[] {
    const icons: string[] = [];
    const touch: string[] = [];
    // Bounded, and stopped by the next tag: an endless run of "<link" must not be read again from each one
    for (const tag of html.match(/<link\b[^<>]{0,2048}>/gi) ?? []) {
        const rel = /\brel\s*=\s*["']?([^"'>]+)/i.exec(tag)?.[1]?.toLowerCase() ?? '';
        const href = /\bhref\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1];
        if (!href) continue;
        if (/\bapple-touch-icon\b/.test(rel)) touch.push(href);
        else if (/\bicon\b/.test(rel)) icons.push(href);
    }
    return [...icons, ...touch];
}

const CLIENTS: Record<string, typeof http | typeof https> = { 'http:': http, 'https:': https };

/**
 * Addresses a favicon fetch must never reach, whatever the domain resolves to:
 * the host itself (loopback, unspecified), link-local (cloud metadata 169.254.169.254)
 * and multicast. LAN ranges stay allowed: fetching LAN sites is the point of the feature.
 */
export function isBlockedAddress(ip: string): boolean {
    let addr = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(addr);
    if (mapped) addr = mapped[1];
    if (net.isIPv4(addr)) {
        const [a, b] = addr.split('.').map(Number);
        return a === 0 || a === 127 || (a === 169 && b === 254) || a >= 224;
    }
    if (net.isIPv6(addr)) {
        return addr === '::' || addr === '::1' || /^fe[89ab]/.test(addr) || addr.startsWith('ff')
            || addr.startsWith('::ffff:'); // hex-form mapped IPv4: refuse rather than decode
    }
    return true;
}

/** DNS lookup used for every connection: checked at connect time, so DNS rebinding cannot slip past it. */
const guardedLookup: net.LookupFunction = (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
        if (err) { callback(err, '', 4); return; }
        const list = addresses as dns.LookupAddress[];
        if (list.length === 0 || list.some(a => isBlockedAddress(a.address))) {
            callback(Object.assign(new Error(`favicon: ${hostname} resolves to a blocked address`), { code: 'EBLOCKED' }), '', 4);
            return;
        }
        if (options.all) (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
        else callback(null, list[0].address, list[0].family);
    });
};

export interface FetchResult { status: number; contentType: string; body: Buffer; finalUrl?: URL; }

/** Same base domain, default port, http(s) */
function isFetchable(url: URL, domain: string): boolean {
    return url.protocol in CLIENTS && isSameSite(url.hostname, domain) && url.port === '' && !url.username && !url.password;
}

/** GET one URL, following same-base-domain redirects; null on error, timeout or oversize. */
function fetchUrl(url: URL, domain: string, maxBytes: number, signal: AbortSignal, redirects = 0): Promise<FetchResult | null> {
    return new Promise(resolve => {
        if (signal.aborted || !isFetchable(url, domain)) { resolve(null); return; }
        const lib = CLIENTS[url.protocol];
        // IP literal hosts skip the lookup hook entirely: check them here (redirect targets too)
        const literal = url.hostname.replace(/^\[|\]$/g, '');
        if (net.isIP(literal) !== 0 && isBlockedAddress(literal)) { resolve(null); return; }

        const req = lib.request(url, {
            method: 'GET',
            timeout: TIMEOUT_MS,
            signal,
            lookup: guardedLookup,
            headers: { 'User-Agent': 'LogviewR-favicon/1.0', Accept: '*/*' },
        }, res => {
            const status = res.statusCode ?? 0;
            if (status >= 300 && status < 400 && res.headers.location) {
                res.resume();
                if (redirects >= MAX_REDIRECTS) { resolve(null); return; }
                let next: URL;
                try { next = new URL(res.headers.location, url); } catch { resolve(null); return; }
                fetchUrl(next, domain, maxBytes, signal, redirects + 1).then(resolve, () => resolve(null));
                return;
            }
            const chunks: Buffer[] = [];
            let size = 0;
            res.on('data', (c: Buffer) => {
                size += c.length;
                if (size > maxBytes) { req.destroy(); resolve(null); return; }
                chunks.push(c);
            });
            res.on('end', () => resolve({
                finalUrl: url,
                status,
                contentType: String(res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase(),
                body: Buffer.concat(chunks),
            }));
            res.on('error', () => resolve(null));
        });
        req.on('timeout', () => { req.destroy(); resolve(null); });
        req.on('error', () => resolve(null));
        req.end();
    });
}

/** Sniff common icon formats when the server sends a vague content type. */
function sniffImageType(body: Buffer): string | null {
    if (body.length < 4) return null;
    if (body[0] === 0x00 && body[1] === 0x00 && body[2] === 0x01 && body[3] === 0x00) return 'image/x-icon';
    if (body[0] === 0x89 && body[1] === 0x50 && body[2] === 0x4e && body[3] === 0x47) return 'image/png';
    if (body[0] === 0xff && body[1] === 0xd8) return 'image/jpeg';
    if (body.subarray(0, 4).toString('ascii') === 'GIF8') return 'image/gif';
    if (body.subarray(0, 4).toString('ascii') === 'RIFF' && body.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
    return null;
}

/** Turn a response into a data URI, or null if it is not a usable image. */
export function toImageDataUri(r: FetchResult | null): string | null {
    if (r?.status !== 200 || r.body.length === 0) return null;
    const sniffed = sniffImageType(r.body);
    // SVG is never sniffed: it is only accepted when declared, and rendered via <img> (no script)
    const type = sniffed ?? (r.contentType === 'image/svg+xml' ? 'image/svg+xml' : null);
    if (!type) return null;
    return `data:${type};base64,${r.body.toString('base64')}`;
}

/** First usable icon declared by an HTML page, or null. */
async function iconFromPage(page: FetchResult, base: URL, domain: string, signal: AbortSignal): Promise<string | null> {
    if (page.status !== 200 || !page.contentType.includes('html')) return null;
    let tried = 0;
    for (const href of extractIconHrefs(page.body.toString('utf8'))) {
        if (tried >= MAX_DECLARED_ICONS || signal.aborted) break;
        let iconUrl: URL;
        try { iconUrl = new URL(href, page.finalUrl ?? base); } catch { continue; }
        // Embedded icons and those of other sites are never fetched: they do not count
        if (!isFetchable(iconUrl, domain)) continue;
        tried++;
        const uri = toImageDataUri(await fetchUrl(iconUrl, domain, MAX_ICON_BYTES, signal));
        if (uri) return uri;
    }
    return null;
}

async function resolveFavicon(domain: string, signal: AbortSignal): Promise<string> {
    // https first; http also covers hosts whose certificate does not verify (self-signed)
    for (const scheme of ['https', 'http'] as const) {
        const base = new URL(`${scheme}://${domain}/`);

        // 1. Icons declared by the home page (usually the best quality)
        const page = await fetchUrl(base, domain, MAX_HTML_BYTES, signal);
        const declared = page ? await iconFromPage(page, base, domain, signal) : null;
        if (declared) return declared;

        // 2. Conventional /favicon.ico
        const uri = toImageDataUri(await fetchUrl(new URL('/favicon.ico', base), domain, MAX_ICON_BYTES, signal));
        if (uri) return uri;

        // Host answered over https: no need to retry over http
        if (page) break;
    }
    return '';
}

function forget(domain: string): void {
    const entry = cache.get(domain);
    if (!entry) return;
    cacheChars -= entry.dataUri.length;
    cache.delete(domain);
}

/** Insert, evicting the oldest entries (Map keeps insertion order) past either cap. */
function remember(domain: string, dataUri: string, missTtlMs: number): void {
    forget(domain);
    while (cache.size > 0 && (cache.size >= MAX_CACHE_ENTRIES || cacheChars + dataUri.length > MAX_CACHE_CHARS)) {
        const oldest = cache.keys().next().value;
        if (oldest === undefined) break;
        forget(oldest);
    }
    cache.set(domain, { dataUri, expires: Date.now() + (dataUri ? HIT_TTL_MS : missTtlMs) });
    cacheChars += dataUri.length;
}

/** Favicon of `domain` as a data URI, '' when none was found. Cached, deduplicated. */
export async function getFavicon(domain: string): Promise<string> {
    const hit = cache.get(domain);
    if (hit && hit.expires > Date.now()) return hit.dataUri;

    const pending = inFlight.get(domain);
    if (pending !== undefined) return pending;

    const signal = AbortSignal.timeout(LOOKUP_MS);
    const p = resolveFavicon(domain, signal)
        .catch(() => '')
        .then(dataUri => { remember(domain, dataUri, signal.aborted ? CUT_TTL_MS : MISS_TTL_MS); return dataUri; })
        .finally(() => inFlight.delete(domain));
    inFlight.set(domain, p);
    return p;
}

/** Test helper. */
export function clearFaviconCache(): void {
    cache.clear();
    cacheChars = 0;
}
