import type { LogAccessStatus } from '../utils/logAccess';
/**
 * Types for Log Viewer
 */

export interface LogEntry {
    id?: string;
    timestamp?: Date | string;
    level?: 'info' | 'warn' | 'error' | 'debug' | 'emerg' | 'alert' | 'crit' | 'notice';
    message: string;
    isParsed?: boolean; // Whether the log line was successfully parsed (false = raw line)
    [key: string]: unknown;
}

export interface LogFilters {
    search?: string;
    level?: string[];
    httpCode?: number[];
    dateFrom?: Date;
    dateTo?: Date;
    httpMethod?: string[];
    /** Per-column value filters (e.g. { module: ['security2'], action: ['configure'] }) */
    fields?: Record<string, string[]>;
    showUnparsed?: boolean; // Show/hide unparsed log lines (default: true)
    [key: string]: unknown;
}

export interface LogFileInfo {
    path: string;
    /** Log sent by another machine: where it is there */
    originPath?: string;
    /** Logs folder of its web server, when the plugin has several on this machine */
    server?: string;
    type: 'access' | 'error' | 'syslog' | 'auth' | 'kern' | 'daemon' | 'mail' | 'custom';
    size: number;
    modified: Date | string;
    enabled?: boolean;
    newLinesCount?: number;
    readable?: boolean; // Whether the file is readable (has proper permissions)
    access?: LogAccessStatus; // Why it cannot be opened (server check), when not readable
}

export interface ParsedLogResult {
    parsed: LogEntry;
}

export interface LogViewerResponse {
    pluginId?: string;
    filePath: string;
    logType: string;
    columns: string[];
    logs: ParsedLogResult[];
    totalLines: number;
    /** Sent back as `before` to read the lines before these; null when the log starts here */
    olderCursor: string | null;
    fileId?: number;
}

export interface LogFilesResponse {
    pluginId: string;
    basePath: string;
    patterns: string[];
    files: Array<{
        path: string;
        type: string;
        size: number;
        modified: string;
    }>;
}

export interface LogPluginStats {
    pluginId: string;
    status: 'ok' | 'warning' | 'error';
    totalFiles: number;
    readableFiles: number;
    unreadableFiles: number;
    totalSize: number; // Total size of all log files in bytes
    gzCount?: number; // Number of .gz files (for exporter stats)
    filesByType: {
        [type: string]: {
            total: number;
            readable: number;
            unreadable: number;
        };
    };
    errors: string[];
}
