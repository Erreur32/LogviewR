/**
 * Minimal IPv4/IPv6 allowlist matcher (single IPs or CIDR ranges)
 *
 * No new dependency: LogviewR's convention is to avoid adding npm packages
 * for something this small. Supports exact IPv4/IPv6 matches and IPv4/IPv6
 * CIDR ranges, which covers every realistic allowlist entry for the MCP HTTP
 * transport (a handful of admin/agent hosts, not a full routing table).
 */

function ipv4ToInt(ip: string): number | null {
    const parts = ip.split('.');
    if (parts.length !== 4) return null;
    let result = 0;
    for (const part of parts) {
        if (!/^\d{1,3}$/.test(part)) return null;
        const n = Number(part);
        if (n < 0 || n > 255) return null;
        result = (result << 8) | n;
    }
    return result >>> 0;
}

function intToIpv4(v4: number): string {
    return [24, 16, 8, 0].map((shift) => (v4 >>> shift) & 0xff).join('.');
}

function ipv6ToBigInt(ip: string): bigint | null {
    // An embedded dotted IPv4 tail in any IPv6 form (::ffff:a.b.c.d, 0:0:0:0:0:ffff:a.b.c.d,
    // ::0.0.0.1, fd12::1.2.3.4...) becomes its two hex groups, so the generic parser below sees
    // plain hextets. Leaving it unparsed made range checks fail open.
    const dotted = /^(.*:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(ip);
    if (dotted) {
        const v4 = ipv4ToInt(dotted[2]);
        if (v4 === null) return null;
        ip = `${dotted[1]}${(v4 >>> 16).toString(16)}:${(v4 & 0xffff).toString(16)}`;
    }

    if (!ip.includes(':')) return null;

    const [head, tail] = ip.split('::');
    const headParts = head ? head.split(':').filter(Boolean) : [];
    const tailParts = tail ? tail.split(':').filter(Boolean) : [];

    let groups: string[];
    if (ip.includes('::')) {
        const missing = 8 - headParts.length - tailParts.length;
        if (missing < 0) return null;
        groups = [...headParts, ...Array(missing).fill('0'), ...tailParts];
    } else {
        groups = ip.split(':');
    }
    if (groups.length !== 8) return null;

    let result = 0n;
    for (const g of groups) {
        if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
        result = (result << 16n) | BigInt(parseInt(g, 16));
    }
    return result;
}

const V4_MAPPED_PREFIX = 0xffffn << 32n;

/** Strips the IPv4-mapped IPv6 form, dotted (::ffff:1.2.3.4) or hex (::ffff:102:304), down to plain IPv4. */
function normalize(ip: string): string {
    const clean = ip.trim().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '');
    if (!clean.includes(':')) return clean;
    const big = ipv6ToBigInt(clean);
    if (big === null || (big >> 32n) << 32n !== V4_MAPPED_PREFIX) return clean;
    return intToIpv4(Number(big & 0xffffffffn));
}

/**
 * Canonical text of an IP literal, or null when it is not one this module can parse (callers
 * must then refuse it: fail closed). IPv4-mapped IPv6 (::ffff:0:0/96) becomes plain IPv4, any
 * other IPv6 gets the RFC 5952 compressed form fail2ban itself stores. The canonical string is the one
 * both checked by the guardrails and sent to fail2ban, so they can never disagree.
 */
export function canonicalizeIp(ip: string): string | null {
    const clean = normalize(ip);
    if (!clean.includes(':')) {
        const v4 = ipv4ToInt(clean);
        return v4 === null ? null : intToIpv4(v4);
    }
    const big = ipv6ToBigInt(clean);
    if (big === null) return null;
    const groups: string[] = [];
    for (let shift = 112n; shift >= 0n; shift -= 16n) groups.push(((big >> shift) & 0xffffn).toString(16));
    return compressIpv6(groups);
}

/**
 * RFC 5952 text form (the one fail2ban stores and keys unbans on): the longest run of
 * two or more zero groups, the first one on a tie, becomes '::'.
 */
function compressIpv6(groups: string[]): string {
    let bestStart = -1;
    let bestLen = 1;
    for (let i = 0; i < groups.length; ) {
        if (groups[i] !== '0') { i++; continue; }
        let j = i;
        while (j < groups.length && groups[j] === '0') j++;
        if (j - i > bestLen) { bestStart = i; bestLen = j - i; }
        i = j;
    }
    if (bestStart < 0) return groups.join(':');
    const head = groups.slice(0, bestStart).join(':');
    const tail = groups.slice(bestStart + bestLen).join(':');
    return `${head}::${tail}`;
}

/** Returns true if `ip` matches `entry`, where entry is a bare IP or a CIDR range (IPv4 or IPv6). */
export function ipMatchesEntry(ip: string, entry: string): boolean {
    const cleanIp = normalize(ip);
    const cleanEntry = entry.trim();
    const [entryAddr, prefixStr] = cleanEntry.split('/');

    if (cleanIp.includes(':') || entryAddr.includes(':')) {
        const ipBig = ipv6ToBigInt(cleanIp) ?? (ipv4ToInt(cleanIp) !== null ? BigInt(ipv4ToInt(cleanIp)!) : null);
        const entryBig = ipv6ToBigInt(entryAddr);
        if (ipBig === null || entryBig === null) return false;
        if (prefixStr === undefined) return ipBig === entryBig;
        const prefix = Number.parseInt(prefixStr, 10);
        if (Number.isNaN(prefix) || prefix < 0 || prefix > 128) return false;
        if (prefix === 0) return true;
        const mask = prefix === 128 ? (1n << 128n) - 1n : ((1n << BigInt(prefix)) - 1n) << BigInt(128 - prefix);
        return (ipBig & mask) === (entryBig & mask);
    }

    const ipInt = ipv4ToInt(cleanIp);
    const entryInt = ipv4ToInt(entryAddr);
    if (ipInt === null || entryInt === null) return false;
    if (prefixStr === undefined) return ipInt === entryInt;
    const prefix = Number.parseInt(prefixStr, 10);
    if (Number.isNaN(prefix) || prefix < 0 || prefix > 32) return false;
    if (prefix === 0) return true;
    const mask = prefix === 32 ? 0xffffffff : (0xffffffff << (32 - prefix)) >>> 0;
    return (ipInt & mask) === (entryInt & mask);
}

export function isIpAllowed(ip: string, allowlist: string[]): boolean {
    if (allowlist.length === 0) return true;
    return allowlist.some((entry) => ipMatchesEntry(ip, entry));
}
