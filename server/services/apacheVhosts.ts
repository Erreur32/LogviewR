/**
 * Apache virtual hosts read from the Apache configuration (read-only): ServerName, ServerAlias
 * and the CustomLog / ErrorLog files of each <VirtualHost>. Lets LogviewR name the domain of a
 * log file even when the file name carries none (access.log, backend.log, custom names).
 *
 * Sources, first readable one wins: /etc/apache2/sites-enabled (Debian, Ubuntu),
 * /etc/httpd/conf.d (RHEL family), through the host mount (/host) when running in Docker.
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { runningInDocker } from '../utils/hostHostname.js';

export interface ApacheVhost {
    serverName: string;
    aliases: string[];
    /** Base names of the log files the vhost writes (access.example.fr.log, ...) */
    logFiles: string[];
}

const CONF_DIRS = ['etc/apache2/sites-enabled', 'etc/httpd/conf.d'];
const MAX_CONF_BYTES = 512 * 1024;
const CACHE_MS = 60_000;

/** Lowercase, strip a :port and www., drop wildcards and empties. */
function cleanName(name: string): string | null {
    const n = name.trim().toLowerCase().replace(/:\d+$/, '').replace(/^www\./, '');
    return n && !n.includes('*') && n.includes('.') ? n : null;
}

/** First argument of a log directive: the file path (quotes removed), null for piped logs. */
function logPathArg(rest: string): string | null {
    const m = /^"([^"]+)"|^(\S+)/.exec(rest.trim());
    const p = m?.[1] ?? m?.[2];
    return p && !p.startsWith('|') ? p : null;
}

/** Parse every <VirtualHost> block of one Apache config file. */
export function parseApacheVhostConfig(text: string): ApacheVhost[] {
    const vhosts: ApacheVhost[] = [];
    let current: { names: string[]; aliases: string[]; logs: string[] } | null = null;
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        if (/^<VirtualHost\b/i.test(line)) {
            current = { names: [], aliases: [], logs: [] };
            continue;
        }
        if (/^<\/VirtualHost>/i.test(line)) {
            const [serverName, ...rest] = [...current?.names ?? [], ...current?.aliases ?? []];
            if (current && serverName && current.logs.length) {
                vhosts.push({ serverName, aliases: [...new Set(rest)].filter(a => a !== serverName), logFiles: [...new Set(current.logs)] });
            }
            current = null;
            continue;
        }
        if (!current) continue;
        const m = /^(ServerName|ServerAlias|CustomLog|ErrorLog|TransferLog)\s+(.+)$/i.exec(line);
        if (!m) continue;
        const directive = m[1].toLowerCase();
        if (directive === 'servername' || directive === 'serveralias') {
            const names = m[2].split(/\s+/).map(cleanName).filter((n): n is string => !!n);
            (directive === 'servername' ? current.names : current.aliases).push(...names);
        } else {
            const p = logPathArg(m[2]);
            if (p) current.logs.push(path.basename(p.replace(/\$\{[^}]+\}/g, '')));
        }
    }
    return vhosts;
}

/** Config file path, following a symlink inside the host mount (sites-enabled links are absolute). */
async function resolveInRoot(file: string, root: string): Promise<string> {
    try {
        const target = await fs.readlink(file);
        return path.isAbsolute(target) ? path.join(root, target) : path.resolve(path.dirname(file), target);
    } catch {
        return file; // not a symlink
    }
}

let cache: { at: number; byLogFile: Map<string, ApacheVhost> } | null = null;

/**
 * Apache vhost of each log file base name (access.example.fr.log -> vhost), cached for a minute.
 * Empty map when Apache is not installed here or its config cannot be read.
 */
export async function apacheVhostsByLogFile(): Promise<Map<string, ApacheVhost>> {
    if (cache && Date.now() - cache.at < CACHE_MS) return cache.byLogFile;
    const root = runningInDocker() ? (process.env.HOST_ROOT_PATH || '/host') : '/';
    const byLogFile = new Map<string, ApacheVhost>();
    for (const rel of CONF_DIRS) {
        const dir = path.join(root, rel);
        let names: string[];
        try {
            names = (await fs.readdir(dir)).filter(n => n.endsWith('.conf'));
        } catch {
            continue;
        }
        for (const name of names) {
            try {
                const file = await resolveInRoot(path.join(dir, name), root);
                const stat = await fs.stat(file);
                if (!stat.isFile() || stat.size > MAX_CONF_BYTES) continue;
                for (const vhost of parseApacheVhostConfig(await fs.readFile(file, 'utf8'))) {
                    for (const log of vhost.logFiles) if (!byLogFile.has(log)) byLogFile.set(log, vhost);
                }
            } catch { /* unreadable config file: skipped */ }
        }
        if (byLogFile.size) break;
    }
    cache = { at: Date.now(), byLogFile };
    return byLogFile;
}
