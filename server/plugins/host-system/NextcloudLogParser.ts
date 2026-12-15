/**
 * Nextcloud log parser (host-system plugin)
 *
 * Two formats are found in a Nextcloud log folder (e.g. /var/log/nextcloud/):
 *
 * 1. nextcloud.log, written by Nextcloud itself: one JSON object per line
 *    {"reqId":"...","level":2,"time":"2026-12-14T01:30:07+01:00","remoteAddr":"10.0.0.1",
 *     "user":"--","app":"core","method":"GET","url":"/index.php/login","message":"...",
 *     "userAgent":"...","version":"35.0.4.3","exception":{...}}
 *    Levels: 0 debug, 1 info, 2 warning, 3 error, 4 fatal (shown as debug, info, warn, error, crit).
 *
 * 2. Maintenance scripts around occ (e.g. nextcloud_maintenance.log):
 *    "2026-07-09 13:30:47 [INFO] message". Indented continuation lines
 *    ("  - version: 30.0.6.2") have no timestamp and are left unparsed (shown raw).
 */

import type { ParsedLogEntry } from '../base/LogSourcePluginInterface.js';

/** Nextcloud numeric level → LogviewR level, using the names the level filter knows (fatal → crit) */
const NEXTCLOUD_LEVELS = ['debug', 'info', 'warn', 'error', 'crit'] as const;

/** Placeholder Nextcloud writes when a field has no value */
const EMPTY_VALUES = new Set(['', '--']);

/** "YYYY-MM-DD HH:MM:SS [LEVEL] message" written by shell scripts */
const SCRIPT_LINE_REGEX = /^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2})\s+\[([A-Za-z]+)\]\s?(.*)$/;

interface NextcloudException {
    Exception?: unknown;
    Message?: unknown;
}

function textField(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim();
    return EMPTY_VALUES.has(trimmed) ? undefined : trimmed;
}

function nextcloudLevel(raw: unknown): string {
    const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw), 10);
    return Number.isInteger(n) && n >= 0 && n < NEXTCLOUD_LEVELS.length ? NEXTCLOUD_LEVELS[n] : 'info';
}

function parseTime(raw: unknown): Date | string | undefined {
    if (typeof raw !== 'string' || raw.length === 0) return undefined;
    const date = new Date(raw);
    // Custom "logdateformat" values may not be parseable: keep the raw text then
    return Number.isNaN(date.getTime()) ? raw : date;
}

/** Appends the exception class and message when the log message does not already carry them */
function withException(message: string, exception: unknown): string {
    if (!exception || typeof exception !== 'object') return message;
    const ex = exception as NextcloudException;
    const cls = textField(ex.Exception);
    const exMessage = textField(ex.Message);
    const parts: string[] = [];
    if (cls) parts.push(cls.split('\\').pop() || cls);
    if (exMessage && !message.includes(exMessage)) parts.push(exMessage);
    return parts.length > 0 ? `${message} [${parts.join(': ')}]` : message;
}

/**
 * Parse one line of nextcloud.log (JSON). Returns null when the line is not a Nextcloud JSON entry.
 */
export function parseNextcloudJsonLine(line: string): ParsedLogEntry | null {
    const trimmed = line?.trim();
    if (!trimmed?.startsWith('{')) return null;

    let entry: Record<string, unknown>;
    try {
        entry = JSON.parse(trimmed);
    } catch {
        return null;
    }
    if (!entry || typeof entry !== 'object' || !('level' in entry) || !('message' in entry)) {
        return null;
    }

    const rawMessage = typeof entry.message === 'string' ? entry.message : JSON.stringify(entry.message);
    const app = textField(entry.app);
    const user = textField(entry.user);
    const ipAddress = textField(entry.remoteAddr);
    const method = textField(entry.method);
    const url = textField(entry.url);
    const userAgent = textField(entry.userAgent);
    const reqId = textField(entry.reqId);
    const version = textField(entry.version);

    return {
        timestamp: parseTime(entry.time),
        level: nextcloudLevel(entry.level),
        message: withException(rawMessage.trim(), entry.exception),
        ...(app && { app }),
        ...(user && { user }),
        ...(ipAddress && { ipAddress }),
        ...(method && { method }),
        ...(url && { url }),
        ...(userAgent && { userAgent }),
        ...(reqId && { reqId }),
        ...(version && { version }),
    };
}

function scriptLevel(raw: string): string {
    const level = raw.toLowerCase();
    if (level === 'warn' || level === 'warning') return 'warn';
    if (level === 'err' || level === 'error') return 'error';
    if (level === 'fatal' || level === 'crit' || level === 'critical') return 'crit';
    if (level === 'debug' || level === 'trace') return 'debug';
    if (level === 'notice') return 'notice';
    return 'info';
}

/**
 * Parse a "YYYY-MM-DD HH:MM:SS [LEVEL] message" line, the format of most home-made shell scripts.
 * The timestamp has no zone: it is read as server local time, like syslog dates.
 */
export function parseScriptLogLine(line: string): ParsedLogEntry | null {
    if (!line) return null;
    const match = SCRIPT_LINE_REGEX.exec(line.trimEnd());
    if (!match) return null;
    const date = new Date(match[1].replace(' ', 'T'));
    if (Number.isNaN(date.getTime())) return null;
    return {
        timestamp: date,
        level: scriptLevel(match[2]),
        message: match[3].trim(),
    };
}

/** Entry point for the 'nextcloud' log type: JSON first, then the script format */
export function parseNextcloudLine(line: string): ParsedLogEntry | null {
    return parseNextcloudJsonLine(line) ?? parseScriptLogLine(line);
}
