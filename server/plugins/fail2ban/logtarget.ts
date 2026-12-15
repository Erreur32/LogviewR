/**
 * fail2ban `logtarget` allowlist.
 *
 * The fail2ban server runs as root and opens any other value as a file in append mode, and the
 * `path[format="..."]` option syntax lets the caller choose the whole line format. Without this
 * check a LogviewR admin could make root write chosen lines into any host file through the socket,
 * despite the read-only host mount. Only the standard targets and a log file under /var/log whose
 * name starts with "fail2ban" are accepted, with no option brackets and no '..' segment.
 */

const NAMED_TARGETS = /^(STDOUT|STDERR|SYSLOG|SYSTEMD-JOURNAL)$/i;
const FAIL2BAN_LOG_FILE = /^\/var\/log\/fail2ban[\w.-]*(\/[\w.-]+)?$/;

export const LOGTARGET_HINT = 'STDOUT, STDERR, SYSLOG, SYSTEMD-JOURNAL, /var/log/fail2ban*.log';

export function isAllowedLogtarget(value: unknown): value is string {
    if (typeof value !== 'string' || value.length === 0 || value.length > 255) return false;
    if (NAMED_TARGETS.test(value)) return true;
    return FAIL2BAN_LOG_FILE.test(value) && !value.split('/').includes('..');
}

/** `logtarget = ...` values of a fail2ban.local text that are not allowed (any section) */
export function disallowedLogtargets(content: string): string[] {
    const bad: string[] = [];
    for (const line of content.split(/\r?\n/)) {
        // No regex: a `\s*(.*?)\s*$` pattern backtracks polynomially on long runs of spaces
        const eq = line.indexOf('=');
        if (eq < 0 || line.slice(0, eq).trim().toLowerCase() !== 'logtarget') continue;
        const value = line.slice(eq + 1).trim();
        if (!isAllowedLogtarget(value)) bad.push(value);
    }
    return bad;
}
