/**
 * Domains of the NPM proxy hosts of another machine. Its NPM database is not sent, only its logs:
 * the names are read from the last lines of each proxy-host-N log.
 */

import * as path from 'node:path';
import { hostsFromLogContent } from './logFileDomain.js';
import { locateListedLog } from './logPathGuard.js';
import { remoteLogStore } from './remoteLogStore.js';

const PROXY_HOST_RE = /^proxy-host-(\d+)_(access|error)/;
const TTL_MS = 5 * 60_000;
/** Logs read at most to name one proxy host: the newest days first */
const MAX_READS = 6;

/** Proxy host id -> its domains, the most requested first */
export type ProxyHostDomains = Record<string, string[]>;

const cache = new Map<string, { at: number; domains: Promise<ProxyHostDomains> }>();

async function firstDomains(refs: string[]): Promise<string[]> {
    for (const ref of refs.slice(0, MAX_READS)) {
        const log = locateListedLog('npm', ref);
        const hosts = log ? await hostsFromLogContent(log.path, log.isAllowedPath) : [];
        if (hosts.length > 0) return hosts;
    }
    return [];
}

async function readDomains(machineId: string): Promise<ProxyHostDomains> {
    const refs = new Map<string, { access: string[]; error: string[] }>();
    for (const file of remoteLogStore.listFiles(machineId, 'npm')) {
        const match = PROXY_HOST_RE.exec(path.basename(file.originPath));
        if (!match) continue;
        const logs = refs.get(match[1]) ?? { access: [], error: [] };
        logs[match[2] as 'access' | 'error'].push(file.path);
        refs.set(match[1], logs);
    }
    const found = await Promise.all([...refs].map(async ([id, { access, error }]) => [id, await firstDomains([...access, ...error])] as const));
    return Object.fromEntries(found.filter(([, domains]) => domains.length > 0));
}

export function remoteNpmDomains(machineId: string): Promise<ProxyHostDomains> {
    const known = cache.get(machineId);
    if (known && Date.now() - known.at < TTL_MS) return known.domains;
    const domains = readDomains(machineId);
    cache.set(machineId, { at: Date.now(), domains });
    domains.catch(() => cache.delete(machineId));
    return domains;
}
