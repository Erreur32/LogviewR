/**
 * Files and directories chosen for a plugin (logs folder, log sources, listed files), with the
 * target each one had when it was added. The settings allow a path, not whatever it becomes: when a listed log is replaced by a
 * link (by the application that writes it, for example), the link's target must not become
 * readable. A link added on purpose works until its target changes; removing it from the settings
 * and adding it again accepts the new target.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { AppConfigRepository } from '../database/models/AppConfig.js';
import { LogSourceRepository } from '../database/models/LogSource.js';

/** Standard logs folder, always allowed: only root can replace it */
export const STANDARD_LOG_DIR = '/var/log';

/** Host view of a path: the container prefix (HOST_ROOT_PATH, default /host) is removed. */
export function toHostPath(p: string): string {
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
export function canonicalHostPath(p: string): string {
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

type Targets = Record<string, string>;

function readTargets(key: string): Targets {
    try {
        return JSON.parse(AppConfigRepository.get(key) ?? '{}') as Targets;
    } catch {
        return {};
    }
}

const targetsKey = (pluginId: string): string => `log_listed_targets_${pluginId}`;

/** Every path an admin chose for this plugin: logs folder (or its default), log sources, listed files. */
function chosenPaths(pluginId: string, plugin: unknown, settings: Record<string, unknown> | undefined): string[] {
    const saved = typeof settings?.basePath === 'string' ? settings.basePath.trim() : '';
    const folder = saved || (plugin as { getDefaultBasePath?: () => string } | undefined)?.getDefaultBasePath?.();
    const sources = LogSourceRepository.findByPluginId(pluginId).map((source) => source.basePath);
    return [
        ...[folder, ...sources].filter((p): p is string => typeof p === 'string' && p.trim() !== '').map((p) => p.trim()),
        ...settingsPaths(settings),
    ];
}

/**
 * Records the target of each newly chosen path and forgets the removed ones. Known paths keep the
 * target they had, so saving the settings never accepts a replaced file. Called at each save.
 */
export function rememberListedTargets(pluginId: string, plugin: unknown, settings: Record<string, unknown> | undefined): Targets {
    const key = targetsKey(pluginId);
    const known = readTargets(key);
    const targets = Object.fromEntries(chosenPaths(pluginId, plugin, settings).map((p) => [p, known[p] ?? canonicalHostPath(p)]));
    if (JSON.stringify(targets) !== JSON.stringify(known)) AppConfigRepository.set(key, JSON.stringify(targets));
    return targets;
}

/** Chosen paths that still lead where they did when they were added. */
export function listedFileRoots(pluginId: string, plugin: unknown, settings: Record<string, unknown> | undefined): string[] {
    return Object.entries(rememberListedTargets(pluginId, plugin, settings))
        .filter(([listed, target]) => canonicalHostPath(listed) === target)
        .map(([, target]) => target);
}

/**
 * True when a path chosen for this plugin leads elsewhere than when it was added. What is under
 * /var/log can be read anyway, so a link that leads there is not reported.
 */
export function isReplacedPath(pluginId: string, p: string): boolean {
    const target = readTargets(targetsKey(pluginId))[p.trim()];
    if (target === undefined) return false;
    const now = canonicalHostPath(p.trim());
    const standard = canonicalHostPath(STANDARD_LOG_DIR);
    return now !== target && now !== standard && !now.startsWith(standard + '/');
}
