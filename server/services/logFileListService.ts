/**
 * Log file listing shared by GET /api/log-viewer/plugins/:pluginId/files and the
 * MCP tool log_list_files. Sizes come from plugin.scanLogFiles (fs.stat), file
 * contents are never read.
 */

import { pluginManager } from './pluginManager.js';
import { PluginConfigRepository } from '../database/models/PluginConfig.js';
import type { LogFileInfo, LogSourcePlugin } from '../plugins/base/LogSourcePluginInterface.js';
import { isReplacedPath, rememberListedTargets } from './listedFileTargets.js';
import { LogFolderReplacedError } from './logPathErrors.js';
import { localServers, mainServerPath } from './localServers.js';
import { logger } from '../utils/logger.js';

export interface ListedLogFile {
    path: string;
    type: string;
    size: number;
    modified: Date;
}

export interface PluginFileListing {
    basePath: string;
    patterns: string[];
    files: ListedLogFile[];
}

export function isLogSourcePlugin(plugin: unknown): plugin is LogSourcePlugin {
    const p = plugin as LogSourcePlugin;
    return (
        typeof p.scanLogFiles === 'function' &&
        typeof p.getDefaultBasePath === 'function' &&
        typeof p.getDefaultFilePatterns === 'function'
    );
}

/**
 * Log files of every server of the plugin on this machine, each one once. A folder replaced by a
 * link since it was chosen is left out: even the names of the files there are not listed. Throws
 * when none is left.
 */
export async function scanConfiguredLogs(pluginId: string, plugin: LogSourcePlugin, patterns = plugin.getDefaultFilePatterns()): Promise<LogFileInfo[]> {
    rememberListedTargets(pluginId, plugin, PluginConfigRepository.findByPluginId(pluginId)?.settings);
    const folders = localServers(pluginId).map((server) => server.path);
    const kept = folders.filter((folder) => !isReplacedPath(pluginId, folder));
    if (kept.length === 0) throw new LogFolderReplacedError();
    if (kept.length < folders.length) logger.warn('LogFiles', `${pluginId}: ${folders.length - kept.length} logs folder(s) left out, replaced by a link`);

    const files = (await Promise.all(kept.map((folder) => plugin.scanLogFiles(folder, patterns)))).flat();
    return kept.length === 1 ? files : [...new Map(files.map((file) => [file.path, file])).values()];
}

const isCompressedFile = (filePath: string): boolean => /\.(gz|bz2|xz)$/i.test(filePath);

/**
 * Scan a plugin's log files, in `basePath` only when it is given. Compressed files are dropped unless the plugin has
 * readCompressed enabled (and quick is off), as in the Log Viewer.
 */
export async function listPluginLogFiles(
    pluginId: string,
    plugin: LogSourcePlugin,
    options: { basePath?: string; patterns?: string[]; quick?: boolean } = {}
): Promise<PluginFileListing> {
    const readCompressed = (PluginConfigRepository.findByPluginId(pluginId)?.settings?.readCompressed as boolean) ?? false;
    const basePath = options.basePath ?? mainServerPath(pluginId);
    const patterns = options.patterns ?? plugin.getDefaultFilePatterns();

    const allFiles = options.basePath === undefined
        ? await scanConfiguredLogs(pluginId, plugin, patterns)
        : await plugin.scanLogFiles(options.basePath, patterns);
    const files = options.quick || !readCompressed
        ? allFiles.filter((file) => !isCompressedFile(file.path))
        : allFiles;
    return { basePath, patterns, files };
}

/** IDs of enabled plugins that expose log files. */
export function getActiveLogSourcePluginIds(): string[] {
    return pluginManager
        .getAllPlugins()
        .filter((plugin) => plugin.isEnabled() && isLogSourcePlugin(plugin))
        .map((plugin) => plugin.getId());
}
