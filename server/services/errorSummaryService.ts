/**
 * Error Summary Service
 *
 * Phase 1 (current): Fast count of error/warn level lines per file.
 *   - Lists error log files (plugin patterns; .gz and .tar.gz always excluded).
 *   - For each file: read last N lines, count lines matching [error]/[warn] (simple regex). No full parsing.
 *   - Produces the list of "files to analyze" with their error count. Fast even on large files.
 *
 * Phase 2 (to be added later): Detailed analysis and "entrées suspectes" (suspect entries) per file.
 *   - Full parsing, dedup, top errors, security hints. Will use the list from phase 1.
 *
 * File selection: plugin.getDefaultFilePatterns(), isErrorLogFile(), exclude .gz and .tar.gz.
 */

import type { LogSourcePlugin } from '../plugins/base/LogSourcePluginInterface.js';
import { pluginManager } from './pluginManager.js';
import { logReaderService } from './logReaderService.js';
import { remoteLogStore } from './remoteLogStore.js';
import { locateListedLog, LogPathDeniedError } from './logPathGuard.js';
import { PluginConfigRepository } from '../database/models/PluginConfig.js';
import { logger } from '../utils/logger.js';
import { getErrorAnalysisConfig, DEPTH_TO_LINES, type ErrorAnalysisConfig } from '../config/errorAnalysisConfig.js';
import { normalizeErrorMessage } from '../utils/errorMessageNormalizer.js';
import { analyzeSuspiciousActivity, type SuspiciousFinding } from './suspiciousActivityDetector.js';

function isLogSourcePlugin(plugin: unknown): plugin is LogSourcePlugin {
    return (
        typeof (plugin as LogSourcePlugin).scanLogFiles === 'function' &&
        typeof (plugin as LogSourcePlugin).parseLogLine === 'function' &&
        typeof (plugin as LogSourcePlugin).getDefaultBasePath === 'function' &&
        typeof (plugin as LogSourcePlugin).getDefaultFilePatterns === 'function'
    );
}

function getEffectiveBasePath(pluginId: string, plugin: LogSourcePlugin): string {
    const pluginConfig = PluginConfigRepository.findByPluginId(pluginId);
    const configured = pluginConfig?.settings?.basePath;
    if (configured && typeof configured === 'string' && configured.trim()) {
        return configured.trim();
    }
    return plugin.getDefaultBasePath();
}

/**
 * Result of line-level detection: level and source (tag [error]/[warn] or HTTP status band).
 */
export type LineLevelSource = 'tag' | '4xx' | '5xx' | '3xx';

/**
 * Plugins whose log lines can contain genuine HTTP status codes (access/error logs).
 * Other plugins (host-system: syslog, cloud-init, custom scripts...) commonly contain
 * unrelated 3-digit numbers (byte counts, ids, ports) that must not be misread as 3xx/4xx/5xx.
 */
const HTTP_STATUS_CODE_PLUGIN_IDS = new Set(['apache', 'nginx', 'npm']);

function pluginHasHttpStatusCodes(pluginId: string): boolean {
    return HTTP_STATUS_CODE_PLUGIN_IDS.has(pluginId);
}

/**
 * Fast level detection on a raw log line with breakdown (tag vs status code).
 * Used to produce per-file counts for badges: 4xx/5xx (Apache) and error/warn tags (NPM/Nginx).
 * `allowStatusCodes` must be false for plugins whose logs are not HTTP access/error logs,
 * to avoid misreading arbitrary 3-digit numbers as HTTP status codes.
 */
function countLevelFromRawLineBreakdown(
    line: string,
    allowStatusCodes: boolean
): { level: 'error' | 'warn'; source: LineLevelSource } | null {
    const lower = line.trim();
    if (!lower) return null;
    // journald JSON: the priority tells the level, a word of the message does not
    const priority = lower.startsWith('{') ? /"PRIORITY":"?([0-7])"?[,}]/.exec(lower) : null;
    if (priority) {
        if (Number(priority[1]) <= 3) return { level: 'error', source: 'tag' };
        return priority[1] === '4' ? { level: 'warn', source: 'tag' } : null;
    }
    // Apache/Nginx/NPM style: [error], [warn]
    if (/\s\[(?:error|err|crit|critical|alert|emerg|emergency)\]\s/i.test(lower)) return { level: 'error', source: 'tag' };
    if (/\s\[(?:warn|warning)\]\s/i.test(lower)) return { level: 'warn', source: 'tag' };
    // System logs (syslog, journald, auth): level=error, "error:", "ERR", etc.
    if (/\b(?:error|err|crit|critical|alert|emerg|emergency)\b/i.test(lower)) return { level: 'error', source: 'tag' };
    if (/\b(?:warn|warning)\b/i.test(lower)) return { level: 'warn', source: 'tag' };
    // HTTP status codes (access/error logs) — only meaningful for HTTP-serving plugins.
    if (allowStatusCodes) {
        const statusMatch = lower.match(/\s(5\d{2}|4\d{2}|3\d{2})(?:\s|"|$)/);
        if (statusMatch) {
            const code = statusMatch[1];
            if (code.startsWith('5')) return { level: 'error', source: '5xx' };
            if (code.startsWith('4')) return { level: 'error', source: '4xx' };
            if (code.startsWith('3')) return { level: 'warn', source: '3xx' };
        }
    }
    return null;
}

type ErrorBucketCounts = { '4xx': number; '5xx': number; '3xx': number; errorTag: number; warnTag: number };

/** Aggregate error/warn line counts per bucket (status bands + tag levels). */
function countErrorsByBucket(logLines: Array<{ line: string }>, allowStatusCodes: boolean): ErrorBucketCounts {
    const counts: ErrorBucketCounts = { '4xx': 0, '5xx': 0, '3xx': 0, errorTag: 0, warnTag: 0 };
    for (const logLine of logLines) {
        const r = countLevelFromRawLineBreakdown(logLine.line, allowStatusCodes);
        if (!r) continue;
        if (r.source === '4xx' || r.source === '5xx' || r.source === '3xx') {
            counts[r.source]++;
        } else if (r.level === 'error') {
            counts.errorTag++;
        } else if (r.level === 'warn') {
            counts.warnTag++;
        }
    }
    return counts;
}

export interface UniqueErrorSample {
    message: string;
    level: string;
    count: number;
}

export interface ErrorFileSummary {
    /** Sent by another machine: its name. `filePath` is then a reference (see remoteLogStore.ts) */
    machine?: string;
    pluginId: string;
    filePath: string;
    fileName: string;
    logType: string;
    /** File size in bytes (from scan) */
    fileSizeBytes?: number;
    errorCount: number;
    /** Counts for badges: HTTP 4xx/5xx (Apache, access logs) and [error]/[warn] tags (NPM, Nginx). */
    count4xx?: number;
    count5xx?: number;
    count3xx?: number;
    countErrorTag?: number;
    countWarnTag?: number;
    uniqueErrorsBySeverity: {
        error: UniqueErrorSample[];
        warn: UniqueErrorSample[];
        info: UniqueErrorSample[];
        debug: UniqueErrorSample[];
    };
    topErrors: UniqueErrorSample[];
    /** 403/401, injection-pattern, and bruteforce findings (access log plugins only, when securityCheckEnabled). */
    suspiciousFindings?: SuspiciousFinding[];
    /** Set when a single-file analysis kept only the newest lines (their number). */
    analyzedLastLines?: number;
}

type SeverityBucket = 'error' | 'warn' | 'info' | 'debug';

interface AggregatedError {
    level: SeverityBucket;
    sampleMessage: string;
    count: number;
}

/** Normalize a raw parser/regex level string (error, err, crit, warning, notice...) into one of the 4 display buckets. */
function normalizeLevelBucket(rawLevel: string | undefined): SeverityBucket {
    const l = (rawLevel || '').toLowerCase();
    if (['error', 'err', 'crit', 'critical', 'alert', 'emerg', 'emergency'].includes(l)) return 'error';
    if (['warn', 'warning'].includes(l)) return 'warn';
    if (l === 'debug') return 'debug';
    return 'info';
}

/**
 * Extract a clean (message, level) pair for a line already flagged as error/warn
 * by countLevelFromRawLineBreakdown. Prefers the plugin's structured parser
 * (clean message, precise level); falls back to the raw line + raw level when
 * the plugin cannot parse it.
 */
function extractMessageAndLevel(
    line: string,
    rawLevel: 'error' | 'warn',
    plugin: LogSourcePlugin,
    logType: string
): { message: string; level: SeverityBucket } {
    try {
        const parsed = plugin.parseLogLine(line, logType);
        if (parsed?.message?.trim()) {
            return {
                message: parsed.message.trim().slice(0, 500),
                level: parsed.level ? normalizeLevelBucket(parsed.level) : rawLevel
            };
        }
    } catch {
        // Fall through to raw-line fallback below.
    }
    return { message: line.trim().slice(0, 500), level: rawLevel };
}

/**
 * Deduplicate error/warn lines by normalized fingerprint (see errorMessageNormalizer.ts)
 * and produce the per-severity + global top-N breakdown for the dashboard detail view.
 * Only lines already classified as error/warn by countLevelFromRawLineBreakdown are
 * considered, so this never diverges from the Phase 1 badge counts (count4xx, countErrorTag...).
 */
function aggregateUniqueErrors(
    logLines: Array<{ line: string }>,
    plugin: LogSourcePlugin,
    logType: string,
    maxPerSeverity: number,
    maxTop: number,
    allowStatusCodes: boolean
): { uniqueErrorsBySeverity: ErrorFileSummary['uniqueErrorsBySeverity']; topErrors: UniqueErrorSample[] } {
    const bySeverity: Record<SeverityBucket, Map<string, AggregatedError>> = {
        error: new Map(),
        warn: new Map(),
        info: new Map(),
        debug: new Map()
    };
    const global = new Map<string, AggregatedError>();

    for (const logLine of logLines) {
        const raw = countLevelFromRawLineBreakdown(logLine.line, allowStatusCodes);
        if (!raw) continue;

        const { message, level } = extractMessageAndLevel(logLine.line, raw.level, plugin, logType);
        const key = normalizeErrorMessage(message);
        if (!key) continue;

        const existing = bySeverity[level].get(key);
        if (existing) {
            existing.count++;
        } else {
            bySeverity[level].set(key, { level, sampleMessage: message, count: 1 });
        }

        const globalExisting = global.get(key);
        if (globalExisting) {
            globalExisting.count++;
        } else {
            global.set(key, { level, sampleMessage: message, count: 1 });
        }
    }

    const toSamples = (map: Map<string, AggregatedError>, limit: number): UniqueErrorSample[] =>
        [...map.values()]
            .sort((a, b) => b.count - a.count)
            .slice(0, limit)
            .map((e) => ({ message: e.sampleMessage, level: e.level, count: e.count }));

    return {
        uniqueErrorsBySeverity: {
            error: toSamples(bySeverity.error, maxPerSeverity),
            warn: toSamples(bySeverity.warn, maxPerSeverity),
            info: toSamples(bySeverity.info, maxPerSeverity),
            debug: toSamples(bySeverity.debug, maxPerSeverity)
        },
        topErrors: toSamples(global, maxTop)
    };
}

/** Reported when a file could not be read or parsed (I/O or parse error), distinct from errors found inside the log. */
export interface AnalysisErrorEntry {
    pluginId: string;
    filePath: string;
    fileName: string;
    errorMessage: string;
}

/** File skipped because it exceeds maxFileSizeBytes (too large for batch analysis). */
export interface SkippedLargeFile {
    machine?: string;
    pluginId: string;
    filePath: string;
    fileName: string;
    sizeBytes: number;
}

export interface ErrorSummaryResult {
    files: ErrorFileSummary[];
    /** Files that failed to read or parse (separate from errors detected in log content). */
    analysisErrors: AnalysisErrorEntry[];
    /** Files excluded because too large (user can analyze individually). */
    skippedLargeFiles?: SkippedLargeFile[];
}

/**
 * Check if a log file is an error log (not access).
 * Covers type=error and path patterns: error*.log, *_error.log, *error*.log.
 */
function isErrorLogFile(file: { path: string; type: string }): boolean {
    const typeLower = file.type.toLowerCase();
    const pathLower = file.path.toLowerCase();
    if (typeLower === 'error') return true;
    if (!pathLower.includes('.log')) return false;
    if (pathLower.includes('error') || pathLower.includes('_error')) return true;
    return false;
}

/**
 * Check if a log file is an access log (HTTP request logs with status codes).
 * Used for Apache, Nginx, NPM: we include access logs to count 3xx/4xx/5xx status codes.
 */
function isAccessLogFile(file: { path: string; type: string }): boolean {
    const typeLower = file.type.toLowerCase();
    const pathLower = file.path.toLowerCase();
    if (typeLower === 'access') return true;
    if (!pathLower.includes('.log')) return false;
    if (pathLower.includes('access') || pathLower.includes('_access')) return true;
    return false;
}

/** Plugins for which we also scan access logs (to count 4xx/5xx/3xx in addition to error logs). */
const PLUGINS_WITH_ACCESS_LOGS = ['apache', 'nginx', 'npm'];

/** Format file size for progress messages (e.g. "1.2 MB"). */
function formatFileSize(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${bytes} B`;
}

/** Exclude compressed/archive paths (.gz, .tar.gz, .tgz) and rotated logs (.log.1, .log.2, …) from error summary scan. */
function isCompressedOrArchivePath(path: string): boolean {
    const lower = path.toLowerCase();
    if (lower.endsWith('.gz') || lower.endsWith('.tgz')) return true;
    if (/\.log\.\d+$/.test(lower)) return true;
    return false;
}

/** In-memory cache for error summary to avoid heavy work on every dashboard load */
const ERROR_SUMMARY_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes; "Rescan" invalidates it
let errorSummaryCache: { result: ErrorSummaryResult; timestamp: number } | null = null;
/** Scan running now, shared by every request that arrives before it ends */
let errorSummaryRun: Promise<ErrorSummaryResult> | null = null;

/** Progress messages for live UI (last N entries) */
const PROGRESS_MAX = 15;
const errorSummaryProgress: { message: string; pluginId?: string; filePath?: string }[] = [];

function pushProgress(message: string, detail?: { pluginId?: string; filePath?: string }): void {
    errorSummaryProgress.push({ message, ...detail });
    if (errorSummaryProgress.length > PROGRESS_MAX) {
        errorSummaryProgress.shift();
    }
}

/**
 * Get current progress messages for error summary (for polling from frontend).
 */
export function getErrorSummaryProgress(): { message: string; pluginId?: string; filePath?: string }[] {
    return [...errorSummaryProgress];
}

/**
 * Clear progress (call before starting a new computation).
 */
export function clearErrorSummaryProgress(): void {
    errorSummaryProgress.length = 0;
}

/**
 * Invalidate the error summary cache (e.g. after analysis config is updated).
 */
export function invalidateErrorSummaryCache(): void {
    errorSummaryCache = null;
    errorSummaryRun = null; // a scan still running used the old settings: its result is not kept
}

/** A refresh asked by a user reuses a result younger than this */
const MIN_REFRESH_INTERVAL_MS = 15_000;

/** Refresh button: forget the cached result unless it is very recent. Returns false when it is kept. */
export function refreshErrorSummary(): boolean {
    if (errorSummaryCache && Date.now() - errorSummaryCache.timestamp < MIN_REFRESH_INTERVAL_MS) return false;
    errorSummaryCache = null;
    return true;
}

export type ErrorSummaryProgressCallback = (message: string, detail?: { pluginId?: string; filePath?: string }) => void;

/**
 * Build error summary for dashboard. Uses in-memory cache (TTL 5 min) to avoid re-scanning on every request.
 * Returns result and cache metadata so the UI can show "Résultat en cache (il y a X s)" when applicable.
 */
export async function getErrorSummaryWithMeta(): Promise<{
    result: ErrorSummaryResult;
    fromCache: boolean;
    cacheAgeMs: number;
}> {
    const now = Date.now();
    if (errorSummaryCache && (now - errorSummaryCache.timestamp) < ERROR_SUMMARY_CACHE_TTL_MS) {
        return {
            result: errorSummaryCache.result,
            fromCache: true,
            cacheAgeMs: now - errorSummaryCache.timestamp
        };
    }
    errorSummaryRun ??= startErrorSummaryRun();
    return { result: await errorSummaryRun, fromCache: false, cacheAgeMs: 0 };
}

function startErrorSummaryRun(): Promise<ErrorSummaryResult> {
    clearErrorSummaryProgress();
    const run: Promise<ErrorSummaryResult> = computeErrorSummary(pushProgress)
        .then((result) => {
            if (errorSummaryRun === run) errorSummaryCache = { result, timestamp: Date.now() };
            return result;
        })
        .finally(() => { if (errorSummaryRun === run) errorSummaryRun = null; });
    return run;
}

/** Legacy: get result only (no cache metadata). */
export async function getErrorSummary(onProgress?: ErrorSummaryProgressCallback): Promise<ErrorSummaryResult> {
    const { result } = await getErrorSummaryWithMeta();
    return result;
}

const PARALLEL_FILE_LIMIT = 6;
/** Very long lines must not fill the memory: size read at most in each of these files, and in analyzeSingleFile */
const SUMMARY_MAX_BYTES = 16 * 1024 * 1024;
const ANALYZE_FILE_MAX_BYTES = 64 * 1024 * 1024;

interface ScannedFile {
    path: string;
    type: string;
    size: number;
    /** Where it is on its machine: its name tells what the log is */
    originPath: string;
    machine?: string;
}

async function listLocalFiles(pluginId: string, plugin: LogSourcePlugin): Promise<ScannedFile[]> {
    try {
        const files = await plugin.scanLogFiles(getEffectiveBasePath(pluginId, plugin), plugin.getDefaultFilePatterns());
        return files.map(({ path, type, size }) => ({ path, type, size, originPath: path }));
    } catch (e) {
        logger.warn('ErrorSummaryService', `Plugin ${pluginId} scan failed: ${e}`);
        return [];
    }
}

/** The logs of this machine, then those of each other one: the limit of files applies to each. */
async function listFilesByMachine(pluginId: string, plugin: LogSourcePlugin): Promise<ScannedFile[][]> {
    const remote = remoteLogStore.listMachines().map((machine) => {
        try {
            return remoteLogStore.listCurrentFiles(machine.id, pluginId).map(({ path, type, size, originPath }) => ({ path, type, size, originPath, machine: machine.name }));
        } catch (error) {
            logger.warn('ErrorSummaryService', `Logs of machine ${machine.id} not listed: ${error}`);
            return [];
        }
    });
    return [await listLocalFiles(pluginId, plugin), ...remote];
}

async function processOneFile(
    file: ScannedFile,
    pluginId: string,
    plugin: LogSourcePlugin,
    linesPerFile: number,
    readCompressed: boolean,
    config: ErrorAnalysisConfig,
    onProgress?: ErrorSummaryProgressCallback
): Promise<{ summary: ErrorFileSummary | null; error: AnalysisErrorEntry | null }> {
    const fileName = file.path.split('/').pop() ?? file.path;
    onProgress?.(file.size > 0 ? `Lecture: ${fileName} (${formatFileSize(file.size)})` : `Lecture: ${fileName}`, { pluginId, filePath: file.path });
    try {
        const located = locateListedLog(pluginId, file.path);
        if (!located) throw new LogPathDeniedError();
        const logLines = await logReaderService.readLastLines(located.path, linesPerFile, {
            maxBytes: SUMMARY_MAX_BYTES,
            encoding: 'utf8',
            readCompressed,
            isAllowedPath: located.isAllowedPath
        });

        if (logLines.length === 0) {
            onProgress?.(`Ignoré (vide): ${fileName}`, { pluginId, filePath: file.path });
            return { summary: null, error: null };
        }

        onProgress?.(`Comptage: ${fileName} (${logLines.length} lignes)`, { pluginId, filePath: file.path });

        const allowStatusCodes = pluginHasHttpStatusCodes(pluginId);
        const counts = countErrorsByBucket(logLines, allowStatusCodes);
        const { '4xx': count4xx, '5xx': count5xx, '3xx': count3xx, errorTag: countErrorTag, warnTag: countWarnTag } = counts;
        const errorCount = count4xx + count5xx + count3xx + countErrorTag + countWarnTag;

        // Suspicious activity can appear on lines with no error/warn status (e.g. a 200 response
        // carrying an XSS payload in the URL), so this pass must run even when errorCount is 0.
        const suspiciousFindings =
            allowStatusCodes && config.securityCheckEnabled
                ? analyzeSuspiciousActivity(logLines, plugin, file.type, config)
                : [];

        if (errorCount === 0 && suspiciousFindings.length === 0) {
            onProgress?.(`Ignoré (0 erreur): ${fileName}`, { pluginId, filePath: file.path });
            return { summary: null, error: null };
        }

        const { uniqueErrorsBySeverity, topErrors } = aggregateUniqueErrors(
            logLines,
            plugin,
            file.type,
            config.maxUniqueMessagesPerSeverity,
            config.maxTopErrors,
            allowStatusCodes
        );

        const summary: ErrorFileSummary = {
            machine: file.machine,
            pluginId,
            filePath: file.path,
            fileName,
            logType: file.type,
            fileSizeBytes: file.size,
            errorCount,
            count4xx: count4xx || undefined,
            count5xx: count5xx || undefined,
            count3xx: count3xx || undefined,
            countErrorTag: countErrorTag || undefined,
            countWarnTag: countWarnTag || undefined,
            uniqueErrorsBySeverity,
            topErrors,
            suspiciousFindings: suspiciousFindings.length > 0 ? suspiciousFindings : undefined
        };
        onProgress?.(`Lu et validé: ${fileName} (${formatFileSize(file.size)}, ${errorCount} erreurs)`, { pluginId, filePath: file.path });
        return { summary, error: null };
    } catch (e) {
        const errMsg = e instanceof Error ? e.message : String(e);
        logger.warn('ErrorSummaryService', `Error processing ${file.path}: ${errMsg}`);
        onProgress?.(`Erreur lecture/analyse: ${fileName}`, { pluginId, filePath: file.path });
        return {
            summary: null,
            error: {
                pluginId,
                filePath: file.path,
                fileName: file.path.split('/').pop() ?? file.path,
                errorMessage: errMsg
            }
        };
    }
}

function errorCandidates(pluginId: string, files: ScannedFile[]): ScannedFile[] {
    return files
        .filter((f) =>
            isErrorLogFile(f) ||
            (PLUGINS_WITH_ACCESS_LOGS.includes(pluginId) && isAccessLogFile(f)) ||
            (pluginId === 'host-system') // Include all system logs for error/warn tag search (see AUDIT_ERROR_SUMMARY_HOST_SYSTEM.md)
        )
        .filter((f) => !isCompressedOrArchivePath(f.originPath)); // Skip .gz, .tar.gz, .tgz (slow, not analyzed)
}

async function computeErrorSummary(onProgress?: ErrorSummaryProgressCallback): Promise<ErrorSummaryResult> {
    const config = getErrorAnalysisConfig();
    const linesPerFile = DEPTH_TO_LINES[config.securityCheckDepth];
    const files: ErrorFileSummary[] = [];
    const analysisErrors: AnalysisErrorEntry[] = [];
    const skippedLargeFiles: SkippedLargeFile[] = [];

    for (const pluginId of config.enabledPlugins) {
        const plugin = pluginManager.getPlugin(pluginId);
        if (!plugin || !isLogSourcePlugin(plugin)) continue;

        const pluginConfig = PluginConfigRepository.findByPluginId(pluginId);
        if (!pluginConfig?.enabled) continue;

        onProgress?.(`Plugin: ${pluginId}`, { pluginId });

        const candidates = (await listFilesByMachine(pluginId, plugin)).map((ofMachine) => errorCandidates(pluginId, ofMachine));
        const skippedLarge = candidates.flat().filter((f) => f.size > config.maxFileSizeBytes);
        const errorFiles = candidates.flatMap((ofMachine) => ofMachine
            .filter((f) => f.size <= config.maxFileSizeBytes)
            .sort((a, b) => (isErrorLogFile(a) ? 0 : 1) - (isErrorLogFile(b) ? 0 : 1)) // Prefer error logs over access when trimming
            .slice(0, config.maxFilesPerPlugin));

        for (const f of skippedLarge) {
            skippedLargeFiles.push({
                machine: f.machine,
                pluginId,
                filePath: f.path,
                fileName: f.path.split('/').pop() ?? f.path,
                sizeBytes: f.size
            });
        }
        if (skippedLarge.length > 0) {
            const msg = `Ignorés (trop volumineux): ${skippedLarge.length} fichier(s) pour ${pluginId}`;
            logger.info('ErrorSummaryService', msg);
            onProgress?.(msg, { pluginId });
        }

        for (const file of errorFiles) {
            if (file.size === 0) continue;
            const plannedName = file.path.split('/').pop() ?? file.path;
            onProgress?.(`À analyser: ${plannedName} (${formatFileSize(file.size)})`, { pluginId, filePath: file.path });
        }

        const readCompressed = (pluginConfig.settings?.readCompressed as boolean) ?? false;

        // Process files in parallel (batches of PARALLEL_FILE_LIMIT)
        for (let i = 0; i < errorFiles.length; i += PARALLEL_FILE_LIMIT) {
            const batch = errorFiles.slice(i, i + PARALLEL_FILE_LIMIT);
            const results = await Promise.all(
                batch.map((file) => processOneFile(file, pluginId, plugin, linesPerFile, readCompressed, config, onProgress))
            );
            for (const { summary, error } of results) {
                if (summary) files.push(summary);
                if (error) analysisErrors.push(error);
            }
        }
    }

    files.sort((a, b) => b.errorCount - a.errorCount);
    return { files, analysisErrors, skippedLargeFiles };
}

/** Lines analyzed at most by analyzeSingleFile: the newest ones, so memory stays bounded. */
export const ANALYZE_FILE_MAX_LINES = 200_000;

type SingleFileResult = { summary: ErrorFileSummary | null; error: string | null };
/** Same file asked again while it runs: share the running analysis. */
const singleFileInFlight = new Map<string, Promise<SingleFileResult>>();
/** One analysis at a time across all files (each holds up to ANALYZE_FILE_MAX_LINES lines). */
let singleFileQueue: Promise<unknown> = Promise.resolve();

/**
 * Analyze one large file excluded from the batch: its last ANALYZE_FILE_MAX_LINES lines, read
 * backwards in chunks. Requests run one at a time; a request for a file already being analyzed
 * gets the same result.
 */
export function analyzeSingleFile(pluginId: string, filePath: string, readCompressed: boolean): Promise<SingleFileResult> {
    const key = `${pluginId}\0${filePath}`;
    const running = singleFileInFlight.get(key);
    if (running !== undefined) return running;
    const task = singleFileQueue.then(() => analyzeSingleFileNow(pluginId, filePath, readCompressed));
    singleFileQueue = task.catch(() => undefined);
    const shared = task.finally(() => singleFileInFlight.delete(key));
    singleFileInFlight.set(key, shared);
    return shared;
}

async function analyzeSingleFileNow(
    pluginId: string,
    filePath: string,
    readCompressed: boolean
): Promise<SingleFileResult> {
    const fileName = filePath.split('/').pop() ?? filePath;
    const logType = 'error';

    try {
        const located = locateListedLog(pluginId, filePath);
        if (!located) return { summary: null, error: new LogPathDeniedError().message };
        const fileInfo = await logReaderService.getFileInfo(located.path);
        if (!fileInfo.exists || !fileInfo.readable) {
            return { summary: null, error: 'File not found or not readable' };
        }
        const fileSize = fileInfo.size;

        const lines = await logReaderService.readLastLines(located.path, ANALYZE_FILE_MAX_LINES, {
            maxBytes: ANALYZE_FILE_MAX_BYTES,
            encoding: 'utf8',
            readCompressed,
            isAllowedPath: located.isAllowedPath
        });

        const allowStatusCodes = pluginHasHttpStatusCodes(pluginId);
        const counts = countErrorsByBucket(lines, allowStatusCodes);
        const { '4xx': count4xx, '5xx': count5xx, '3xx': count3xx, errorTag: countErrorTag, warnTag: countWarnTag } = counts;
        const errorCount = count4xx + count5xx + count3xx + countErrorTag + countWarnTag;

        const plugin = pluginManager.getPlugin(pluginId);
        const config = getErrorAnalysisConfig();
        const uniqueDetail = isLogSourcePlugin(plugin)
            ? aggregateUniqueErrors(lines, plugin, logType, config.maxUniqueMessagesPerSeverity, config.maxTopErrors, allowStatusCodes)
            : { uniqueErrorsBySeverity: { error: [], warn: [], info: [], debug: [] }, topErrors: [] };
        const suspiciousFindings =
            isLogSourcePlugin(plugin) && allowStatusCodes && config.securityCheckEnabled
                ? analyzeSuspiciousActivity(lines, plugin, logType, config)
                : [];

        const summary: ErrorFileSummary = {
            pluginId,
            filePath,
            fileName,
            logType,
            fileSizeBytes: fileSize,
            errorCount,
            count4xx: count4xx || undefined,
            count5xx: count5xx || undefined,
            count3xx: count3xx || undefined,
            countErrorTag: countErrorTag || undefined,
            countWarnTag: countWarnTag || undefined,
            uniqueErrorsBySeverity: uniqueDetail.uniqueErrorsBySeverity,
            topErrors: uniqueDetail.topErrors,
            suspiciousFindings: suspiciousFindings.length > 0 ? suspiciousFindings : undefined,
            analyzedLastLines: lines.length >= ANALYZE_FILE_MAX_LINES ? lines.length : undefined
        };
        return { summary, error: null };
    } catch (e) {
        const errMsg = e instanceof Error ? e.message : String(e);
        logger.warn('ErrorSummaryService', `analyzeSingleFile ${filePath}: ${errMsg}`);
        return { summary: null, error: errMsg };
    }
}
