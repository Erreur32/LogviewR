/**
 * NPM proxy hosts read from the nginx files NPM generates (data/nginx/proxy_host/<id>.conf).
 *
 * Fallback for NPM installs that keep their data in MySQL/MariaDB instead of database.sqlite:
 * NPM writes these files whatever its database is, so the domain of each proxy-host-<id> log
 * stays known without any database access or credentials.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

export interface NpmProxyHost {
    id: number;
    /** Every domain of the host, lowercased, www. stripped; the first one is the primary */
    domains: string[];
    forwardScheme: string;
    forwardHost: string;
    forwardPort: number;
    enabled: boolean;
    sslForced: boolean;
    hasCertificate: boolean;
}

/** Larger files are not NPM-generated proxy host configs: skipped. */
const MAX_CONF_BYTES = 1024 * 1024;
const CONF_FILE = /^(\d+)\.conf(\.err)?$/;

/** Lowercase, strip www., drop empties and duplicates (same rule as the database reader). */
export function normalizeDomains(names: unknown[]): string[] {
    return [...new Set(names
        .filter((n): n is string => typeof n === 'string' && n.length > 0)
        .map(n => n.replace(/^www\./, '').toLowerCase()))];
}

/** Value of the first active (not commented) `directive value;` line, or null. */
function directive(lines: string[], name: string): string | null {
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith(name + ' ') && !trimmed.startsWith(name + '\t')) continue;
        const end = trimmed.indexOf(';');
        return (end === -1 ? trimmed.slice(name.length) : trimmed.slice(name.length, end)).trim();
    }
    return null;
}

/** Value of `set $<variable> value;`, unquoted, or null. */
function setVariable(lines: string[], variable: string): string | null {
    for (const line of lines) {
        const parts = line.trim().replace(/;.*$/, '').split(/\s+/);
        if (parts[0] === 'set' && parts[1] === '$' + variable && parts[2]) {
            return parts.slice(2).join(' ').replace(/^"(.*)"$/, '$1');
        }
    }
    return null;
}

/** Domains from NPM's header comment: `# a.com, www.a.com` between two dashed lines. */
function headerDomains(lines: string[]): string[] {
    for (let i = 0; i < lines.length - 1; i++) {
        if (!/^#\s*-{10,}\s*$/.test(lines[i].trim())) continue;
        const next = lines[i + 1].trim();
        if (!next.startsWith('#') || /^#\s*-{10,}\s*$/.test(next)) continue;
        return next.slice(1).split(',').map(s => s.trim()).filter(Boolean);
    }
    return [];
}

/**
 * Parse one NPM proxy host config. A disabled host keeps its file with only the header comment
 * (no server block), so its domains come from that comment and it is reported as disabled.
 */
export function parseProxyHostConf(id: number, text: string, failed = false): NpmProxyHost | null {
    const lines = text.split(/\r?\n/);
    const active = lines.filter(l => !l.trim().startsWith('#'));
    const serverName = directive(active, 'server_name');
    const raw = serverName ? serverName.split(/\s+/) : headerDomains(lines);
    const domains = normalizeDomains(raw);
    if (!domains.length) return null;
    return {
        id,
        domains,
        forwardScheme: setVariable(active, 'forward_scheme') || 'http',
        forwardHost: setVariable(active, 'server') || '',
        forwardPort: Number(setVariable(active, 'port')) || 0,
        enabled: serverName !== null && !failed,
        sslForced: active.some(l => l.includes('conf.d/include/force-ssl.conf')),
        hasCertificate: directive(active, 'ssl_certificate') !== null,
    };
}

/**
 * Read every proxy host config of an NPM proxy_host directory, sorted by id.
 * `<id>.conf.err` (config nginx refused) is used only when no `<id>.conf` exists.
 */
export function readProxyHostConfDir(dir: string): NpmProxyHost[] {
    const byId = new Map<number, { file: string; failed: boolean }>();
    for (const file of fs.readdirSync(dir)) {
        const m = CONF_FILE.exec(file);
        if (!m) continue;
        const id = Number(m[1]);
        const failed = m[2] !== undefined;
        if (!byId.has(id) || !failed) byId.set(id, { file, failed });
    }
    const hosts: NpmProxyHost[] = [];
    for (const [id, { file, failed }] of [...byId].sort((a, b) => a[0] - b[0])) {
        const full = path.join(dir, file);
        try {
            const stat = fs.statSync(full);
            if (!stat.isFile() || stat.size > MAX_CONF_BYTES) continue;
            const host = parseProxyHostConf(id, fs.readFileSync(full, 'utf8'), failed);
            if (host) hosts.push(host);
        } catch { /* unreadable file: skip */ }
    }
    return hosts;
}
