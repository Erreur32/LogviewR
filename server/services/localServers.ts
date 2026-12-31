/**
 * Web servers of this machine: a plugin (Apache, Nginx, NPM) can read the logs of several of them.
 * The first one is the logs folder of the plugin (`basePath`, optional name in `serverName`), the
 * others are in the `servers` setting. Each path of that setting is allowed and watched like the
 * logs folder (see listedFileTargets.ts).
 */

import * as path from 'node:path';
import { PluginConfigRepository } from '../database/models/PluginConfig.js';
import { pluginManager } from './pluginManager.js';
import { toHostPath } from './listedFileTargets.js';

export interface LocalServer {
    /** Empty for a first server without a name: shown under the name of the machine */
    name: string;
    path: string;
}

type Settings = Record<string, unknown> | undefined;

const WEB_PLUGIN_IDS = new Set(['apache', 'nginx', 'npm']);
export const MAX_EXTRA_SERVERS = 20;
const MAX_NAME_LENGTH = 60;
const MAX_PATH_LENGTH = 1024;

export type ServersProblem = 'tooMany' | 'invalid' | 'duplicate';

const samePath = (p: string): string => path.resolve(toHostPath(p));

function readServer(item: unknown): LocalServer | null {
    const { name, path: folder } = (item ?? {}) as { name?: unknown; path?: unknown };
    if (typeof name !== 'string' || typeof folder !== 'string') return null;
    const server = { name: name.trim(), path: folder.trim() };
    const isValid = server.name !== '' && server.name.length <= MAX_NAME_LENGTH
        && path.isAbsolute(server.path) && server.path.length <= MAX_PATH_LENGTH
        && samePath(server.path) !== '/' && !server.path.includes('\0') && !server.path.split('/').includes('..');
    return isValid ? server : null;
}

/** Added servers as they are saved, or why they cannot be. `mainPath`: logs folder of the plugin. */
export function checkServers(value: unknown, mainPath: string): { servers: LocalServer[] } | { problem: ServersProblem } {
    if (!Array.isArray(value)) return { problem: 'invalid' };
    if (value.length > MAX_EXTRA_SERVERS) return { problem: 'tooMany' };
    const servers = value.map(readServer);
    if (!servers.every((server) => server !== null)) return { problem: 'invalid' };
    const paths = [mainPath, ...servers.map((server) => server.path)].map(samePath);
    return new Set(paths).size === paths.length ? { servers } : { problem: 'duplicate' };
}

/** Logs folder of the plugin: the one saved, else its default */
export function mainServerPath(pluginId: string, settings: Settings = PluginConfigRepository.findByPluginId(pluginId)?.settings): string {
    const saved = settings?.basePath;
    if (typeof saved === 'string' && saved.trim()) return saved.trim();
    const plugin = pluginManager.getPlugin(pluginId) as { getDefaultBasePath?: () => string } | undefined;
    return plugin?.getDefaultBasePath?.() ?? '';
}

/** Servers of the plugin on this machine, the main one first. Always at least one. */
export function localServers(pluginId: string): LocalServer[] {
    const settings = PluginConfigRepository.findByPluginId(pluginId)?.settings;
    const main = { name: typeof settings?.serverName === 'string' ? settings.serverName.trim().slice(0, MAX_NAME_LENGTH) : '', path: mainServerPath(pluginId, settings) };
    if (!WEB_PLUGIN_IDS.has(pluginId) || !Array.isArray(settings?.servers)) return [main];
    const byPath = new Map([[samePath(main.path), main]]);
    for (const server of settings.servers.slice(0, MAX_EXTRA_SERVERS).map(readServer)) {
        if (server && !byPath.has(samePath(server.path))) byPath.set(samePath(server.path), server);
    }
    return [...byPath.values()];
}

/** Path of the server a log belongs to: the closest folder when one is inside another, the main one by default. */
export function serverFinder(servers: LocalServer[]): (filePath: string) => string {
    const folders = servers
        .map((server) => ({ server: server.path, prefix: samePath(server.path).replace(/\/$/, '') + '/' }))
        .sort((a, b) => b.prefix.length - a.prefix.length);
    const holding = (file: string) => folders.find(({ prefix }) => file.startsWith(prefix))?.server;
    // In Docker, the logs of /var/log can be listed under /host/logs (docker-entrypoint.sh)
    return (filePath) => holding(samePath(filePath)) ?? holding(filePath.replace(/^\/host\/logs\//, '/var/log/')) ?? servers[0].path;
}

export function isMainServerLog(pluginId: string, filePath: string): boolean {
    const servers = localServers(pluginId);
    return servers.length === 1 || serverFinder(servers)(filePath) === servers[0].path;
}

/** Servers of each plugin that has several of them on this machine */
export function severalServersByPlugin(pluginIds: string[]): Record<string, LocalServer[]> {
    return Object.fromEntries(pluginIds.map((id) => [id, localServers(id)] as const).filter(([, servers]) => servers.length > 1));
}
