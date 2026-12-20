/**
 * Log path guard
 *
 * The log viewer routes take a file path from the request. Without a check, any logged-in
 * user could read any file the container can see (the host root is mounted at /host).
 * A path is readable only when it sits under a directory LogviewR was configured to read
 * for that plugin: the plugin base path (saved, else default), /var/log, the base path of a
 * log source of that plugin, or a file/directory listed in the plugin settings
 * (host-system logFiles / customFiles / systemBaseFiles...).
 */

import type { LogSourcePlugin } from '../plugins/base/LogSourcePluginInterface.js';
import { PluginConfigRepository } from '../database/models/PluginConfig.js';
import type { PathCheck } from './logReaderService.js';
import { pluginManager } from './pluginManager.js';
import { canonicalHostPath, listedFileRoots, STANDARD_LOG_DIR, toHostPath } from './listedFileTargets.js';
import { LogPathDeniedError } from './logPathErrors.js';
import { isRemoteRef, remoteLogStore } from './remoteLogStore.js';

/** Same test as the log-viewer routes: the plugin can list and parse log files. */
export function isLogSourcePlugin(plugin: unknown): plugin is LogSourcePlugin {
    const p = plugin as Partial<LogSourcePlugin> | null | undefined;
    return typeof p?.scanLogFiles === 'function' && typeof p.parseLogLine === 'function'
        && typeof p.getColumns === 'function' && typeof p.validateConfig === 'function';
}

/** Directories and files a plugin is allowed to read, as host paths. */
export function allowedLogRoots(pluginId: string, plugin: LogSourcePlugin): string[] {
    return [...new Set([
        canonicalHostPath(STANDARD_LOG_DIR),
        // Already resolved and checked: resolving them again would follow a path replaced since
        ...listedFileRoots(pluginId, plugin, PluginConfigRepository.findByPluginId(pluginId)?.settings),
    ])];
}

/** Records where the folders of the log sources lead, after one was added, changed or removed. */
export function rememberSourceTargets(pluginId: string): void {
    const plugin = pluginManager.getPlugin(pluginId);
    if (isLogSourcePlugin(plugin)) allowedLogRoots(pluginId, plugin);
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

/** A log that may be read: where it is on disk, and the test for the file really opened */
export interface LocatedLog {
    path: string;
    /** Where it is on its machine: its name tells the line format and the web site */
    originPath: string;
    /** Machine that sent it, none for a log of this machine */
    machineId?: string;
    isAllowedPath: PathCheck;
}

/**
 * The log a request names, by its path on this machine or by the reference of a log received
 * from another one. Null when the plugin may not read it.
 */
export function locateLog(pluginId: string, filePath: string): LocatedLog | null {
    if (!isRemoteRef(filePath)) {
        const plugin = pluginManager.getPlugin(pluginId);
        if (!isLogSourcePlugin(plugin) || !isPathUnderRoots(filePath, allowedLogRoots(pluginId, plugin))) return null;
    }
    return locateListedLog(pluginId, filePath);
}

/** Same for a log LogviewR listed itself: for a local one, only the file really opened is checked. */
export function locateListedLog(pluginId: string, filePath: string): LocatedLog | null {
    if (!isRemoteRef(filePath)) {
        return { path: filePath, originPath: filePath, isAllowedPath: openedPathCheck(pluginId) };
    }
    const stored = remoteLogStore.locate(pluginId, filePath);
    return stored && { ...stored, isAllowedPath: (realPath) => realPath === stored.path };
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

export { LogPathDeniedError } from './logPathErrors.js';
