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
 * other IPv6 gets the RFC 5952 compressed form.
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
 * What one client holds: its IPv4 address, or its IPv6 /64, where it can change address at will.
 * The text is kept as is when it is not an address.
 */
export function clientNetwork(ip: string): string {
    const clean = canonicalizeIp(ip);
    if (clean === null) return ip;
    const big = clean.includes(':') ? ipv6ToBigInt(clean) : null;
    if (big === null) return clean;
    const groups = [112n, 96n, 80n, 64n].map((shift) => ((big >> shift) & 0xffffn).toString(16));
    return `${compressIpv6([...groups, '0', '0', '0', '0'])}/64`;
}

/**
 * RFC 5952 text form: the longest run of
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

/** True when the first `prefix` bits of two addresses of `bits` bits are equal. */
function sameNetwork(a: bigint, b: bigint, prefix: number, bits: number): boolean {
    const shift = BigInt(bits - prefix);
    return a >> shift === b >> shift;
}

/** Prefix length of a CIDR entry (`max` when there is none), or null when malformed. */
function parsePrefix(prefix: string | undefined, max: number): number | null {
    if (prefix === undefined) return max;
    if (!/^\d{1,3}$/.test(prefix) || Number(prefix) > max) return null;
    return Number(prefix);
}

/**
 * Returns true if `ip` matches `entry`, where entry is a bare IP or a CIDR range (IPv4 or IPv6).
 * The two families never match each other: `::/0` admits IPv6 clients only. An IPv4-mapped
 * address or range (::ffff:192.0.2.0/120) counts as the IPv4 it wraps.
 */
export function ipMatchesEntry(ip: string, entry: string): boolean {
    const cleanIp = normalize(ip);
    const [entryAddr, prefixStr, extra] = entry.trim().split('/');
    if (extra !== undefined) return false;

    if (!entryAddr.includes(':')) {
        const prefix = parsePrefix(prefixStr, 32);
        const ipInt = ipv4ToInt(cleanIp);
        const entryInt = ipv4ToInt(entryAddr);
        if (prefix === null || ipInt === null || entryInt === null) return false;
        return sameNetwork(BigInt(ipInt), BigInt(entryInt), prefix, 32);
    }

    const prefix = parsePrefix(prefixStr, 128);
    const entryBig = ipv6ToBigInt(entryAddr);
    if (prefix === null || entryBig === null) return false;
    if (cleanIp.includes(':')) {
        const ipBig = ipv6ToBigInt(cleanIp);
        return ipBig !== null && sameNetwork(ipBig, entryBig, prefix, 128);
    }
    const ipInt = ipv4ToInt(cleanIp);
    const mappedEntry = prefix >= 96 && (entryBig >> 32n) << 32n === V4_MAPPED_PREFIX;
    return ipInt !== null && mappedEntry && sameNetwork(V4_MAPPED_PREFIX | BigInt(ipInt), entryBig, prefix, 128);
}

export function isIpAllowed(ip: string, allowlist: string[]): boolean {
    if (allowlist.length === 0) return true;
    return allowlist.some((entry) => ipMatchesEntry(ip, entry));
}
