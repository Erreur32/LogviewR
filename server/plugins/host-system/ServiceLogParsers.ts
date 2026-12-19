/**
 * Parsers for common Debian service logs read by the host-system plugin.
 *
 * - packages: dpkg.log, alternatives.log, apt/history.log, apt/term.log, unattended-upgrades/*
 * - php-fpm:  php*-fpm.log
 * - lynis:    lynis.log
 * - redis:    redis/redis-server.log
 * - mariadb:  mysql/error.log (MariaDB, MySQL 8)
 * - clamav:   clamav/freshclam.log, clamav.log
 * - cloud-init: cloud-init.log (dates in UTC), cloud-init-output.log
 *
 * Dates without a zone are read as server local time, like syslog dates.
 * Lines of a multi-line block that carry no date stay unparsed (shown raw), except the
 * apt/history.log keys, which are useful on their own (Upgrade:, Install:, Remove:...).
 */

import type { ParsedLogEntry } from '../base/LogSourcePluginInterface.js';

const MONTHS: Record<string, number> = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** "2026-12-15 06:20:20" (one or more spaces, optional ",ms" or ".ms") → local Date */
function isoLocal(date: string, time: string, ms = '0'): Date | null {
    const d = new Date(`${date}T${time}`);
    if (Number.isNaN(d.getTime())) return null;
    d.setMilliseconds(Number.parseInt(ms.padEnd(3, '0').slice(0, 3), 10));
    return d;
}

/** Day, English month abbreviation, year and "HH:MM:SS" → local Date */
function monthNameLocal(day: string, month: string, year: string, time: string, ms = '0'): Date | null {
    const m = MONTHS[month.slice(0, 3).toLowerCase()];
    const [h, min, s] = time.split(':').map(n => Number.parseInt(n, 10));
    if (m === undefined || [h, min, s].some(Number.isNaN)) return null;
    const d = new Date(Number.parseInt(year, 10), m, Number.parseInt(day, 10), h, min, s,
        Number.parseInt(ms.padEnd(3, '0').slice(0, 3), 10));
    return Number.isNaN(d.getTime()) ? null : d;
}

/** Level word written by a service (WARNING, err, FATAL, trace...) → LogviewR level */
export function levelFromWord(word: string): string {
    const w = word.toLowerCase();
    if (w.startsWith('warn')) return 'warn';
    if (w === 'error' || w === 'err') return 'error';
    if (w === 'critical' || w === 'crit' || w === 'fatal' || w === 'alert' || w === 'emergency') return 'crit';
    if (w === 'notice') return 'notice';
    if (w === 'debug' || w === 'trace') return 'debug';
    return 'info';
}

// ---------------------------------------------------------------- packages

/** dpkg.log: "2026-12-02 06:20:03 upgrade glow:amd64 3.0.0 3.1.0" */
const DPKG_REGEX = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) (\S+) (.*)$/;
/** alternatives.log: "update-alternatives 2026-12-10 06:20:06: run with --install ..." */
const ALTERNATIVES_REGEX = /^update-alternatives (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}): (.*)$/;
/** unattended-upgrades*.log: "2026-12-15 06:20:05,548 INFO message" */
const UNATTENDED_REGEX = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}),(\d{1,3}) ([A-Z]+) (?:- )?(.*)$/;
/** apt/history.log and term.log date lines: "Start-Date: 2026-12-15  06:20:07", "Log ended: ..." */
const APT_DATE_REGEX = /^(Start-Date|End-Date|Log started|Log ended): (\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})\s*$/;
/** apt/history.log keys without a date: "Upgrade: pkg:amd64 (old, new), ..." */
const APT_KEY_REGEX = /^(Commandline|Requested-By|Install|Upgrade|Remove|Purge|Downgrade|Reinstall|Error): (.*)$/;

const DPKG_ACTIONS_WITH_VERSIONS = new Set(['install', 'upgrade', 'remove', 'purge', 'configure', 'trigproc']);

function parseDpkg(line: string): ParsedLogEntry | null {
    const m = DPKG_REGEX.exec(line);
    if (!m) return null;
    const timestamp = isoLocal(m[1], m[2]);
    if (!timestamp) return null;
    const action = m[3];
    const rest = m[4].trim();
    const fields = rest.split(/\s+/);
    const entry: ParsedLogEntry = { timestamp, level: 'info', action, message: `${action} ${rest}` };

    if (DPKG_ACTIONS_WITH_VERSIONS.has(action) && fields.length >= 3) {
        // "<pkg> <old> <new>": <none> marks a missing side
        const [pkg, from, to] = fields;
        entry.package = pkg;
        entry.version = action === 'remove' || action === 'purge' ? from : (to === '<none>' ? from : to);
        if (action === 'upgrade' && from !== '<none>') entry.previousVersion = from;
    } else if (action === 'status' && fields.length >= 3) {
        // "status <state> <pkg> <version>"
        entry.action = `status ${fields[0]}`;
        entry.package = fields[1];
        entry.version = fields[2];
        entry.level = 'debug';
    } else if (action === 'startup') {
        entry.level = 'debug';
    }
    return entry;
}

/** "pkg:amd64 (1.0, 1.1), other:amd64 (2.0)" → package names */
function aptPackages(list: string): string[] {
    return [...list.matchAll(/(?:^|, )([^\s,(]+) \(/g)].map(m => m[1]);
}

function parseAptKey(line: string): ParsedLogEntry | null {
    const m = APT_KEY_REGEX.exec(line);
    if (!m) return null;
    const key = m[1];
    const value = m[2].trim();
    const entry: ParsedLogEntry = {
        level: key === 'Error' ? 'error' : 'info',
        action: key.toLowerCase(),
        message: `${key}: ${value}`,
    };
    const packages = key === 'Commandline' || key === 'Requested-By' || key === 'Error' ? [] : aptPackages(value);
    if (packages.length === 1) entry.package = packages[0];
    else if (packages.length > 1) entry.package = `${packages.length} packages`;
    return entry;
}

/** Entry point for the 'packages' log type */
export function parsePackageLine(line: string): ParsedLogEntry | null {
    if (!line?.trim()) return null;
    const trimmed = line.trimEnd();

    const uu = UNATTENDED_REGEX.exec(trimmed);
    if (uu) {
        const timestamp = isoLocal(uu[1], uu[2], uu[3]);
        if (timestamp) return { timestamp, level: levelFromWord(uu[4]), message: uu[5].trim() };
    }

    const alt = ALTERNATIVES_REGEX.exec(trimmed);
    if (alt) {
        const timestamp = isoLocal(alt[1], alt[2]);
        if (timestamp) {
            const message = alt[3].trim();
            const action = /^run with --(\S+)/.exec(message)?.[1] ?? (/^link group (\S+) updated/.test(message) ? 'link' : undefined);
            return { timestamp, level: 'info', message, ...(action && { action }) };
        }
    }

    const aptDate = APT_DATE_REGEX.exec(trimmed);
    if (aptDate) {
        const timestamp = isoLocal(aptDate[2], aptDate[3]);
        if (timestamp) {
            const action = aptDate[1].toLowerCase().replace(' ', '-');
            return { timestamp, level: 'debug', action, message: aptDate[1] };
        }
    }

    return parseDpkg(trimmed) ?? parseAptKey(trimmed);
}

// ---------------------------------------------------------------- php-fpm

/** "[24-May-2026 07:02:14] NOTICE: fpm is running, pid 3644", optional ".ms" and "[pool www]" */
const PHP_FPM_REGEX = /^\[(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}:\d{2}:\d{2})(?:\.(\d+))?\] ([A-Z]+): (?:\[pool ([^\]]+)\] )?(.*)$/;

export function parsePhpFpmLine(line: string): ParsedLogEntry | null {
    const m = PHP_FPM_REGEX.exec(line?.trimEnd() ?? '');
    if (!m) return null;
    const timestamp = monthNameLocal(m[1], m[2], m[3], m[4], m[5]);
    if (!timestamp) return null;
    return {
        timestamp,
        level: levelFromWord(m[6]),
        message: m[8].trim(),
        ...(m[7] && { pool: m[7] }),
    };
}

// ---------------------------------------------------------------- lynis

/** "2026-12-15 00:22:32 Suggestion: Install libpam-tmpdir ... [test:DEB-0280] [details:-] [solution:-]" */
const LYNIS_REGEX = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) (.*)$/;

export function parseLynisLine(line: string): ParsedLogEntry | null {
    const m = LYNIS_REGEX.exec(line?.trimEnd() ?? '');
    if (!m) return null;
    const timestamp = isoLocal(m[1], m[2]);
    if (!timestamp) return null;
    const message = m[3].trim();
    let level = 'info';
    if (/^Warning:/i.test(message)) level = 'warn';
    else if (/^Suggestion:/i.test(message)) level = 'notice';
    else if (/^(Error|Fatal)/i.test(message)) level = 'error';
    const test = /\[test:([^\][]+)\]/.exec(message)?.[1];
    return { timestamp, level, message, ...(test && test !== '-' && { test }) };
}

// ---------------------------------------------------------------- redis

/**
 * Redis 3+: "1366:M 15 Dec 2026 10:13:50.106 * Background saving terminated with success"
 * Redis 2:  "[1366] 15 Dec 10:13:50.106 * ..." (no year: current year)
 * Level marks: "." debug, "-" verbose, "*" notice, "#" warning.
 */
const REDIS_REGEX = /^(\d+):([XCSM]) (\d{1,2}) ([A-Za-z]{3}) (\d{4}) (\d{2}:\d{2}:\d{2})(?:\.(\d+))? ([.\-*#]) (.*)$/;
const REDIS_OLD_REGEX = /^\[(\d+)\] (\d{1,2}) ([A-Za-z]{3}) (\d{2}:\d{2}:\d{2})(?:\.(\d+))? ([.\-*#]) (.*)$/;
const REDIS_ROLES: Record<string, string> = { M: 'master', S: 'replica', C: 'child', X: 'sentinel' };
const REDIS_LEVELS: Record<string, string> = { '.': 'debug', '-': 'debug', '*': 'info', '#': 'warn' };

export function parseRedisLine(line: string): ParsedLogEntry | null {
    const trimmed = line?.trimEnd() ?? '';
    const m = REDIS_REGEX.exec(trimmed);
    if (m) {
        const timestamp = monthNameLocal(m[3], m[4], m[5], m[6], m[7]);
        if (!timestamp) return null;
        return {
            timestamp,
            level: REDIS_LEVELS[m[8]],
            pid: Number.parseInt(m[1], 10),
            role: REDIS_ROLES[m[2]],
            message: m[9].trim(),
        };
    }
    const old = REDIS_OLD_REGEX.exec(trimmed);
    if (old) {
        const timestamp = monthNameLocal(old[2], old[3], String(new Date().getFullYear()), old[4], old[5]);
        if (!timestamp) return null;
        return { timestamp, level: REDIS_LEVELS[old[6]], pid: Number.parseInt(old[1], 10), message: old[7].trim() };
    }
    return null;
}

// ---------------------------------------------------------------- mariadb / mysql

/** MariaDB: "2026-12-09  6:52:08 0 [Warning] message" (hour padded with a space) */
const MARIADB_REGEX = /^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2}):(\d{2}) (\d+) \[([A-Za-z]+)\] (.*)$/;
/** MySQL 8: "2026-12-15T06:20:00.123456Z 0 [Warning] [MY-010068] [Server] message" */
const MYSQL8_REGEX = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})) (\d+) \[([A-Za-z]+)\] (?:\[(MY-\d+)\] )?(?:\[([A-Za-z]+)\] )?(.*)$/;

function mariadbLevel(word: string): string {
    const w = word.toLowerCase();
    if (w === 'note' || w === 'system') return 'info';
    return levelFromWord(w);
}

/** "InnoDB: message" → InnoDB as the component */
function mariadbComponent(message: string): string | undefined {
    return /^([A-Za-z][\w-]{1,30}): /.exec(message)?.[1];
}

export function parseMariadbLine(line: string): ParsedLogEntry | null {
    const trimmed = line?.trimEnd() ?? '';
    const m = MARIADB_REGEX.exec(trimmed);
    if (m) {
        const timestamp = isoLocal(m[1], `${m[2].padStart(2, '0')}:${m[3]}:${m[4]}`);
        if (!timestamp) return null;
        const message = m[7].trim();
        const component = mariadbComponent(message);
        return { timestamp, level: mariadbLevel(m[6]), thread: Number.parseInt(m[5], 10), message, ...(component && { component }) };
    }
    const m8 = MYSQL8_REGEX.exec(trimmed);
    if (m8) {
        const timestamp = new Date(m8[1]);
        if (Number.isNaN(timestamp.getTime())) return null;
        const component = m8[5];
        return {
            timestamp,
            level: mariadbLevel(m8[3]),
            thread: Number.parseInt(m8[2], 10),
            message: m8[6].trim(),
            ...(component && { component }),
            ...(m8[4] && { code: m8[4] }),
        };
    }
    return null;
}

// ---------------------------------------------------------------- clamav

/** freshclam / clamd: "Tue Dec 15 10:15:23 2026 -> WARNING: message" */
const CLAMAV_REGEX = /^[A-Za-z]{3} ([A-Za-z]{3})\s+(\d{1,2}) (\d{2}:\d{2}:\d{2}) (\d{4}) -> (.*)$/;

export function parseClamavLine(line: string): ParsedLogEntry | null {
    const m = CLAMAV_REGEX.exec(line?.trimEnd() ?? '');
    if (!m) return null;
    const timestamp = monthNameLocal(m[2], m[1], m[4], m[3]);
    if (!timestamp) return null;
    let message = m[5].trim();
    let level = 'info';
    const prefix = /^(WARNING|ERROR|LibClamAV Error|LibClamAV Warning):\s*/i.exec(message);
    if (prefix) {
        level = /error/i.test(prefix[1]) ? 'error' : 'warn';
        message = message.slice(prefix[0].length);
    } else if (/^-+$/.test(message)) {
        level = 'debug';
    } else if (/FOUND$/.test(message)) {
        level = 'warn';
    }
    return { timestamp, level, message };
}

// ---------------------------------------------------------------- cloud-init

/** cloud-init.log: "2026-05-23 10:11:10,444 - main.py[INFO]: message"; cloud-init logs in UTC (time.gmtime) */
const CLOUD_INIT_REGEX = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}),(\d{1,3}) - ([^\s[\]]+)\[([A-Z]+)\]: ?(.*)$/;
/** cloud-init-output.log stage lines: "Cloud-init v. 25.1.4 running 'init' at Sat, 23 May 2026 10:11:13 +0000. Up 6.55 seconds." */
const CLOUD_INIT_STAGE_REGEX = /^Cloud-init v\. \S+ (?:running '([^']+)'|(finished)) at ([A-Za-z]{3}, \d{1,2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} [+-]\d{4})/;

/** One line of cloud-init.log or cloud-init-output.log. Undated output lines (ci-info tables, command output) keep their text. */
export function parseCloudInitLine(line: string): ParsedLogEntry | null {
    const text = line?.trimEnd() ?? '';
    const m = CLOUD_INIT_REGEX.exec(text);
    if (m) {
        const timestamp = new Date(`${m[1]}T${m[2]}.${m[3].padEnd(3, '0')}Z`);
        if (Number.isNaN(timestamp.getTime())) return null;
        return { timestamp, level: levelFromWord(m[5]), module: m[4], message: m[6].trim() };
    }
    const stage = CLOUD_INIT_STAGE_REGEX.exec(text);
    if (stage) {
        const timestamp = new Date(stage[3]);
        if (Number.isNaN(timestamp.getTime())) return null;
        return { timestamp, level: 'info', stage: stage[1] ?? stage[2], message: text };
    }
    if (!text.trim()) return null;
    const word = /\b(WARNING|WARN|ERROR|CRITICAL|FATAL)\b/.exec(text);
    return { level: word ? levelFromWord(word[1]) : 'info', message: text };
}
