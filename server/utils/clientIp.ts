/**
 * Resolves the real client IP, the same way for the limits, the logs and the WebSockets. Reads the
 * raw TCP peer directly from the socket (unspoofable), and only honors X-Forwarded-For when
 * that direct peer is itself a trusted reverse proxy. Loopback is always trusted, matching the
 * documented single-machine reverse-proxy topology (network_mode: host); the TRUSTED_PROXY_IPS
 * env var and the list of the settings (services/trustedProxies.ts) add the proxies running elsewhere.
 *
 * Generalized from server/mcp/httpAuth.ts's resolveClientIp() for use by any IP-keyed rate
 * limiter or allowlist outside the MCP transport (e.g. server/routes/log-viewer.ts).
 */

import type { IncomingMessage } from 'node:http';
import { isIpAllowed } from '../mcp/ipAllowlist.js';

function normalizeIp(ip: string): string {
    return ip.replace(/^::ffff:/, '');
}

let saved: string[] = [];
export const savedProxyIps = (): string[] => saved;
export function setSavedProxyIps(ips: string[]): void {
    saved = ips;
}

export const envProxyIps = (): string[] => (process.env.TRUSTED_PROXY_IPS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export const trustedProxiesWith = (ips: string[]): string[] => [...new Set(['127.0.0.1', '::1', ...envProxyIps(), ...ips])];

export const getTrustedProxyIps = (): string[] => trustedProxiesWith(saved);

/**
 * Client IP from the socket peer and X-Forwarded-For. Proxies such as nginx and NPM append
 * the address they saw ($proxy_add_x_forwarded_for), so the left part of the header is
 * whatever the client sent. Walk from the right and stop at the first hop that is not a
 * trusted proxy: that is the real client, and a forged left part is ignored.
 */
export function clientIpFromChain(directPeer: string, forwardedFor: string | string[] | undefined, trustedProxies: string[]): string {
    let current = normalizeIp(directPeer || 'unknown');
    if (!isIpAllowed(current, trustedProxies)) return current;
    const raw = Array.isArray(forwardedFor) ? forwardedFor.join(',') : (forwardedFor ?? '');
    const hops = raw.split(',').map((h) => normalizeIp(h.trim())).filter(Boolean);
    for (let i = hops.length - 1; i >= 0; i--) {
        current = hops[i];
        if (!isIpAllowed(current, trustedProxies)) return current;
    }
    return current;
}

/** For Express (`trust proxy`): req.ip and req.protocol follow the headers of a declared proxy only */
export const isTrustedProxy = (address: string): boolean => isIpAllowed(address, getTrustedProxyIps());

export function resolveClientIp(req: IncomingMessage): string {
    return clientIpFromChain(req.socket.remoteAddress ?? 'unknown', req.headers['x-forwarded-for'], getTrustedProxyIps());
}
