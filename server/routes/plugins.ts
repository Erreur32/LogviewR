/**
 * Plugin management routes
 * 
 * Handles plugin configuration, enabling/disabling, and stats retrieval
 */

import { isReplacedPath } from '../services/listedFileTargets.js';
import { checkLogFileAccess, checkLogDirAccess, type LogFileAccess, type LogDirAccess } from '../services/logFileAccess.js';
import { resolveClientIp } from '../utils/clientIp.js';
import { Router } from 'express';
import expressRateLimit from 'express-rate-limit';
import * as fs from 'node:fs';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import { pluginManager } from '../services/pluginManager.js';
import { clearPluginStatsCache } from '../services/pluginStatsCache.js';
import { clearMachineServices } from '../services/machineServices.js';
import { checkServers, localServers, mainServerPath, serverFinder } from '../services/localServers.js';
import { LOCAL_MACHINE_ID, remoteLogStore } from '../services/remoteLogStore.js';
import { remoteNpmDomains } from '../services/remoteNpmDomains.js';
import { PluginConfigRepository } from '../database/models/PluginConfig.js';
import { loggingService } from '../services/loggingService.js';
import { asyncHandler, createError } from '../middleware/errorHandler.js';
import { requireAuth, requireAdmin, type AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { autoLog } from '../middleware/loggingMiddleware.js';
import { logger } from '../utils/logger.js';
import type { PluginConfig } from '../plugins/base/PluginInterface.js';
import { normalizeDomains, readProxyHostConfDir, type NpmProxyHost } from '../plugins/npm/npmProxyHostConf.js';

const router = Router();

// Shared rate limiter for NPM detection + domain-map routes (read-only filesystem probes).
// 30 req/min per IP is ample for the admin-panel flows and caps CodeQL "Missing rate limiting".
const npmRouteRateLimit = expressRateLimit({
    keyGenerator: (req) => resolveClientIp(req),
    windowMs: 60_000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { trustProxy: false },
});

// ─── NPM path helpers (shared by /npm/detect-db, /npm/detect-layout, /npm/domain-map) ───

const NPM_DB_FILE = 'database.sqlite';
/** Generated nginx configs, present whatever NPM's database is (SQLite, MySQL, MariaDB) */
const NPM_PROXY_HOST_DIR = path.join('nginx', 'proxy_host');

const HOST_ROOT_PATH = process.env.HOST_ROOT_PATH || '/host';

/**
 * Detect whether the server is running inside a Docker container.
 * Cached after first call — the answer is effectively static at runtime.
 */
let _isDockerCached: boolean | null = null;
function detectDocker(): boolean {
    if (_isDockerCached !== null) return _isDockerCached;
    let result = false;
    try { fs.accessSync('/.dockerenv'); result = true; } catch { /* noop */ }
    if (!result && (process.env.DOCKER === 'true' || process.env.DOCKER_CONTAINER === 'true')) {
        result = true;
    }
    if (!result) {
        try {
            const cgroup = fs.readFileSync('/proc/self/cgroup', 'utf8');
            if (cgroup.includes('docker') || cgroup.includes('containerd')) result = true;
        } catch { /* noop */ }
    }
    _isDockerCached = result;
    return result;
}

/**
 * Resolve a host path for Docker container access: prefixes absolute host paths
 * with HOST_ROOT_PATH so the container can read them via the mount.
 * In non-Docker mode, returns the path unchanged.
 */
function resolveHostPath(p: string): string {
    if (!detectDocker()) return p;
    if (p.startsWith(HOST_ROOT_PATH + '/') || p === HOST_ROOT_PATH) return p;
    if (p.startsWith('/')) return HOST_ROOT_PATH + p;
    return p;
}

/**
 * Canonicalize a user-supplied host path and verify it is contained within an
 * allowed base. Returns the canonical absolute path if contained, or null.
 *
 * Uses the exact pattern from the CodeQL js/path-injection "Good example":
 *   const resolved = path.resolve(ROOT_LITERAL, userInput);
 *   if (!resolved.startsWith(ROOT_LITERAL)) reject;
 *
 * Each allowed base is a hardcoded string literal — CodeQL's sanitizer
 * definition expects a literal first argument to `path.resolve`, not a
 * dynamic base computed from an env var or array map.
 */
function containedHostPath(p: string): string | null {
    // Strip leading slashes so `path.resolve(BASE, rel)` nests under BASE.
    const rel = p.replace(/^\/+/, '');

    if (detectDocker()) {
        const resolved = path.resolve('/host', rel);
        if (resolved === '/host' || resolved.startsWith('/host/')) return resolved;
        return null;
    }

    // Non-Docker: resolve the input directly, then containment-check against
    // each allowed top-level prefix. Each startsWith check uses a string literal.
    const direct = path.resolve(p);
    if (direct === '/home' || direct.startsWith('/home/')) return direct;
    if (direct === '/var'  || direct.startsWith('/var/'))  return direct;
    if (direct === '/opt'  || direct.startsWith('/opt/'))  return direct;
    if (direct === '/srv'  || direct.startsWith('/srv/'))  return direct;
    if (direct === '/data' || direct.startsWith('/data/')) return direct;
    if (direct === '/mnt'  || direct.startsWith('/mnt/'))  return direct;
    return null;
}

/** Read-access check using the contained host path. */
function pathExistsResolved(p: string): boolean {
    const target = containedHostPath(p);
    if (target === null) return false;
    try { fs.accessSync(target, fs.constants.R_OK); return true; } catch { return false; }
}

/**
 * Strip trailing '/' characters without regex (avoids S5852 ReDoS alert on `\/+$`).
 * Preserves a single '/' root: '/' stays '/'.
 */
const SLASH_CODE_POINT = 0x2f; // '/' = U+002F (ASCII)
function stripTrailingSlashes(p: string): string {
    let end = p.length;
    while (end > 1 && p.codePointAt(end - 1) === SLASH_CODE_POINT) end--;
    return end === p.length ? p : p.slice(0, end);
}

/**
 * Validate a user-supplied filesystem path at the request boundary.
 * Rejects non-strings, null bytes, and relative paths — required to break
 * the CodeQL "Uncontrolled data used in path expression" taint flow before
 * the value reaches fs.accessSync / path.join.
 */
function sanitizeInputPath(p: unknown): string {
    if (typeof p !== 'string' || p.length === 0) {
        throw createError('Invalid path', 400, 'INVALID_PATH');
    }
    if (p.includes('\0')) {
        throw createError('Invalid path (null byte)', 400, 'INVALID_PATH');
    }
    if (!path.isAbsolute(p)) {
        throw createError('An absolute path is required', 400, 'ABSOLUTE_PATH_REQUIRED');
    }
    return p;
}

// Settings keys holding a credential (npmMysqlPass, password, apiKey, token...).
// Admins need them in the plugin editor; other roles never receive them.
const SECRET_SETTING_RE = /(pass(word)?|secret|token|api_?key)$/i;
function settingsForRole(settings: Record<string, unknown> | undefined, req: AuthenticatedRequest): Record<string, unknown> {
    if (!settings) return {};
    if (req.user?.role === 'admin') return settings;
    return Object.fromEntries(Object.entries(settings).filter(([key]) => !SECRET_SETTING_RE.test(key)));
}

// GET /api/plugins - Get all plugins with their status
// Optimized: Lightweight connection status check without heavy API calls
router.get('/', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const plugins = pluginManager.getAllPlugins();
    
    const pluginsWithStatus = plugins.map((plugin) => {
        const dbConfig = PluginConfigRepository.findByPluginId(plugin.getId());
        const isEnabled = plugin.isEnabled();
        const pluginId = plugin.getId();
        
        const configured = plugin.isConfigured ? plugin.isConfigured() : dbConfig !== null;
        // Lightweight connection status check (no API calls)
        const connectionStatus = isEnabled && configured;
        
        // Basic plugin info without heavy API calls
        const pluginData = {
            id: pluginId,
            name: plugin.getName(),
            version: plugin.getVersion(),
            enabled: isEnabled,
            configured,
            connectionStatus,
            settings: settingsForRole(dbConfig?.settings, req)
        };

        // Validate plugin data structure
        if (!pluginData.id || !pluginData.name || typeof pluginData.enabled !== 'boolean') {
            logger.warn('Plugin', `Invalid plugin data structure for plugin ${pluginId}`);
        }

        return pluginData;
    });

    // Validate response structure
    if (!Array.isArray(pluginsWithStatus)) {
        throw createError('Invalid plugins data format', 500, 'INVALID_PLUGINS_FORMAT');
    }

    res.json({
        success: true,
        result: pluginsWithStatus
    });
}), autoLog('plugin.list', 'plugin'));

// GET /api/plugins/:id - Get plugin details
router.get('/:id', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const pluginId = req.params.id;
    const plugin = pluginManager.getPlugin(pluginId);
    
    if (!plugin) {
        throw createError('Plugin not found', 404, 'PLUGIN_NOT_FOUND');
    }

    const dbConfig = PluginConfigRepository.findByPluginId(pluginId);
    const isEnabled = plugin.isEnabled();
    
    let connectionStatus = false;
    if (isEnabled) {
        try {
            const testResult = await pluginManager.testPluginConnection(pluginId);
            connectionStatus = testResult.success;
        } catch {
            connectionStatus = false;
        }
    }

    res.json({
        success: true,
        result: {
            id: plugin.getId(),
            name: plugin.getName(),
            version: plugin.getVersion(),
            enabled: isEnabled,
            configured: plugin.isConfigured ? plugin.isConfigured() : dbConfig !== null,
            connectionStatus,
            settings: settingsForRole(dbConfig?.settings, req)
        }
    });
}), autoLog('plugin.get', 'plugin', (req) => req.params.id));

// GET /api/plugins/:id/stats - Get plugin statistics
router.get('/:id/stats', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const pluginId = req.params.id;
    if (!pluginManager.getPlugin(pluginId)) throw createError('Plugin not found', 404, 'PLUGIN_NOT_FOUND');
    const startTime = Date.now();
    
    try {
        const stats = await pluginManager.getPluginStats(pluginId);
        const executionTime = Date.now() - startTime;
        
        res.json({
            success: true,
            result: stats,
            data: stats, // Also include as 'data' for compatibility with LogviewR format
            source: `plugin_${pluginId}_stats`,
            timestamp: new Date().toISOString(),
            timing: {
                execution_ms: executionTime,
                total_execution: executionTime
            },
            endpoint: 'stats',
            plugin_id: pluginId
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to get plugin stats';
        throw createError(message, 500, 'PLUGIN_STATS_ERROR');
    }
}), autoLog('plugin.getStats', 'plugin', (req) => req.params.id));

// GET /api/plugins/stats/all - Get statistics from all enabled plugins
router.get('/stats/all', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const startTime = Date.now();
    
    try {
        const allStatsResult = await pluginManager.getAllStatsWithTiming();
        const totalExecutionTime = Date.now() - startTime;
        
        // Count successful plugins
        const successfulPlugins = Object.values(allStatsResult.stats).filter(stats => stats !== null).length;
        const totalPlugins = Object.keys(allStatsResult.stats).length;
        
        res.json({
            success: true,
            result: allStatsResult.stats,
            data: allStatsResult.stats, // Also include as 'data' for compatibility with LogviewR format
            source: 'plugin_stats_api',
            timestamp: new Date().toISOString(),
            timing: {
                ...allStatsResult.timing,
                total_execution: totalExecutionTime,
                execution_ms: totalExecutionTime
            },
            endpoint: 'stats/all',
            modules_loaded: successfulPlugins,
            total_plugins: totalPlugins
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to get all stats';
        throw createError(message, 500, 'PLUGIN_STATS_ERROR');
    }
}), autoLog('plugin.getAllStats', 'plugin'));

// POST /api/plugins/:id/config - Configure plugin (admin only)
router.post('/:id/config', requireAuth, requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
  clearPluginStatsCache(); // base path or .gz reading may change the file list
  clearMachineServices();
    const pluginId = req.params.id;
    const plugin = pluginManager.getPlugin(pluginId);
    
    if (!plugin) {
        throw createError('Plugin not found', 404, 'PLUGIN_NOT_FOUND');
    }

    const { enabled, settings } = req.body;

    if (enabled === undefined && !settings) {
        throw createError('Either enabled or settings must be provided', 400, 'MISSING_FIELDS');
    }

    // Get current config
    const currentConfig = PluginConfigRepository.findByPluginId(pluginId);
    
    // Merge settings: new settings override old ones, but keep sensitive fields if not provided
    const mergedSettings = { ...(currentConfig?.settings || {}) };
    if (settings) {
        // Merge new settings, but only update fields that are explicitly provided
        // This ensures password/apiKey are not lost if not provided in update
        for (const [key, value] of Object.entries(settings)) {
            // Only update if value is provided (not empty string for password/apiKey)
            if (value !== undefined && value !== null) {
                // For password and apiKey, allow empty string to clear them, but don't overwrite with undefined
                if (key === 'password' || key === 'apiKey') {
                    if (value !== '') {
                        mergedSettings[key] = value;
                    } else {
                        // Empty string means clear the password
                        delete mergedSettings[key];
                    }
                } else {
                    mergedSettings[key] = value;
                }
            }
        }
    }
    
    if (settings?.servers !== undefined) {
        const checked = checkServers(settings.servers, mainServerPath(pluginId, mergedSettings));
        if ('problem' in checked) throw createError(`Servers not saved: ${checked.problem}`, 400, 'INVALID_SERVERS');
        mergedSettings.servers = checked.servers;
    }

    const newConfig: PluginConfig = {
        id: pluginId,
        enabled: enabled !== undefined ? enabled : (currentConfig?.enabled || false),
        settings: mergedSettings
    };
    

    // Update plugin configuration
    await pluginManager.updatePluginConfig(pluginId, newConfig);

    await loggingService.logUserAction(
        req.user!.userId,
        req.user!.username,
        'plugin.configure',
        'plugin',
        {
            resourceId: pluginId,
            details: { enabled: newConfig.enabled, settingsKeys: Object.keys(newConfig.settings) }
        }
    );

    res.json({
        success: true,
        result: {
            message: 'Plugin configuration updated',
            config: newConfig
        }
    });
}), autoLog('plugin.configure', 'plugin', (req) => req.params.id));

// POST /api/plugins/:id/test - Test plugin connection (admin only)
router.post('/:id/test', requireAuth, requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const pluginId = req.params.id;
    const plugin = pluginManager.getPlugin(pluginId);
    
    if (!plugin) {
        throw createError('Plugin not found', 404, 'PLUGIN_NOT_FOUND');
    }

    // If test settings are provided in request body, use them temporarily
    // Otherwise use current plugin configuration
    const testSettings = req.body.settings;
    let connectionStatus = false;
    let errorMessage: string | null = null;

    try {
        if (testSettings && Object.keys(testSettings).length > 0) {
            // Temporarily configure plugin with test settings
            const dbConfig = PluginConfigRepository.findByPluginId(pluginId);
            const currentConfig: PluginConfig | null = dbConfig ? {
                id: dbConfig.pluginId,
                enabled: dbConfig.enabled,
                settings: dbConfig.settings
            } : null;
            
            const testConfig: PluginConfig = {
                id: pluginId,
                enabled: currentConfig?.enabled || false,
                settings: { ...(currentConfig?.settings || {}), ...testSettings }
            };
            
            // Reinitialize plugin with test config
            await plugin.stop();
            await plugin.initialize(testConfig);
            
            // Test connection
            connectionStatus = await plugin.testConnection();
            
            // Restore original config
            if (currentConfig) {
                await plugin.stop();
                await plugin.initialize(currentConfig);
                if (currentConfig.enabled) {
                    await plugin.start();
                }
            } else {
                // If no original config, just stop the plugin
                await plugin.stop();
            }
        } else {
            // Use current plugin configuration
            const testResult = await pluginManager.testPluginConnection(pluginId);
            connectionStatus = testResult.success;
            if (!testResult.success && testResult.error) {
                errorMessage = testResult.error;
            }
        }
    } catch (error) {
        errorMessage = error instanceof Error ? error.message : String(error);
        console.error(`[PluginTest] Error testing ${pluginId}:`, error);
        connectionStatus = false;
    }

    // Build a more informative message
    let message: string;
    if (connectionStatus) {
        message = 'Connection successful';
    } else {
        if (errorMessage) {
            // Include error details in the message
            message = `Connection failed: ${errorMessage}`;
        } else {
            // Fallback message
                message = 'Connection failed: Unable to connect. Check backend logs for details.';
        }
    }

    res.json({
        success: true,
        result: {
            connected: connectionStatus,
            message,
            error: errorMessage || undefined
        }
    });
}), autoLog('plugin.test', 'plugin', (req) => req.params.id));

// POST /api/plugins/path-status: can LogviewR open these paths? Used by the plugin settings to warn
// at once (and keep warning) when a logs folder or a hand-added file cannot be read.
// Body: { files?: string[], dirs?: string[], pluginId?: string } (absolute host paths, at most 100 each).
// Returns: { files: { [path]: status }, dirs: { [path]: status } }; 'outside' = not under an allowed root,
// 'replaced' = chosen for this plugin, but it leads elsewhere since (see listedFileTargets.ts).
const PATH_STATUS_MAX = 100;
function pathList(v: unknown): string[] {
    if (v === undefined) return [];
    if (!Array.isArray(v) || v.length > PATH_STATUS_MAX || !v.every(p => typeof p === 'string')) {
        throw createError('files/dirs: an array of paths is expected', 400, 'INVALID_PARAM');
    }
    return v as string[];
}
const statusTarget = (p: string): string | null => (path.isAbsolute(p) && !p.includes('\0') ? containedHostPath(p) : null);
router.post('/path-status', npmRouteRateLimit, requireAuth, requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const body = (req.body ?? {}) as { files?: unknown; dirs?: unknown; pluginId?: unknown };
    const files: Record<string, LogFileAccess | 'outside' | 'replaced'> = {};
    const dirs: Record<string, LogDirAccess | 'outside' | 'replaced'> = {};
    const replaced = (p: string): boolean => typeof body.pluginId === 'string' && isReplacedPath(body.pluginId, p);
    for (const p of pathList(body.files)) {
        const target = statusTarget(p);
        if (replaced(p)) files[p] = 'replaced';
        else files[p] = target === null ? 'outside' : await checkLogFileAccess(target);
    }
    for (const p of pathList(body.dirs)) {
        const target = statusTarget(p);
        if (replaced(p)) dirs[p] = 'replaced';
        else dirs[p] = target === null ? 'outside' : await checkLogDirAccess(target);
    }
    res.json({ success: true, result: { files, dirs } });
}));

// POST /api/plugins/npm/detect-db: find where the NPM domains come from, starting from the NPM basePath.
// database.sqlite first; else nginx/proxy_host/*.conf (NPM on MySQL/MariaDB has no database.sqlite).
// Returns: { found, source: 'sqlite' | 'conf' | 'none', path?, resolvedPath? }
router.post('/npm/detect-db', npmRouteRateLimit, requireAuth, requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { basePath } = req.body as { basePath?: string };
    if (!basePath) throw createError('basePath is required', 400, 'MISSING_PARAM');

    const normalizedBase = stripTrailingSlashes(sanitizeInputPath(basePath));
    const sources: { source: 'sqlite' | 'conf'; rel: string }[] = [
        { source: 'sqlite', rel: NPM_DB_FILE },
        { source: 'conf', rel: NPM_PROXY_HOST_DIR },
    ];
    const candidates: string[] = [];
    for (const { source, rel } of sources) {
        for (const candidate of npmDataCandidates(normalizedBase, rel)) {
            candidates.push(candidate);
            if (pathExistsResolved(candidate)) {
                return res.json({ success: true, result: { found: true, source, path: candidate, resolvedPath: resolveHostPath(candidate) } });
            }
        }
    }

    // Include resolved paths in the error payload for debugging
    res.json({ success: true, result: {
        found: false,
        source: 'none',
        candidates,
        resolved: candidates.map(resolveHostPath),
        isDocker: detectDocker(),
        message: 'Neither database.sqlite nor nginx/proxy_host found in the candidate paths',
    } });
}));

// POST /api/plugins/npm/detect-layout — detect full NPM layout from any anchor path
// Accepts NPM root (e.g. /home/docker/nginx_proxy), data dir, or logs dir.
// Returns: { found, dataPath, logsPath, dbPath, confPath, dbFound, confFound, ... }
// Found = logs/ plus a domain source: database.sqlite, or nginx/proxy_host/ (NPM on MySQL/MariaDB).
router.post('/npm/detect-layout', npmRouteRateLimit, requireAuth, requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { path: inputPath } = req.body as { path?: string };
    if (!inputPath) throw createError('path is required', 400, 'MISSING_PARAM');

    const normalized = stripTrailingSlashes(sanitizeInputPath(inputPath)) || '/';

    // Candidate data paths — try the input, its child data/, and its parent
    // Standard NPM layouts:
    //   /home/docker/nginx_proxy/            → data/ is child
    //   /home/docker/nginx_proxy/data/       → input is data/
    //   /home/docker/nginx_proxy/data/logs/  → data/ is parent
    const dataCandidates: string[] = [
        path.join(normalized, 'data'),        // input is NPM root
        normalized,                            // input is data/
        path.join(normalized, '..'),          // input is logs/ → parent is data/
    ];

    for (const dataPath of dataCandidates) {
        const logsPath = path.join(dataPath, 'logs');
        const dbPath = path.join(dataPath, NPM_DB_FILE);
        const confPath = path.join(dataPath, NPM_PROXY_HOST_DIR);
        const dbFound = pathExistsResolved(dbPath);
        const confFound = pathExistsResolved(confPath);
        const logsFound = pathExistsResolved(logsPath);
        if (logsFound && (dbFound || confFound)) {
            return res.json({ success: true, result: {
                found: true,
                dataPath, logsPath, dbPath, confPath,
                resolvedDataPath: resolveHostPath(dataPath),
                resolvedLogsPath: resolveHostPath(logsPath),
                resolvedDbPath: resolveHostPath(dbPath),
                dbFound, confFound, logsFound,
                isDocker: detectDocker(),
            } });
        }
    }

    // Fallback: partial match — report what was found (if anything)
    const partial = dataCandidates.map(dp => ({
        dataPath: dp,
        logsPath: path.join(dp, 'logs'),
        dbPath: path.join(dp, NPM_DB_FILE),
        confPath: path.join(dp, NPM_PROXY_HOST_DIR),
        logsFound: pathExistsResolved(path.join(dp, 'logs')),
        dbFound: pathExistsResolved(path.join(dp, NPM_DB_FILE)),
        confFound: pathExistsResolved(path.join(dp, NPM_PROXY_HOST_DIR)),
    }));
    const best = partial.find(p => p.logsFound || p.dbFound || p.confFound) ?? partial[0];

    res.json({ success: true, result: {
        found: false,
        dataPath: best.dataPath,
        logsPath: best.logsPath,
        dbPath: best.dbPath,
        confPath: best.confPath,
        logsFound: best.logsFound,
        dbFound: best.dbFound,
        confFound: best.confFound,
        candidates: partial,
        isDocker: detectDocker(),
        message: best.logsFound || best.dbFound || best.confFound
            ? 'Partial NPM layout: check the path'
            : 'No NPM layout found at this location',
    } });
}));

/** Candidate paths under an NPM logs basePath: /data/logs → /data/<rel>, /data → /data/<rel>, /data/logs/proxy → /data/<rel>. */
function npmDataCandidates(normalizedBase: string, rel: string): string[] {
    return [
        path.join(normalizedBase, '..', rel),
        path.join(normalizedBase, rel),
        path.join(normalizedBase, '..', '..', rel),
    ];
}

/** First readable candidate (contained host path) of an NPM data entry, or null. */
function locateNpmDataEntry(basePath: string, rel: string): string | null {
    let normalizedBase: string;
    try { normalizedBase = stripTrailingSlashes(sanitizeInputPath(basePath)); } catch { return null; }
    for (const c of npmDataCandidates(normalizedBase, rel)) {
        const target = containedHostPath(c);
        if (target === null) continue;
        try { fs.accessSync(target, fs.constants.R_OK); return target; } catch { /* try next */ }
    }
    return null;
}

/** Proxy hosts from NPM's database.sqlite (read-only), deleted hosts left out. */
function readNpmDatabaseHosts(dbPath: string): NpmProxyHost[] {
    const db = new Database(dbPath, { readonly: true, fileMustExist: true });
    try {
        const rows = db.prepare(
            'SELECT id, domain_names, forward_scheme, forward_host, forward_port, enabled, ssl_forced, certificate_id FROM proxy_host WHERE is_deleted=0'
        ).all() as { id: number; domain_names: string; forward_scheme: string; forward_host: string; forward_port: number; enabled: number; ssl_forced: number; certificate_id: number }[];
        const hosts: NpmProxyHost[] = [];
        for (const row of rows) {
            try {
                const domains = normalizeDomains(JSON.parse(row.domain_names) as unknown[]);
                if (!domains.length) continue;
                hosts.push({
                    id: row.id,
                    domains,
                    forwardScheme: row.forward_scheme || 'http',
                    forwardHost: row.forward_host || '',
                    forwardPort: Number(row.forward_port) || 0,
                    enabled: row.enabled === 1,
                    sslForced: row.ssl_forced === 1,
                    hasCertificate: Number(row.certificate_id) > 0,
                });
            } catch { /* bad JSON: skip row */ }
        }
        return hosts;
    } finally {
        db.close();
    }
}

type NpmHostSource = { hosts: NpmProxyHost[]; source: 'sqlite' | 'conf' };

/**
 * NPM proxy hosts found from the NPM plugin's basePath: database.sqlite first, then the
 * generated nginx/proxy_host/*.conf files (NPM on MySQL/MariaDB has no database.sqlite).
 * Null when neither is readable.
 */
function loadNpmProxyHosts(basePath: string): NpmHostSource | null {
    const dbPath = locateNpmDataEntry(basePath, NPM_DB_FILE);
    if (dbPath) return { hosts: readNpmDatabaseHosts(dbPath), source: 'sqlite' };
    const confDir = locateNpmDataEntry(basePath, NPM_PROXY_HOST_DIR);
    if (confDir) return { hosts: readProxyHostConfDir(confDir), source: 'conf' };
    return null;
}

function npmBasePath(): string {
    const cfg = PluginConfigRepository.findByPluginId('npm');
    return (cfg?.settings as { basePath?: string } | undefined)?.basePath ?? '';
}

/** Logs folder of the NPM a directory of logs belongs to: the ids of one NPM mean nothing for another */
function npmPathFor(dir: unknown): string {
    const servers = localServers('npm');
    return typeof dir !== 'string' || servers.length === 1 ? npmBasePath() : serverFinder(servers)(path.join(dir, 'x'));
}

/**
 * Proxy hosts of an NPM of this machine (read-only), the main one by default, from database.sqlite
 * or the generated configs.
 * Null when the NPM plugin has no base path or neither source can be read.
 */
export function readNpmProxyHosts(basePath = npmBasePath()): NpmProxyHost[] | null {
    if (!basePath) return null;
    return loadNpmProxyHosts(basePath)?.hosts ?? null;
}

// ?dir=<directory of a log>: the NPM this log belongs to, when there are several.
// ?machine=<id>: same for the NPM of another machine, from the logs it sent (source 'logs')
// GET /api/plugins/npm/domain-map — proxy_host id → primary domain for NPM log viewer
// Uses NPM plugin's basePath to locate database.sqlite (basePath = /data/logs → /data/database.sqlite),
// or else the generated nginx/proxy_host/*.conf files (NPM on MySQL/MariaDB).
// Returns: { map: { "1": "example.com", ... }, names: { "1": ["example.com", "alias.example.org"] }, source: 'sqlite' | 'conf' | 'none' }
router.get('/npm/domain-map', npmRouteRateLimit, requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { machine, dir } = req.query;
    if (typeof machine === 'string' && machine !== LOCAL_MACHINE_ID) {
        const names = remoteLogStore.findMachine(machine) ? await remoteNpmDomains(machine) : {};
        const map = Object.fromEntries(Object.entries(names).map(([id, domains]) => [id, domains[0]]));
        return res.json({ success: true, result: { map, names, source: 'logs' } });
    }
    const basePath = pluginManager.getPlugin('npm') ? npmPathFor(dir) : '';
    if (!basePath) {
        return res.json({ success: true, result: { map: {}, source: 'none', reason: 'NPM basePath is not configured' } });
    }

    try {
        const loaded = loadNpmProxyHosts(basePath);
        if (!loaded) {
            return res.json({ success: true, result: { map: {}, source: 'none', reason: 'database.sqlite and nginx/proxy_host not found, or invalid path' } });
        }
        const map: Record<string, string> = {};
        const names: Record<string, string[]> = {};
        for (const host of loaded.hosts) {
            map[String(host.id)] = host.domains[0];
            names[String(host.id)] = host.domains;
        }
        res.json({ success: true, result: { map, names, source: loaded.source } });
    } catch (err) {
        res.json({ success: true, result: { map: {}, source: 'none', reason: `Could not read NPM: ${err instanceof Error ? err.message : 'unknown'}` } });
    }
}));

export default router;

