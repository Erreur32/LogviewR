/**
 * Log path guard
 *
 * The log viewer routes take a file path from the request. Without a check, any logged-in
 * user could read any file the container can see (the host root is mounted at /host).
 * A path is readable only when it sits under a directory LogviewR was configured to read
 * for that plugin: the plugin base path (saved or default), /var/log, the base path of a
 * log source of that plugin, or a file/directory listed in the plugin settings
 * (host-system logFiles / customFiles / systemBaseFiles...).
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { LogSourcePlugin } from '../plugins/base/LogSourcePluginInterface.js';
import { PluginConfigRepository } from '../database/models/PluginConfig.js';
import { LogSourceRepository } from '../database/models/LogSource.js';
import { getConfiguredBasePath } from './logFileListService.js';
import type { PathCheck } from './logReaderService.js';
import { pluginManager } from './pluginManager.js';

const STANDARD_LOG_DIR = '/var/log';

/** Host view of a path: the container prefix (HOST_ROOT_PATH, default /host) is removed. */
function toHostPath(p: string): string {
    const hostRoot = process.env.HOST_ROOT_PATH || '/host';
    const resolved = path.resolve(p);
    if (resolved === hostRoot) return '/';
    return resolved.startsWith(hostRoot + '/') ? resolved.slice(hostRoot.length) : resolved;
}

/**
 * Host path with symlinks resolved where the file really is: inside the container that is
 * HOST_ROOT_PATH + path. A link under /var/log pointing to /etc/shadow resolves outside the
 * allowed roots and is refused. Paths that do not exist are compared as written.
 */
function canonicalHostPath(p: string): string {
    const hostRoot = process.env.HOST_ROOT_PATH || '/host';
    const hostPath = toHostPath(p);
    const onDisk = fs.existsSync(hostRoot) ? path.join(hostRoot, hostPath) : hostPath;
    try {
        return toHostPath(fs.realpathSync(onDisk));
    } catch {
        return hostPath;
    }
}

/** Every `path` string found in arrays of objects of the plugin settings. */
function settingsPaths(settings: Record<string, unknown> | undefined): string[] {
    const out: string[] = [];
    for (const value of Object.values(settings ?? {})) {
        if (!Array.isArray(value)) continue;
        for (const item of value) {
            const p = (item as { path?: unknown } | null)?.path;
            if (typeof p === 'string' && p.trim()) out.push(p.trim());
        }
    }
    return out;
}

/** Same test as the log-viewer routes: the plugin can list and parse log files. */
export function isLogSourcePlugin(plugin: unknown): plugin is LogSourcePlugin {
    const p = plugin as Partial<LogSourcePlugin> | null | undefined;
    return typeof p?.scanLogFiles === 'function' && typeof p.parseLogLine === 'function'
        && typeof p.getColumns === 'function' && typeof p.validateConfig === 'function';
}

/** Directories and files a plugin is allowed to read, as host paths. */
export function allowedLogRoots(pluginId: string, plugin: LogSourcePlugin): string[] {
    const roots = [
        getConfiguredBasePath(pluginId, plugin),
        plugin.getDefaultBasePath(),
        STANDARD_LOG_DIR,
        ...LogSourceRepository.findByPluginId(pluginId).map(s => s.basePath),
        ...settingsPaths(PluginConfigRepository.findByPluginId(pluginId)?.settings as Record<string, unknown> | undefined),
    ];
    return [...new Set(roots.filter(r => typeof r === 'string' && r.trim()).map(r => canonicalHostPath(r.trim())))];
}

/** True when `filePath` is one of the roots or inside one of them. */
export function isPathUnderRoots(filePath: string, roots: string[]): boolean {
    if (filePath.includes('\0')) return false;
    return isUnderRoots(canonicalHostPath(filePath), roots);
}

/** Same test for the real path of a file already open: links are not resolved again. */
export function isRealPathUnderRoots(realPath: string, roots: string[]): boolean {
    return isUnderRoots(toHostPath(realPath), roots);
}

/**
 * Test for the `isAllowedPath` option of the log readers, applied to each file really opened:
 * the path checked by the route can become a link before it is opened. Refuses everything for an
 * unknown plugin.
 */
export function openedPathCheck(pluginId: string): PathCheck {
    const plugin = pluginManager.getPlugin(pluginId);
    const roots = isLogSourcePlugin(plugin) ? allowedLogRoots(pluginId, plugin) : [];
    return (realPath) => isRealPathUnderRoots(realPath, roots);
}

function isUnderRoots(target: string, roots: string[]): boolean {
    return roots.some(root => root !== '/' && (target === root || target.startsWith(root.endsWith('/') ? root : root + '/')));
}

/** Throws (message safe to return) when the plugin may not read `filePath`. */
export function assertReadableLogPath(pluginId: string, plugin: LogSourcePlugin, filePath: string): void {
    if (!isPathUnderRoots(filePath, allowedLogRoots(pluginId, plugin))) {
        throw new LogPathDeniedError();
    }
}

export class LogPathDeniedError extends Error {
    readonly status = 403;
    constructor() {
        super('This file is outside the log directories configured for this plugin');
        this.name = 'LogPathDeniedError';
    }
}
