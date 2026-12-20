import expressRateLimit from 'express-rate-limit';
import { clientNetwork } from '../mcp/ipAllowlist.js';
import { resolveClientIp } from './clientIp.js';

/**
 * express-rate-limit keyed by a fixed route name + the spoof-resistant client IP: the key never
 * depends on the request path, and an IPv6 client counts by its /64 (an attacker could otherwise grow the store with one entry per URL)
 * and expired entries are evicted by the library's store.
 */
export function rateLimit(name: string, maxReq: number, windowMs: number) {
    return expressRateLimit({
        windowMs,
        limit: maxReq,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        keyGenerator: (req) => `${name}:${clientNetwork(resolveClientIp(req))}`,
        validate: { trustProxy: false, keyGeneratorIpFallback: false },
        message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again later' } },
    });
}
