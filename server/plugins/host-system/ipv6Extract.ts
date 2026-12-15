/**
 * IPv6 extraction for host-system parsers. Candidates are bounded to 39
 * characters (no backtracking on long ':' runs) and checked with isIP, so a
 * PID such as [1234] or a plain word is never taken for an address.
 */
import { isIP } from 'node:net';

const BRACKETED_IPV6 = /\[([0-9a-fA-F:]{2,39})\]/g;
const BARE_IPV6 = /(?<![0-9a-fA-F:])[0-9a-fA-F]{0,4}:[0-9a-fA-F:]{1,38}(?![0-9a-fA-F:])/g;

/** First valid IPv6 in `[...]`, then (when `bare`) outside brackets. */
export function firstIpv6(message: string, bare: boolean): string | undefined {
    const patterns = bare ? [BRACKETED_IPV6, BARE_IPV6] : [BRACKETED_IPV6];
    for (const re of patterns) {
        for (const m of message.matchAll(re)) {
            const candidate = m[1] ?? m[0];
            if (isIP(candidate) === 6) return candidate;
        }
    }
    return undefined;
}
