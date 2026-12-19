/**
 * Log Search Service
 *
 * Searches across all active log files from enabled plugins.
 * Used by the dashboard "Recherche" card for global log search.
 */

import { pluginManager } from './pluginManager.js';
import { logReaderService } from './logReaderService.js';
import { locateListedLog } from './logPathGuard.js';
import { LOCAL_MACHINE_ID, remoteLogStore, type Machine } from './remoteLogStore.js';
import { PluginConfigRepository } from '../database/models/PluginConfig.js';
import { logger } from '../utils/logger.js';
import { compileSafeRegex } from '../utils/safeRegex.js';
import { RegexMatcher, RegexTimeoutError } from '../utils/regexWorker.js';
import type { LogSourcePlugin } from '../plugins/base/LogSourcePluginInterface.js';
import * as path from 'node:path';
import * as fsSync from 'node:fs';

// KEEP IN SYNC with src/components/widgets/DashboardSearchCard.tsx (LOG_SOURCE_PLUGIN_IDS)
const LOG_SOURCE_PLUGINS = ['host-system', 'apache', 'npm', 'nginx'] as const;

/** Detect if running in Docker (same logic as BasePlugin). */
function isDocker(): boolean {
    try {
        if (fsSync.readFileSync('/proc/self/cgroup', 'utf8').includes('docker')) return true;
    } catch { /* ignore */ }
    return process.env.DOCKER === 'true' || process.env.DOCKER_CONTAINER === 'true' || false;
}

/** Resolve host path to container path when running in Docker (same logic as BasePlugin). */
function resolvePathForRead(filePath: string): string {
    if (!isDocker()) return filePath;
    const HOST_ROOT = process.env.HOST_ROOT_PATH || '/host';
    const DOCKER_LOGS = '/host/logs';
    const VAR_LOG = '/var/log';
    if (filePath.startsWith(VAR_LOG)) {
        if (fsSync.existsSync(DOCKER_LOGS)) return filePath.replace(VAR_LOG, DOCKER_LOGS);
        return filePath.replace(VAR_LOG, `${HOST_ROOT}/var/log`);
    }
    if (!filePath.startsWith('/host') && filePath.startsWith('/')) {
        return `${HOST_ROOT}${filePath}`;
    }
    return filePath;
}

function isLogSourcePlugin(plugin: unknown): plugin is LogSourcePlugin {
    return (
        typeof (plugin as LogSourcePlugin).scanLogFiles === 'function' &&
        typeof (plugin as LogSourcePlugin).getDefaultBasePath === 'function' &&
        typeof (plugin as LogSourcePlugin).getDefaultFilePatterns === 'function'
    );
}

type PluginConfig = { settings?: Record<string, unknown>; enabled?: boolean } | null;

function getEffectiveBasePath(plugin: LogSourcePlugin, config: PluginConfig): string {
    const configured = config?.settings?.basePath;
    if (configured && typeof configured === 'string' && configured.trim()) {
        return configured.trim();
    }
    return plugin.getDefaultBasePath();
}

function isCompressedFile(filePath: string): boolean {
    return /\.(gz|bz2|xz)$/i.test(filePath);
}

/**
 * Get declared log file paths for host-system from config (systemBaseFiles, autoDetectedFiles, customFiles).
 * Same paths as used in Log Viewer. Returns empty if no config or no enabled files.
 */
function getHostSystemDeclaredFiles(config: { settings?: Record<string, unknown> } | null): Array<{ path: string; type: string }> {
    if (!config?.settings || typeof config.settings !== 'object') return [];
    const s = config.settings as Record<string, unknown>;
    const result: Array<{ path: string; type: string }> = [];
    const collect = (arr: unknown) => {
        if (!Array.isArray(arr)) return;
        for (const item of arr) {
            if (item && typeof item === 'object' && 'path' in item && typeof (item as { path: unknown }).path === 'string' && (item as { enabled?: boolean }).enabled) {
                const type = (item as { type?: string }).type ?? 'custom';
                result.push({ path: (item as { path: string }).path, type });
            }
        }
    };
    collect(s.systemBaseFiles);
    collect(s.autoDetectedFiles);
    collect(s.customFiles);
    collect(s.logFiles);
    return result;
}

export interface LogSearchMatch {
    pluginId: string;
    filePath: string;
    fileName: string;
    logType: string;
    lineNumber: number;
    content: string;
    /** Domain/vhost extracted from parsed line, when the plugin exposes one (apache vhost, npm host). */
    domain?: string;
    /** Machine that sent this log; absent for a log of the machine LogviewR runs on. */
    machine?: Machine;
}

export interface LogSearchOptions {
    query: string;
    pluginIds?: string[];
    /** Only the logs of this machine (LOCAL_MACHINE_ID: the one LogviewR runs on). Default: all. */
    machineId?: string;
    caseSensitive?: boolean;
    useRegex?: boolean;
    /** When false (default), exclude .gz/.bz2/.xz files from search. When true, include them if plugin allows. */
    includeCompressed?: boolean;
    maxResults?: number;
    maxLinesPerFile?: number;
}

export interface LogSearchMatchCount {
    pluginId: string;
    filePath: string;
    fileName: string;
    count: number;
}

export interface LogSearchResult {
    matches: LogSearchMatch[];
    totalMatches: number;
    filesSearched: number;
    filesWithMatches: number;
    matchCountPerFile: LogSearchMatchCount[];
    matchesByPlugin: Record<string, LogSearchMatch[]>;
    pluginsSearched: string[];
    /** True when the regex was too slow: the search was stopped and returns no match. */
    regexTimedOut?: boolean;
    /** True when too many regex searches already run: nothing was searched, retry later. */
    regexBusy?: boolean;
}

function emptyResult(): LogSearchResult {
    return {
        matches: [],
        totalMatches: 0,
        filesSearched: 0,
        filesWithMatches: 0,
        matchCountPerFile: [],
        matchesByPlugin: {},
        pluginsSearched: []
    };
}

/** Tests a batch of lines; resolves with one boolean per line. */
type MatchFn = (lines: string[]) => Promise<boolean[]>;

interface LineMatcher {
    matchLines: MatchFn;
    close: () => void;
}

interface PluginSearchResult {
    matches: LogSearchMatch[];
    filesSearched: number;
    matchCountByFile: Map<string, number>;
}

const MAX_FILES_PER_PLUGIN = 50;
export const SEARCH_REGEX_LIMITS = { maxLength: 200, maxUnboundedQuantifiers: 3 } as const;

/** Returns null when a regex search cannot start now (too many regex workers running). */
function buildLineMatcher(query: string, caseSensitive: boolean, useRegex: boolean): LineMatcher | null {
    if (useRegex) {
        const flags = caseSensitive ? '' : 'i';
        try {
            // Static checks reject obvious bad patterns early (short, few unbounded quantifiers);
            // they cannot catch every super-linear one, so matching runs in a worker under a
            // time budget (see regexWorker.ts) and never blocks the event loop.
            compileSafeRegex(query, flags, SEARCH_REGEX_LIMITS);
            if (!RegexMatcher.canStart()) return null;
            const matcher = new RegexMatcher(query, flags);
            return { matchLines: (lines) => matcher.match(lines), close: () => matcher.close() };
        } catch (err) {
            logger.warn('LogSearch', 'Invalid regex pattern, falling back to literal search:', err);
        }
    }
    const needle = caseSensitive ? query : query.toLowerCase();
    const test = caseSensitive
        ? (line: string) => line.includes(needle)
        : (line: string) => line.toLowerCase().includes(needle);
    return { matchLines: async (lines) => lines.map(test), close: () => { /* nothing to release */ } };
}

const PLUGINS_WITH_DOMAIN = new Set(['apache', 'npm', 'nginx']);

function extractDomain(pluginId: string, plugin: LogSourcePlugin, line: string, logType: string): string | undefined {
    if (!PLUGINS_WITH_DOMAIN.has(pluginId)) return undefined;
    try {
        const parsed = plugin.parseLogLine(line, logType);
        const candidate = parsed?.vhost ?? parsed?.host;
        if (typeof candidate === 'string' && candidate && candidate !== '-') {
            return candidate;
        }
    } catch { /* parser may throw on malformed lines */ }
    return undefined;
}

async function resolveFilesForPlugin(
    pluginId: string,
    plugin: LogSourcePlugin,
    config: PluginConfig
): Promise<{ path: string; type: string }[]> {
    const basePath = getEffectiveBasePath(plugin, config);
    const patterns = plugin.getDefaultFilePatterns();

    if (pluginId !== 'host-system') {
        try {
            return await plugin.scanLogFiles(basePath, patterns);
        } catch (err) {
            logger.warn('LogSearch', `Failed to scan plugin ${pluginId}:`, err);
            return [];
        }
    }

    // host-system: merge declared paths with auto-scanned (dedup by path)
    const declared = getHostSystemDeclaredFiles(config).map((f) => ({
        path: resolvePathForRead(f.path),
        type: f.type
    }));
    const pathSet = new Set(declared.map((f) => f.path));
    try {
        const scanned = await plugin.scanLogFiles(basePath, patterns);
        for (const f of scanned) {
            if (!pathSet.has(f.path)) {
                declared.push(f);
                pathSet.add(f.path);
            }
        }
    } catch (err) {
        logger.warn('LogSearch', 'Failed to scan host-system:', err);
    }
    return declared;
}

interface SearchFile {
    path: string;
    type: string;
    /** Machine that sent this log; absent for a local one */
    machine?: Machine;
}

/** Logs of each other machine for a plugin, with the same cap per machine as the local ones. */
function remoteFilesForPlugin(pluginId: string, machineId: string | undefined): SearchFile[] {
    return remoteLogStore.listMachines()
        .filter((machine) => machineId === undefined || machine.id === machineId)
        .flatMap((machine) => remoteLogStore.listFiles(machine.id, pluginId)
            .slice(0, MAX_FILES_PER_PLUGIN)
            .map(({ path: ref, type }) => ({ path: ref, type, machine })));
}

interface SearchContext {
    machineId?: string;
    matchLines: MatchFn;
    maxResults: number;
    maxLinesPerFile: number;
    includeCompressed: boolean;
}

interface FileSearchAccumulator {
    matches: LogSearchMatch[];
    matchCountByFile: Map<string, number>;
}

async function searchOneFile(
    pluginId: string,
    plugin: LogSourcePlugin,
    file: SearchFile,
    readCompressed: boolean,
    ctx: SearchContext,
    acc: FileSearchAccumulator
): Promise<boolean> {
    const located = locateListedLog(pluginId, file.path);
    if (!located) return false;
    try {
        const lines = await logReaderService.readLastLines(located.path, ctx.maxLinesPerFile, {
            readCompressed: readCompressed && isCompressedFile(file.path),
            isAllowedPath: located.isAllowedPath
        });
        const hits = await ctx.matchLines(lines.map((l) => l.line));
        for (let i = 0; i < lines.length; i++) {
            if (acc.matches.length >= ctx.maxResults) break;
            if (!hits[i]) continue;
            const logLine = lines[i];
            const fileKey = `${pluginId}:${file.path}`;
            acc.matchCountByFile.set(fileKey, (acc.matchCountByFile.get(fileKey) ?? 0) + 1);
            acc.matches.push({
                pluginId,
                filePath: file.path,
                fileName: path.basename(file.path),
                logType: file.type,
                lineNumber: logLine.lineNumber,
                content: logLine.line,
                domain: extractDomain(pluginId, plugin, logLine.line, file.type),
                machine: file.machine
            });
        }
        return true;
    } catch (err) {
        if (err instanceof RegexTimeoutError) throw err;
        logger.debug('LogSearch', `Skip file ${file.path}:`, err);
        return false;
    }
}

async function searchLogSourcePlugin(
    pluginId: string,
    config: PluginConfig,
    ctx: SearchContext
): Promise<PluginSearchResult> {
    const plugin = pluginManager.getPlugin(pluginId);
    const empty: PluginSearchResult = { matches: [], filesSearched: 0, matchCountByFile: new Map() };
    if (!plugin || !isLogSourcePlugin(plugin)) return empty;

    const pluginReadCompressed = (config?.settings?.readCompressed as boolean) ?? false;
    const readCompressed = ctx.includeCompressed && pluginReadCompressed;

    const localFiles: SearchFile[] = ctx.machineId === undefined || ctx.machineId === LOCAL_MACHINE_ID
        ? await resolveFilesForPlugin(pluginId, plugin, config)
        : [];
    const files = localFiles
        .filter((f) => readCompressed || !isCompressedFile(f.path))
        .slice(0, MAX_FILES_PER_PLUGIN)
        .concat(remoteFilesForPlugin(pluginId, ctx.machineId));

    const acc: FileSearchAccumulator = { matches: [], matchCountByFile: new Map() };
    let filesSearched = 0;
    for (const file of files) {
        if (acc.matches.length >= ctx.maxResults) break;
        const searched = await searchOneFile(pluginId, plugin, file, readCompressed, ctx, acc);
        if (searched) filesSearched++;
    }
    return { matches: acc.matches, filesSearched, matchCountByFile: acc.matchCountByFile };
}

function resolveTargetPlugins(pluginIds: string[] | undefined): string[] {
    if (pluginIds && pluginIds.length > 0) {
        return pluginIds.filter((id) => LOG_SOURCE_PLUGINS.includes(id as typeof LOG_SOURCE_PLUGINS[number]));
    }
    return [...LOG_SOURCE_PLUGINS];
}

function buildMatchesByPlugin(matches: LogSearchMatch[]): Record<string, LogSearchMatch[]> {
    const out: Record<string, LogSearchMatch[]> = {};
    for (const m of matches) {
        if (!out[m.pluginId]) out[m.pluginId] = [];
        out[m.pluginId].push(m);
    }
    return out;
}

function buildMatchCountPerFile(matchCountByFile: Map<string, number>): LogSearchMatchCount[] {
    const out: LogSearchMatchCount[] = [];
    for (const [key, count] of matchCountByFile) {
        const sep = key.indexOf(':');
        const pid = sep >= 0 ? key.slice(0, sep) : key;
        const fp = sep >= 0 ? key.slice(sep + 1) : '';
        out.push({ pluginId: pid, filePath: fp, fileName: path.basename(fp), count });
    }
    return out;
}

/**
 * Search across all active log files from enabled plugins.
 * Plugins run in parallel; within each plugin, files are processed serially to cap peak memory.
 */
export async function searchAllLogs(options: LogSearchOptions): Promise<LogSearchResult> {
    const {
        query,
        pluginIds,
        machineId,
        caseSensitive = false,
        useRegex = false,
        includeCompressed = false,
        maxResults = 100,
        maxLinesPerFile = 5000
    } = options;

    if (!query || typeof query !== 'string' || query.trim().length === 0) {
        return emptyResult();
    }

    const trimmedQuery = query.trim();
    const explicitPluginFilter = Boolean(pluginIds && pluginIds.length > 0);
    const targetPlugins = resolveTargetPlugins(pluginIds);
    const matcher = buildLineMatcher(trimmedQuery, caseSensitive, useRegex);
    if (!matcher) return { ...emptyResult(), regexBusy: true };
    const ctx: SearchContext = {
        machineId,
        matchLines: matcher.matchLines,
        maxResults,
        maxLinesPerFile,
        includeCompressed
    };

    // Fetch each plugin config once; reused for enabled-check, basePath, readCompressed, and pluginsSearched.
    const configByPlugin = new Map<string, PluginConfig>();
    for (const id of targetPlugins) configByPlugin.set(id, PluginConfigRepository.findByPluginId(id));

    const active = targetPlugins.filter((id) =>
        explicitPluginFilter || (configByPlugin.get(id)?.enabled ?? false)
    );

    let perPluginResults: PluginSearchResult[];
    try {
        perPluginResults = await Promise.all(
            active.map((pluginId) => searchLogSourcePlugin(pluginId, configByPlugin.get(pluginId) ?? null, ctx))
        );
    } catch (err) {
        if (!(err instanceof RegexTimeoutError)) throw err;
        logger.warn('LogSearch', 'Regex search stopped: time budget exceeded');
        return { ...emptyResult(), regexTimedOut: true };
    } finally {
        matcher.close();
    }

    const mergedMatches: LogSearchMatch[] = [];
    const mergedCounts = new Map<string, number>();
    let filesSearched = 0;
    for (const r of perPluginResults) {
        filesSearched += r.filesSearched;
        for (const [k, v] of r.matchCountByFile) mergedCounts.set(k, (mergedCounts.get(k) ?? 0) + v);
        for (const m of r.matches) {
            if (mergedMatches.length >= maxResults) break;
            mergedMatches.push(m);
        }
    }

    return {
        matches: mergedMatches,
        totalMatches: mergedMatches.length,
        filesSearched,
        filesWithMatches: mergedCounts.size,
        matchCountPerFile: buildMatchCountPerFile(mergedCounts),
        matchesByPlugin: buildMatchesByPlugin(mergedMatches),
        pluginsSearched: active.filter((id) => configByPlugin.get(id)?.enabled)
    };
}
