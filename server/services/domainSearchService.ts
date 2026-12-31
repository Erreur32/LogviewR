/**
 * Domain search for the dashboard search card: which NPM proxy hosts and Apache vhosts
 * match a text, with their proxy target, resolved IP and the log files available for each.
 *
 * Sources: NPM's own proxy hosts (database.sqlite, or its generated nginx/proxy_host/*.conf
 * when NPM runs on MySQL/MariaDB; read-only) and the file lists of the NPM and
 * Apache plugins (vhost taken from the Apache file name). For another machine: the logs it sent.
 * Nothing is written.
 */

import * as dns from 'node:dns/promises';
import * as path from 'node:path';
import { pluginManager } from './pluginManager.js';
import { isLogSourcePlugin } from './logPathGuard.js';
import { listPluginLogFiles } from './logFileListService.js';
import { readNpmProxyHosts } from '../routes/plugins.js';
import type { NpmProxyHost } from '../plugins/npm/npmProxyHostConf.js';
import { LOCAL_MACHINE_ID, remoteLogStore } from './remoteLogStore.js';
import { remoteNpmDomains } from './remoteNpmDomains.js';
import { localServers, serverFinder } from './localServers.js';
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

interface SiteLog {
    path: string;
    /** Server it belongs to, when this machine has several */
    server?: string;
    fileName: string;
}

/** What is known of the sites of one machine */
interface Sites {
    /** `npm` is missing for another machine: only the names of its hosts are known */
    hosts: { id: string; server?: string; domains: string[]; npm?: DomainHit['npm'] }[];
    npmFiles: SiteLog[];
    apacheFiles: SiteLog[];
}

/** Proxy hosts of an NPM of this machine, the main one by default; none when unreadable */
function npmHostsOf(serverPath?: string): NpmProxyHost[] {
    try {
        return readNpmProxyHosts(serverPath) ?? [];
    } catch (err) {
        logger.debug('DomainSearch', `NPM database read failed: ${err instanceof Error ? err.message : String(err)}`);
        return [];
    }
}

async function localSites(): Promise<Sites> {
    const servers = localServers('npm');
    const serverOf = serverFinder(servers);
    const hosts = servers.flatMap(({ path: server }, i) =>
        npmHostsOf(i === 0 ? undefined : server).map((host) => ({ id: String(host.id), server, domains: host.domains, npm: npmInfo(host) })));
    const [npmFiles, apacheFiles] = await Promise.all([currentFiles('npm'), currentFiles('apache')]);
    return { hosts, npmFiles: npmFiles.map((file) => ({ ...file, server: serverOf(file.path) })), apacheFiles };
}

async function remoteSites(machineId: string): Promise<Sites> {
    const filesOf = (pluginId: 'npm' | 'apache'): SiteLog[] => pluginManager.getPlugin(pluginId)?.isEnabled()
        ? remoteLogStore.listCurrentFiles(machineId, pluginId).map((file) => ({ path: file.path, fileName: path.basename(file.originPath) }))
        : [];
    const hosts = Object.entries(await remoteNpmDomains(machineId)).map(([id, domains]) => ({ id, domains }));
    return { hosts, npmFiles: filesOf('npm'), apacheFiles: filesOf('apache') };
}

function matchingSites({ hosts, npmFiles, apacheFiles }: Sites, q: string): DomainHit[] {
    const hits = new Map<string, DomainHit>();
    const hostOfDomain = new Map(hosts.flatMap((host) => host.domains.map((domain) => [domain, host] as const)));

    // NPM proxy hosts: any of their names matches
    for (const { id, server, domains, npm } of hosts) {
        if (!domains.some((d) => d.includes(q))) continue;
        const files = npmFiles
            .filter((f) => f.server === server && f.fileName.startsWith(`proxy-host-${id}_`))
            .map(({ path: file, fileName }) => ({ path: file, fileName, pluginId: 'npm' as const, logType: logTypeOf(fileName) }));
        // The same site can be served by several NPM: one result with all its logs
        const known = hits.get(domains[0]);
        if (known) known.files.push(...files);
        else hits.set(domains[0], { domain: domains[0], aliases: domains.slice(1), ip: null, npm, files });
    }

    // Apache vhosts: the vhost matches, or it is a name of a matching NPM host
    for (const f of apacheFiles) {
        const vhost = apacheVhost(f.fileName);
        if (!vhost) continue;
        const { domains, npm } = hostOfDomain.get(vhost) ?? { domains: [vhost], npm: undefined };
        if (!domains.some((d) => d.includes(q))) continue;
        const hit: DomainHit = hits.get(domains[0]) ?? { domain: domains[0], aliases: domains.slice(1), ip: null, npm, files: [] };
        hit.files.push({ ...f, pluginId: 'apache', logType: logTypeOf(f.fileName) });
        hits.set(domains[0], hit);
    }
    return [...hits.values()];
}

/** `machineId`: only the sites of this machine. Default: all. */
export async function searchDomains(query: string, machineId?: string): Promise<DomainHit[]> {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];

    const sites = await Promise.all([
        ...(machineId === undefined || machineId === LOCAL_MACHINE_ID ? [localSites()] : []),
        ...remoteLogStore.listMachines()
            .filter((machine) => machineId === undefined || machine.id === machineId)
            .map((machine) => remoteSites(machine.id))
    ]);
    const list = sites.flatMap((site) => matchingSites(site, q))
        .sort((a, b) => Number(!a.domain.startsWith(q)) - Number(!b.domain.startsWith(q)) || a.domain.localeCompare(b.domain))
        .slice(0, MAX_HITS);
    await Promise.all(list.map(async (hit) => { hit.ip = await resolveIp(hit.domain); }));
    return list;
}
