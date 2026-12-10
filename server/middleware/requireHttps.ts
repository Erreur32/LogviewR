/**
 * REQUIRE_HTTPS=true: refuse plain HTTP (sign-in passwords and tokens must not cross the
 * network in clear text).
 *
 * A request counts as HTTPS when the socket itself is TLS, or when a trusted reverse proxy
 * (loopback or TRUSTED_PROXY_IPS) says so with `X-Forwarded-Proto: https`. Loopback requests
 * with no X-Forwarded-Proto are local calls (Docker healthcheck, scripts on the host) and pass.
 * Page loads are redirected to https://; API calls get 403 HTTPS_REQUIRED.
 */

import type { Request, Response, NextFunction } from 'express';
import type { TLSSocket } from 'node:tls';
import { isIpAllowed } from '../mcp/ipAllowlist.js';
import { getTrustedProxyIps } from '../utils/clientIp.js';

const LOOPBACK = ['127.0.0.1', '::1'];

export type TransportVerdict = 'https' | 'local' | 'plain';

export function classifyTransport(
    encrypted: boolean,
    peer: string,
    forwardedProto: string | string[] | undefined,
    trustedProxies: string[]
): TransportVerdict {
    if (encrypted) return 'https';
    const ip = peer.replace(/^::ffff:/, '');
    const proto = (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto)?.split(',')[0]?.trim().toLowerCase();
    if (proto && isIpAllowed(ip, trustedProxies)) return proto === 'https' ? 'https' : 'plain';
    if (!proto && isIpAllowed(ip, LOOPBACK)) return 'local';
    return 'plain';
}

export function requireHttps(req: Request, res: Response, next: NextFunction): void {
    if (process.env.REQUIRE_HTTPS !== 'true') { next(); return; }
    const verdict = classifyTransport(
        Boolean((req.socket as TLSSocket).encrypted),
        req.socket.remoteAddress ?? '',
        req.headers['x-forwarded-proto'],
        getTrustedProxyIps()
    );
    if (verdict !== 'plain') { next(); return; }

    const host = req.headers.host;
    if ((req.method === 'GET' || req.method === 'HEAD') && !req.path.startsWith('/api/') && host) {
        res.redirect(301, `https://${host}${req.originalUrl}`);
        return;
    }
    res.status(403).json({ success: false, error: { code: 'HTTPS_REQUIRED', message: 'HTTPS is required (REQUIRE_HTTPS=true)' } });
}
