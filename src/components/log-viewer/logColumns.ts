/**
 * Column helpers shared by the log table: i18n label keys, alignment,
 * empty-column detection and per-file-type visibility overrides.
 */

import { useCallback, useEffect, useState } from 'react';
import type { LogEntry } from '../../types/logViewer.js';

/** Column name (lower case) → key under logViewer.table.columns */
const LABEL_KEY_ALIASES: Record<string, string> = {
    timestamp: 'date',
    time: 'date',
    severity: 'level',
    urlpath: 'url',
    statuscode: 'status',
    httpcode: 'status',
    'user-agent': 'useragent',
};

const KNOWN_COLUMN_KEYS = new Set([
    'date', 'hostname', 'tag', 'level', 'message', 'service', 'component', 'pid', 'tid', 'action',
    'ipaddress', 'queueid', 'user', 'vhost', 'port', 'ip', 'method', 'url', 'status', 'size',
    'referer', 'useragent', 'module', 'clientip', 'remoteip', 'host', 'protocol', 'upstream',
    'upstreamstatus', 'responsetime', 'cache', 'gzip', 'app', 'package', 'version', 'pool',
    'test', 'role', 'thread', 'stage',
]);

/** i18n key for a column header, or null when the column has no translation (shown as is). */
export function getColumnLabelKey(column: string): string | null {
    const col = column.toLowerCase();
    const key = LABEL_KEY_ALIASES[col] ?? col;
    return KNOWN_COLUMN_KEYS.has(key) ? `logViewer.table.columns.${key}` : null;
}

const RIGHT_ALIGNED = new Set(['size', 'responsetime', 'pid', 'tid', 'port']);
const CENTERED = new Set(['status', 'statuscode', 'httpcode', 'method', 'level', 'severity', 'upstreamstatus', 'cache', 'gzip']);

/** Header and cells of a column share this alignment. */
export function getColumnAlign(column: string): 'left' | 'center' | 'right' {
    const col = column.toLowerCase();
    if (RIGHT_ALIGNED.has(col)) return 'right';
    if (CENTERED.has(col)) return 'center';
    return 'left';
}

const NEVER_AUTO_HIDDEN = new Set(['timestamp', 'date', 'time', 'message']);

export function isEmptyCellValue(value: unknown): boolean {
    if (value === null || value === undefined) return true;
    if (typeof value === 'string') {
        const s = value.trim();
        return s === '' || s === '-';
    }
    return false;
}

/** Columns with no value on any line (never the date or the message). Empty input: none. */
export function findEmptyColumns(columns: string[], logs: LogEntry[]): Set<string> {
    const empty = new Set<string>();
    if (logs.length === 0) return empty;
    for (const col of columns) {
        if (NEVER_AUTO_HIDDEN.has(col.toLowerCase())) continue;
        if (logs.every((log) => isEmptyCellValue(log[col]))) empty.add(col);
    }
    return empty;
}

/** Column visibility the user set by hand, kept per plugin and log type. */
export type ColumnOverrides = Record<string, boolean>;

const storageKey = (scope: string) => `logviewr.columns.${scope}`;

function readOverrides(scope: string): ColumnOverrides {
    try {
        const raw = localStorage.getItem(storageKey(scope));
        const parsed: unknown = raw ? JSON.parse(raw) : {};
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        return Object.fromEntries(
            Object.entries(parsed as Record<string, unknown>).filter(([, v]) => typeof v === 'boolean')
        ) as ColumnOverrides;
    } catch {
        return {};
    }
}

export function useColumnOverrides(scope: string) {
    const [overrides, setOverrides] = useState<ColumnOverrides>(() => readOverrides(scope));

    useEffect(() => {
        setOverrides(readOverrides(scope));
    }, [scope]);

    const save = useCallback((next: ColumnOverrides) => {
        setOverrides(next);
        try {
            if (Object.keys(next).length === 0) localStorage.removeItem(storageKey(scope));
            else localStorage.setItem(storageKey(scope), JSON.stringify(next));
        } catch {
            /* storage full or disabled: keep the in-memory choice */
        }
    }, [scope]);

    return { overrides, save };
}

/** Visible = what the user chose, else shown unless the column is empty. */
export function resolveVisibleColumns(columns: string[], empty: Set<string>, overrides: ColumnOverrides): string[] {
    return columns.filter((col) => overrides[col] ?? !empty.has(col));
}
