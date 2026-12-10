/**
 * Get client IP address from request
 *
 * Kept for its callers (login lockout, audit logs). It used to trust X-Forwarded-For and
 * X-Real-IP from anyone, which let a client dodge the login lockout or lock out someone
 * else's address. It now uses the spoof-resistant resolver: the forwarded chain is only
 * read when the TCP peer is a trusted proxy (loopback or TRUSTED_PROXY_IPS).
 */

import type { Request } from 'express';
import { resolveClientIp } from './clientIp.js';

export function getClientIp(req: Request): string | undefined {
    const ip = resolveClientIp(req);
    return ip === 'unknown' ? undefined : ip;
}
