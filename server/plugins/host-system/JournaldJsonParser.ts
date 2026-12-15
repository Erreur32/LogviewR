/**
 * Journald JSON Parser
 * 
 * Parser for journald logs in JSON format (journalctl -o json)
 * This format avoids fragile parsing as data is already structured
 * 
 * Format example:
 * {
 *   "__REALTIME_TIMESTAMP": "1234567890123456",
 *   "_HOSTNAME": "hostname",
 *   "_SYSTEMD_UNIT": "sshd.service",
 *   "MESSAGE": "Accepted password for user from 192.168.1.1",
 *   "PRIORITY": "6"
 * }
 */

import type { ParsedLogEntry } from '../base/LogSourcePluginInterface.js';
import { firstIpv6 } from './ipv6Extract.js';

/**
 * Journald JSON log entry interface
 */
interface JournaldJsonEntry {
    __REALTIME_TIMESTAMP?: string;
    _HOSTNAME?: string;
    _SYSTEMD_UNIT?: string;
    _COMM?: string;
    _PID?: string;
    /** A string, or an array of byte values when journalctl met non-printable bytes. */
    MESSAGE?: unknown;
    PRIORITY?: string;
    SYSLOG_IDENTIFIER?: string;
    SYSLOG_PID?: string;
    SYSLOG_FACILITY?: string;
    SYSLOG_SEVERITY?: string;
    [key: string]: unknown;
}

/** Parse microsecond epoch to Date, or undefined if missing/invalid */
function parseRealtime(raw: string | undefined): Date | undefined {
    if (!raw) return undefined;
    const us = Number.parseInt(raw, 10);
    return Number.isNaN(us) ? undefined : new Date(us / 1000);
}

/** Parse PID from journald entry (tries _PID then SYSLOG_PID) */
function parsePid(j: JournaldJsonEntry): number | undefined {
    const raw = j._PID ?? j.SYSLOG_PID;
    if (!raw) return undefined;
    const n = Number.parseInt(raw, 10);
    return Number.isNaN(n) ? undefined : n;
}

/**
 * Parse a journald JSON log line
 *
 * @param line JSON string from journalctl -o json
 * @returns Parsed log entry or null if parsing fails
 */
export function parseJournaldJson(line: string): ParsedLogEntry | null {
    if (!line || line.trim().length === 0) return null;

    let jsonEntry: JournaldJsonEntry;
    try {
        jsonEntry = JSON.parse(line);
    } catch {
        return null;
    }

    const priorityRaw = jsonEntry.PRIORITY ? Number.parseInt(jsonEntry.PRIORITY, 10) : undefined;
    const message = messageText(jsonEntry.MESSAGE);
    const hostname = jsonEntry._HOSTNAME || (jsonEntry.HOSTNAME as string | undefined);
    const service = jsonEntry._SYSTEMD_UNIT || jsonEntry.SYSLOG_IDENTIFIER || jsonEntry._COMM;
    const pid = parsePid(jsonEntry);
    const ipAddress = extractIpAddress(message);
    const user = extractUser(message);
    const action = extractAction(message);

    return {
        timestamp: parseRealtime(jsonEntry.__REALTIME_TIMESTAMP) ?? new Date(),
        level: priorityRaw === undefined ? 'info' : getLevelFromPriority(priorityRaw),
        message: message.trim(),
        ...(hostname && { hostname }),
        ...(service && { service, tag: service }),
        ...(pid !== undefined && { pid }),
        ...(ipAddress && { ipAddress }),
        ...(user && { user }),
        ...(action && { action }),
        ...(priorityRaw !== undefined && { priority: priorityRaw }),
    };
}

/**
 * Get log level from syslog priority
 * 
 * @param priority Syslog priority (0-7)
 * @returns Log level string
 */
function getLevelFromPriority(priority: number): string {
    const severity = priority % 8;
    
    if (severity <= 2) return 'error';      // Emergency, Alert, Critical
    if (severity === 3) return 'error';     // Error
    if (severity === 4) return 'warning';    // Warning
    if (severity <= 6) return 'info';       // Notice, Informational, Debug
    
    return 'info';
}

/**
 * Extract IP address from message (IPv4 and IPv6)
 */
/**
 * MESSAGE as text: journalctl -o json writes an array of byte values when the
 * message holds non-printable bytes; any other non-string value is stringified.
 */
function messageText(raw: unknown): string {
    if (typeof raw === 'string') return raw;
    if (raw === undefined || raw === null) return '';
    if (Array.isArray(raw) && raw.every(b => Number.isInteger(b) && b >= 0 && b <= 255)) {
        return Buffer.from(raw as number[]).toString('utf8');
    }
    if (typeof raw === 'number' || typeof raw === 'boolean' || typeof raw === 'bigint') return String(raw);
    return JSON.stringify(raw) ?? '';
}

function extractIpAddress(message: string): string | undefined {
    // IPv6 first: [2001:db8::1] or 2001:db8::1 (validated, plain words are not addresses)
    const ipv6 = firstIpv6(message, true);
    if (ipv6) return ipv6;
    
    // Try IPv4: 192.168.1.1
    const ipv4Regex = /\b(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/;
    const ipv4Match = message.match(ipv4Regex);
    if (ipv4Match) {
        return ipv4Match[1];
    }
    
    return undefined;
}

/**
 * Extract username from message
 */
function extractUser(message: string): string | undefined {
    // Pattern 1: "for user" or "for username"
    const forPattern = /for\s+([a-z_][a-z0-9_\-]*)/i;
    const forMatch = message.match(forPattern);
    if (forMatch) {
        return forMatch[1];
    }
    
    // Pattern 2: "user=username" or "user = username"
    const userEqualsPattern = /user\s*=\s*([a-z_][a-z0-9_\-]*)/i;
    const userEqualsMatch = message.match(userEqualsPattern);
    if (userEqualsMatch) {
        return userEqualsMatch[1];
    }
    
    // Pattern 3: "Accepted password for username"
    const acceptedPattern = /accepted\s+(?:password|publickey)\s+for\s+([a-z_][a-z0-9_\-]*)/i;
    const acceptedMatch = message.match(acceptedPattern);
    if (acceptedMatch) {
        return acceptedMatch[1];
    }
    
    return undefined;
}

/**
 * Extract action from message
 */
function extractAction(message: string): string | undefined {
    const lowerMessage = message.toLowerCase();
    const actions = [
        'accepted', 'failed', 'disconnected', 'opened', 'closed', 
        'authentication failure', 'connection', 'login', 'logout'
    ];
    
    for (const action of actions) {
        if (lowerMessage.includes(action)) {
            return action;
        }
    }
    
    return undefined;
}

/**
 * Check if a line is JSON format (journald JSON)
 * 
 * @param line Log line to check
 * @returns true if line appears to be JSON
 */
export function isJournaldJson(line: string): boolean {
    if (!line || line.trim().length === 0) {
        return false;
    }
    
    const trimmed = line.trim();
    return trimmed.startsWith('{') && trimmed.endsWith('}');
}
