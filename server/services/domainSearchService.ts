/**
 * Domain search for the dashboard search card: which NPM proxy hosts and Apache vhosts
 * match a text, with their proxy target, resolved IP and the log files available for each.
 *
 * Sources: NPM's own proxy hosts (database.sqlite, or its generated nginx/proxy_host/*.conf
 * when NPM runs on MySQL/MariaDB; read-only) and the file lists of the NPM and
 * Apache plugins (vhost taken from the Apache file name). Nothing is written.
 */

import * as dns from 'node:dns/promises';
import * as path from 'node:path';
import { pluginManager } from './pluginManager.js';
import { isLogSourcePlugin } from './logPathGuard.js';
import { listPluginLogFiles } from './logFileListService.js';
import { readNpmProxyHosts } from '../routes/plugins.js';
import type { NpmProxyHost } from '../plugins/npm/npmProxyHostConf.js';
import { logger } from '../utils/logger.js';

export interface DomainLogFile {
    pluginId: 'npm' | 'apache';
    path: string;
    fileName: string;
    logType: 'access' | 'error';
}

export interface DomainHit {
    domain: string;
    /** Other names of the same NPM proxy host */
    aliases: string[];
    /** Address the domain resolves to from the LogviewR server, null when it does not resolve */
    ip: string | null;
    npm?: {
        id: number;
        forward: string;
        enabled: boolean;
        ssl: boolean;
    };
    files: DomainLogFile[];
}

const MAX_HITS = 20;
const DNS_TIMEOUT_MS = 1500;

/**
 * Domain in an Apache log file name: access.rss.example.fr.log, error.example.fr.log.1,
 * bzb.lan_access.log. Null when the name carries no domain (access.log, other_vhosts_access.log).
 * KEEP IN SYNC with apacheVhost() in src/components/log-viewer/LogFileSelector.tsx.
 */
export function apacheVhost(filename: string): string | null {
    const base = filename.toLowerCase().replace(/\.gz$/, '').replace(/\.\d+$/, '');
    const m = /^(?:access|error)\.(.+)\.log$/.exec(base) ?? /^(.+?)[._-](?:access|error)\.log$/.exec(base);
    const host = m?.[1];
    return host?.includes('.') ? host : null;
}

function logTypeOf(fileName: string): 'access' | 'error' {
    return /error/i.test(fileName) ? 'error' : 'access';
}

function isRotatedOrCompressed(fileName: string): boolean {
    return /\.(\d+|gz|bz2|xz)$/i.test(fileName);
}

/** Current (non-rotated) log files of an enabled plugin, or [] */
async function currentFiles(pluginId: 'npm' | 'apache'): Promise<{ path: string; fileName: string }[]> {
    const plugin = pluginManager.getPlugin(pluginId);
    if (!plugin?.isEnabled() || !isLogSourcePlugin(plugin)) return [];
    try {
        const listing = await listPluginLogFiles(pluginId, plugin, { quick: true });
        return listing.files
            .map((f) => ({ path: f.path, fileName: path.basename(f.path) }))
            .filter((f) => !isRotatedOrCompressed(f.fileName));
    } catch (err) {
        logger.debug('DomainSearch', `${pluginId} file list failed: ${err instanceof Error ? err.message : String(err)}`);
        return [];
    }
}

async function resolveIp(domain: string): Promise<string | null> {
    try {
        const lookup = dns.lookup(domain);
        const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), DNS_TIMEOUT_MS).unref());
        const result = await Promise.race([lookup, timeout]);
        return result ? result.address : null;
    } catch {
        return null;
    }
}

function npmInfo(host: NpmProxyHost): NonNullable<DomainHit['npm']> {
    const target = host.forwardHost ? `${host.forwardScheme}://${host.forwardHost}${host.forwardPort ? `:${host.forwardPort}` : ''}` : '';
    return { id: host.id, forward: target, enabled: host.enabled, ssl: host.sslForced || host.hasCertificate };
}

export async function searchDomains(query: string): Promise<DomainHit[]> {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];

    let hosts: NpmProxyHost[] = [];
    try {
        hosts = readNpmProxyHosts() ?? [];
    } catch (err) {
        logger.debug('DomainSearch', `NPM database read failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    const [npmFiles, apacheFiles] = await Promise.all([currentFiles('npm'), currentFiles('apache')]);

    const hits = new Map<string, DomainHit>();
    const hostOfDomain = new Map<string, NpmProxyHost>();
    for (const host of hosts) for (const d of host.domains) hostOfDomain.set(d, host);

    // NPM proxy hosts: any of their names matches
    for (const host of hosts) {
        if (!host.domains.some((d) => d.includes(q))) continue;
        const files = npmFiles
            .filter((f) => f.fileName.startsWith(`proxy-host-${host.id}_`))
            .map((f) => ({ pluginId: 'npm' as const, path: f.path, fileName: f.fileName, logType: logTypeOf(f.fileName) }));
        hits.set(host.domains[0], { domain: host.domains[0], aliases: host.domains.slice(1), ip: null, npm: npmInfo(host), files });
    }

    // Apache vhosts: the vhost matches, or it is a name of a matching NPM host
    for (const f of apacheFiles) {
        const vhost = apacheVhost(f.fileName);
        if (!vhost) continue;
        const host = hostOfDomain.get(vhost);
        if (!vhost.includes(q) && !host?.domains.some((d) => d.includes(q))) continue;
        const key = host ? host.domains[0] : vhost;
        let hit = hits.get(key);
        if (!hit) {
            hit = host
                ? { domain: key, aliases: host.domains.slice(1), ip: null, npm: npmInfo(host), files: [] }
                : { domain: key, aliases: [], ip: null, files: [] };
            hits.set(key, hit);
        }
        hit.files.push({ pluginId: 'apache', path: f.path, fileName: f.fileName, logType: logTypeOf(f.fileName) });
    }

    const list = [...hits.values()]
        .sort((a, b) => Number(!a.domain.startsWith(q)) - Number(!b.domain.startsWith(q)) || a.domain.localeCompare(b.domain))
        .slice(0, MAX_HITS);
    await Promise.all(list.map(async (hit) => { hit.ip = await resolveIp(hit.domain); }));
    return list;
}
