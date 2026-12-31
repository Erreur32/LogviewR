/**
 * Services (log plugins) each machine really has. Files left behind by a service that was stopped
 * or removed do not count: at least one log must have lines and have changed lately.
 */

import { getActiveLogSourcePluginIds, isLogSourcePlugin, listPluginLogFiles } from './logFileListService.js';
import { localServers } from './localServers.js';
import { pluginManager } from './pluginManager.js';
import { LOCAL_MACHINE_ID, remoteLogStore } from './remoteLogStore.js';
import { logger } from '../utils/logger.js';

const RECENT_MS = 30 * 24 * 60 * 60_000;
const CACHE_MS = 60_000;
/** Every machine has system logs: the local ones are not scanned for this */
const SYSTEM_PLUGIN_ID = 'host-system';

export const hasRecentLog = (files: { size: number; modified: Date }[], now = Date.now()): boolean =>
    files.some(({ size, modified }) => size > 0 && now - modified.getTime() <= RECENT_MS);

async function isOnLocalMachine(pluginId: string): Promise<boolean> {
    if (pluginId === SYSTEM_PLUGIN_ID) return true;
    if (localServers(pluginId).length > 1) return true; // set by hand: always offered
    const plugin = pluginManager.getPlugin(pluginId);
    if (!isLogSourcePlugin(plugin)) return false;
    try {
        return hasRecentLog((await listPluginLogFiles(pluginId, plugin)).files);
    } catch (error) {
        logger.error('LogViewer', `Error listing the logs of ${pluginId}:`, error);
        return true; // unknown: better shown than hidden
    }
}

async function scan(): Promise<Record<string, string[]>> {
    const pluginIds = getActiveLogSourcePluginIds();
    const local = await Promise.all(pluginIds.map(isOnLocalMachine));
    return Object.fromEntries([
        [LOCAL_MACHINE_ID, pluginIds.filter((_, i) => local[i])],
        ...remoteLogStore.listMachines().map(({ id }) => [id, pluginIds.filter((pluginId) => hasRecentLog(remoteLogStore.listCurrentFiles(id, pluginId)))])
    ]);
}

let cached: { at: number; services: Promise<Record<string, string[]>> } | null = null;

/** The settings changed: the services are read again */
export function clearMachineServices(): void {
    cached = null;
}

/** Enabled plugins with recent logs, by machine id. Kept for a minute. */
export function servicesByMachine(): Promise<Record<string, string[]>> {
    if (!cached || Date.now() - cached.at > CACHE_MS) {
        const entry = { at: Date.now(), services: scan() };
        entry.services.catch(() => { if (cached === entry) cached = null; });
        cached = entry;
    }
    return cached.services;
}
