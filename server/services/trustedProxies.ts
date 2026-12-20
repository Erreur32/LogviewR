/**
 * Trusted reverse proxies chosen in the settings (Security, Network), on top of TRUSTED_PROXY_IPS.
 * Kept in app_config, and in memory by clientIp.ts: the list is read several times per request.
 */

import type { Request } from 'express';
import type { TLSSocket } from 'node:tls';
import { AppConfigRepository } from '../database/models/AppConfig.js';
import { canonicalizeIp } from '../mcp/ipAllowlist.js';
import { classifyTransport } from '../middleware/requireHttps.js';
import { envProxyIps, getTrustedProxyIps, isTrustedProxy, resolveClientIp, savedProxyIps, setSavedProxyIps, trustedProxiesWith } from '../utils/clientIp.js';

const KEY = 'trusted_proxy_ips';
export const MAX_PROXIES = 20;

/** Clean text of an address or a range; null when it is not one, or so wide that clients would be trusted */
export function parseProxy(text: string): string | null {
    const [address, prefix, extra] = text.trim().split('/');
    const ip = canonicalizeIp(address);
    if (ip === null || extra !== undefined) return null;
    if (prefix === undefined) return ip;
    const [min, max] = ip.includes(':') ? [16, 128] : [8, 32];
    const bits = /^\d{1,3}$/.test(prefix) ? Number(prefix) : -1;
    return bits >= min && bits <= max ? `${ip}/${bits}` : null;
}

export function loadTrustedProxies(): void {
    const stored = AppConfigRepository.get(KEY)?.split(',') ?? [];
    setSavedProxyIps(stored.map(parseProxy).filter((ip) => ip !== null));
}

/** False when the database refused: the list in use is then the old one */
export function saveTrustedProxies(ips: string[]): boolean {
    const saved = ips.length > 0 ? AppConfigRepository.set(KEY, ips.join(',')) : AppConfigRepository.delete(KEY);
    if (saved) setSavedProxyIps(ips);
    return saved;
}

/** With REQUIRE_HTTPS, dropping the proxy this request came through would shut the interface for good */
export function wouldShutOut(req: Request, ips: string[]): boolean {
    if (process.env.REQUIRE_HTTPS !== 'true') return false;
    const { encrypted, remoteAddress } = req.socket as TLSSocket;
    const verdict = (proxies: string[]) => classifyTransport(Boolean(encrypted), remoteAddress ?? '', req.headers['x-forwarded-proto'], proxies);
    return verdict(getTrustedProxyIps()) !== 'plain' && verdict(trustedProxiesWith(ips)) === 'plain';
}

export function describeTrustedProxies(req: Request) {
    const peer = canonicalizeIp(req.socket.remoteAddress ?? '');
    return {
        saved: savedProxyIps(),
        fromEnv: envProxyIps(),
        clientIp: resolveClientIp(req),
        /** Sits in front of LogviewR (it sends X-Forwarded-For) and is not trusted yet */
        detected: peer !== null && req.headers['x-forwarded-for'] && !isTrustedProxy(peer) ? peer : null,
    };
}
