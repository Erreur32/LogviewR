/**
 * Adds the site domain (web logs) or the machine name (system logs) to a list of log files.
 * Shared by the dashboard "Largest log files" card and the Analysis page.
 *
 * - NPM: proxy-host-N -> first domain of proxy host N (database.sqlite next to the logs,
 *   the npmDataPath saved by the old Fail2ban plugin, then the NPM plugin's hosts for MySQL/MariaDB installs)
 * - Apache: ServerName / ServerAlias of the vhost writing the file, else the file or dir name
 * - Nginx: file or dir name
 * - Still nothing (NPM / Nginx): read from the log lines, once per base file
 * - host-system: name of the host machine
 */

import * as fsSync from 'node:fs';
import * as path from 'node:path';
import { PluginConfigRepository } from '../database/models/PluginConfig.js';
import { readNpmProxyHosts } from '../routes/plugins.js';
import { extractVhostFromLogPath, domainFromLogContent, baseLogName } from './logFileDomain.js';
import { openedPathCheck } from './logPathGuard.js';
import { remoteLogStore } from './remoteLogStore.js';
import { remoteNpmDomains } from './remoteNpmDomains.js';
import { apacheVhostsByLogFile } from './apacheVhosts.js';
import { localServers, serverFinder } from './localServers.js';
import { readHostHostname, runningInDocker } from '../utils/hostHostname.js';

export interface DomainEnrichable {
    path: string;
    pluginId: string;
    domain?: string;
    aliases?: string[];
    machine?: string;
}

/** NPM proxy host id -> first domain (without www.), from NPM's database.sqlite. */
async function npmDomainsFromSqlite(logsDir: string): Promise<Record<string, string>> {
    const HOST_ROOT = process.env.HOST_ROOT_PATH || '/host';
    const dbCandidates: string[] = [
        // Standard NPM layout: database.sqlite is one level up from logs/
        path.resolve(logsDir, '..', 'database.sqlite'),
        path.join(logsDir, 'database.sqlite'),
    ];
    // npmDataPath saved by the Fail2ban plugin (removed in v0.18.17, its stored settings are kept),
    // raw and Docker-resolved
    const f2bSettings = PluginConfigRepository.findByPluginId('fail2ban')?.settings as Record<string, unknown> | undefined;
    const rawNpmDataPath = f2bSettings?.npmDataPath as string | undefined;
    if (rawNpmDataPath) {
        dbCandidates.push(path.join(rawNpmDataPath, 'database.sqlite'));
        if (!rawNpmDataPath.startsWith(HOST_ROOT)) {
            dbCandidates.push(path.join(HOST_ROOT + rawNpmDataPath, 'database.sqlite'));
        }
    }

    const idToDomain: Record<string, string> = {};
    for (const dbPath of dbCandidates) {
        if (!fsSync.existsSync(dbPath)) continue;
        try {
            const Database = (await import('better-sqlite3')).default;
            const npmDb = new Database(dbPath, { readonly: true, fileMustExist: true });
            const rows = npmDb.prepare('SELECT id, domain_names FROM proxy_host WHERE is_deleted=0').all() as { id: number; domain_names: string }[];
            npmDb.close();
            for (const row of rows) {
                try {
                    const names: string[] = JSON.parse(row.domain_names);
                    if (names.length) idToDomain[String(row.id)] = names[0].replace(/^www\./, '').toLowerCase();
                } catch { /* bad JSON */ }
            }
            break; // found and read successfully
        } catch { /* DB unreadable: try next candidate */ }
    }
    return idToDomain;
}

/** NPM logs by server: each NPM numbers its own hosts. */
async function enrichNpm(files: DomainEnrichable[]): Promise<void> {
    if (files.length === 0) return;
    const [main, ...others] = localServers('npm');
    const serverOf = serverFinder([main, ...others]);
    await enrichMainNpm(files.filter((file) => serverOf(file.path) === main.path));
    for (const server of others) {
        const own = files.filter((file) => serverOf(file.path) === server.path);
        if (own.length > 0) setNpmDomains(own, npmHostDomains(server.path));
    }
}

/** NPM proxy host id -> first domain, from the hosts of an NPM of this machine; empty when unreadable. */
function npmHostDomains(serverPath?: string): Record<string, string> {
    try {
        return Object.fromEntries((readNpmProxyHosts(serverPath) ?? [])
            .filter((host) => host.domains[0])
            .map((host) => [String(host.id), host.domains[0]]));
    } catch {
        return {};
    }
}

function setNpmDomains(files: DomainEnrichable[], idToDomain: Record<string, string>): void {
    for (const file of files) {
        const m = /^proxy-host-(\d+)/i.exec(path.basename(file.path));
        if (m) file.domain = idToDomain[m[1]];
    }
}

async function enrichMainNpm(files: DomainEnrichable[]): Promise<void> {
    if (files.length === 0) return;
    const idToDomain = await npmDomainsFromSqlite(path.dirname(files[0].path));
    // No database.sqlite next to the logs (NPM on MySQL/MariaDB): use the NPM plugin's
    // hosts, read from its database.sqlite or its generated nginx/proxy_host/*.conf files
    setNpmDomains(files, Object.keys(idToDomain).length === 0 ? npmHostDomains() : idToDomain);
}

async function enrichApacheNginx(files: DomainEnrichable[]): Promise<void> {
    const apacheVhosts = files.some(f => f.pluginId === 'apache') ? await apacheVhostsByLogFile() : new Map();
    // This config is the one of the main server: the same log name means another site elsewhere
    const servers = localServers('apache');
    const serverOf = serverFinder(servers);
    for (const file of files) {
        const vhost = file.pluginId === 'apache' && serverOf(file.path) === servers[0].path ? apacheVhosts.get(baseLogName(file.path)) : undefined;
        file.domain = vhost?.serverName ?? extractVhostFromLogPath(file.path);
        file.aliases = vhost?.aliases?.length ? vhost.aliases : undefined;
    }
}

/**
 * Sets `domain` / `aliases` on every web log file of `files` (NPM, Apache, Nginx), from
 * configs only. Then call enrichDomainsFromContent on the files actually shown.
 */
export async function enrichFileDomains<T extends DomainEnrichable>(files: T[]): Promise<void> {
    await enrichNpm(files.filter(f => f.pluginId === 'npm'));
    await enrichApacheNginx(files.filter(f => f.pluginId === 'apache' || f.pluginId === 'nginx'));
}

/** Content fallback for NPM / Nginx files still without a domain, read once per base file. */
export async function enrichDomainsFromContent<T extends DomainEnrichable>(files: T[]): Promise<void> {
    const contentDomains = new Map<string, Promise<string | undefined>>();
    await Promise.all(files
        .filter(f => !f.domain && (f.pluginId === 'npm' || f.pluginId === 'nginx'))
        .map(async f => {
            const key = path.join(path.dirname(f.path), baseLogName(f.path));
            if (!contentDomains.has(key)) contentDomains.set(key, domainFromLogContent(f.path, openedPathCheck(f.pluginId)));
            f.domain = await contentDomains.get(key);
        }));
}

/** Same for logs of other machines, from what they sent: their own NPM and vhosts are out of reach. */
export async function enrichRemoteDomains<T extends DomainEnrichable>(files: T[]): Promise<void> {
    for (const file of files) {
        const machine = remoteLogStore.machineOf(file.path);
        if (!machine || file.pluginId === 'host-system') continue;
        const proxyHost = file.pluginId === 'npm' ? /^proxy-host-(\d+)_/.exec(path.basename(file.path)) : null;
        file.domain = proxyHost ? (await remoteNpmDomains(machine.id))[proxyHost[1]]?.[0] : extractVhostFromLogPath(file.path);
    }
}

/** System logs have no domain: sets the name of the machine they come from. */
export async function enrichMachineName<T extends DomainEnrichable>(files: T[]): Promise<void> {
    const systemFiles = files.filter(f => f.pluginId === 'host-system');
    if (systemFiles.length === 0) return;
    const machine = await readHostHostname(runningInDocker());
    for (const f of systemFiles) f.machine = machine;
}
