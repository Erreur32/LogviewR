/**
 * Domain (virtual host) of a web log file, for the "largest log files" dashboard card:
 * from the file name or folder (Apache, Nginx), or from the log lines themselves (NPM proxy
 * hosts, whose file names only carry an id: proxy-host-12_access.log).
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { openLogFile, openLogStream, type PathCheck } from './logReaderService.js';

const DOMAIN = '[a-zA-Z0-9][a-zA-Z0-9.\\-]*\\.[a-zA-Z]{2,}';
/** example.com-access.log, sub.example.com_error.log, example.com.access.log */
const DOMAIN_FIRST = new RegExp(`^(${DOMAIN})[-_.](?:access|error)`, 'i');
/** access.example.com.log, error.sub.example.com.log (Debian vhost naming seen on Apache) */
const DOMAIN_AFTER = new RegExp(`^(?:access|error)[-_.](${DOMAIN})\\.log$`, 'i');
const SKIP_DIRS = new Set(['apache2', 'httpd', 'nginx', 'npm', 'logs', 'log', 'apache']);

/** Log file name without compression and rotation suffixes (access.log.2.gz -> access.log). */
export function baseLogName(filePath: string): string {
    return path.basename(filePath).replace(/\.(gz|bz2|xz)$/i, '').replace(/\.\d+$/, '').replace(/[.-]\d{8}$/, '');
}

/** Vhost from an Apache or Nginx log path (file name first, then a parent folder named like a domain). */
export function extractVhostFromLogPath(filePath: string): string | undefined {
    const name = baseLogName(filePath);
    const m = DOMAIN_FIRST.exec(name) ?? DOMAIN_AFTER.exec(name);
    if (m) return m[1].toLowerCase();
    const parent = path.basename(path.dirname(filePath));
    if (new RegExp(`^${DOMAIN}$`).test(parent) && !SKIP_DIRS.has(parent.toLowerCase())) return parent.toLowerCase();
    return undefined;
}

/**
 * Host named in an NPM / nginx log line: NPM access format `... GET https example.com "/path" ...`,
 * nginx error format `..., server: example.com, ..., host: "example.com"`. Undefined otherwise.
 */
export function hostFromLogLine(line: string): string | undefined {
    const m = /\s(?:https?|-)\s+([a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z]{2,})\s+"/.exec(line)
        ?? /\bhost: "([a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z]{2,})(?::\d+)?"/.exec(line)
        ?? /\bserver: ([a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z]{2,}),/.exec(line);
    return m ? m[1].toLowerCase() : undefined;
}

const TAIL_BYTES = 16 * 1024;

/** Last bytes of a plain file (empty string when unreadable). */
async function readTail(file: string, isAllowedPath?: PathCheck): Promise<string> {
    let handle: fs.FileHandle | undefined;
    try {
        const opened = await openLogFile(file, isAllowedPath);
        handle = opened.handle;
        const { size } = opened.stats;
        const length = Math.min(size, TAIL_BYTES);
        const buf = Buffer.alloc(length);
        await handle.read(buf, 0, length, size - length);
        return buf.toString('utf8');
    } catch {
        return '';
    } finally {
        await handle?.close();
    }
}

/** First decompressed bytes of a .gz file (empty string when unreadable). */
async function readGzipHead(file: string, isAllowedPath?: PathCheck): Promise<string> {
    const chunks: Buffer[] = [];
    let total = 0;
    let destroy: (() => void) | undefined;
    try {
        const opened = await openLogStream(file, true, 'utf8', isAllowedPath);
        destroy = opened.destroy;
        for await (const chunk of opened.stream) {
            chunks.push(chunk as Buffer);
            total += (chunk as Buffer).length;
            if (total >= TAIL_BYTES) break;
        }
    } catch { /* refused, unreadable or damaged: keep what was read */ } finally {
        destroy?.();
    }
    return Buffer.concat(chunks).toString('utf8');
}

/** Hosts named in log lines, the most frequent first */
function hostsByFrequency(text: string): string[] {
    const counts = new Map<string, number>();
    for (const line of text.split('\n')) {
        const host = hostFromLogLine(line);
        if (host) counts.set(host, (counts.get(host) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([host]) => host);
}

/** Hosts in the last lines of a plain web log, the most frequent first. */
export async function hostsFromLogContent(filePath: string, isAllowedPath?: PathCheck): Promise<string[]> {
    return hostsByFrequency(await readTail(filePath, isAllowedPath));
}

/**
 * Most frequent host in a web log file: the current uncompressed file of the same name first
 * (rotated .1/.gz files share it), then the file itself (a .gz is decompressed on the fly)
 * when the current one is empty or missing. Undefined when none is found.
 */
export async function domainFromLogContent(filePath: string, isAllowedPath?: PathCheck): Promise<string | undefined> {
    const current = path.join(path.dirname(filePath), baseLogName(filePath));
    const fromCurrent = (await hostsFromLogContent(current, isAllowedPath))[0];
    if (fromCurrent || current === filePath) return fromCurrent;
    const own = /\.gz$/i.test(filePath) ? await readGzipHead(filePath, isAllowedPath) : await readTail(filePath, isAllowedPath);
    return hostsByFrequency(own)[0];
}
