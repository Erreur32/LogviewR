/**
 * Custom regexes of the log files, kept in the settings of their plugin (`customRegex`).
 *
 * A log of this machine is named by its path, one received from another machine by
 * /@remote/<machine><path there>: two machines with the same path have a regex each.
 * Entries made before v0.23.5 were shared by every machine. They still are, until this
 * machine's one is changed: the others then get a copy of the old one.
 */

import { isRemoteRef, remoteLogStore, machineLogKey } from './remoteLogStore.js';

export interface FileRegex {
    regex: string;
    logType?: string;
    updatedAt?: string;
    /** For the logs of this machine only (every entry written since v0.23.5) */
    localOnly?: boolean;
}

export type FileRegexes = Record<string, FileRegex>;

/**
 * Path of the base log, without rotation suffix nor compression extension.
 * Example: access.log.1.gz -> access.log
 */
export function normalizeLogFilePath(filePath: string): string {
    return filePath
        .replace(/\.\d+(\.(gz|bz2|xz))?$/, '') // .1, .2, .20240101
        .replace(/\.\d{8}(\.(gz|bz2|xz))?$/, '') // a date left before a number
        .replace(/\.(gz|bz2|xz)$/, '');
}

/** Regex of a log, by its path on its machine. `machineId` is left out for this machine. */
export function findFileRegex(regexes: FileRegexes, originPath: string, machineId?: string): FileRegex | undefined {
    const paths = [originPath, normalizeLogFilePath(originPath)];
    if (machineId === undefined) return regexes[paths[0]] ?? regexes[paths[1]];
    const own = regexes[machineLogKey(machineId, paths[1])];
    if (own) return own;
    const shared = regexes[paths[0]] ?? regexes[paths[1]];
    return shared?.localOnly ? undefined : shared;
}

/** Where the regex of the log a request names is kept: by its path, its reference, or the key itself. */
function locateRegex(pluginId: string, filePath: string): { originPath: string; machineId?: string } {
    if (!isRemoteRef(filePath)) return { originPath: filePath };
    const received = remoteLogStore.locate(pluginId, filePath);
    if (received) return received;
    const [, machineId, originPath] = /^\/@remote\/([0-9a-f]{16})(\/.+)$/.exec(filePath) ?? [];
    return machineId ? { originPath, machineId } : { originPath: filePath };
}

export function fileRegexOf(regexes: FileRegexes, pluginId: string, filePath: string): FileRegex | undefined {
    const { originPath, machineId } = locateRegex(pluginId, filePath);
    return findFileRegex(regexes, originPath, machineId);
}

/** Before a shared entry is changed or removed: the machines that use it get their own copy. */
function keepForOtherMachines(regexes: FileRegexes, pluginId: string, path: string): void {
    const shared = regexes[path];
    if (!shared || shared.localOnly) return;
    for (const { id } of remoteLogStore.listMachines()) {
        const usesIt = remoteLogStore.originPathsOf(id, pluginId).some((origin) => normalizeLogFilePath(origin) === path);
        if (usesIt) regexes[machineLogKey(id, path)] ??= { ...shared };
    }
}

export function saveFileRegex(regexes: FileRegexes, pluginId: string, filePath: string, entry: FileRegex): void {
    const { originPath, machineId } = locateRegex(pluginId, filePath);
    const path = normalizeLogFilePath(originPath);
    if (machineId !== undefined) {
        regexes[machineLogKey(machineId, path)] = entry;
        return;
    }
    keepForOtherMachines(regexes, pluginId, path);
    regexes[path] = { ...entry, localOnly: true };
}

/** False when there was none. */
export function deleteFileRegex(regexes: FileRegexes, pluginId: string, filePath: string): boolean {
    const { originPath, machineId } = locateRegex(pluginId, filePath);
    const path = normalizeLogFilePath(originPath);
    const keys = machineId === undefined ? [originPath, path] : [machineLogKey(machineId, path)];
    const found = keys.filter((key) => regexes[key] !== undefined);
    for (const key of found) {
        if (machineId === undefined) keepForOtherMachines(regexes, pluginId, key);
        delete regexes[key];
    }
    return found.length > 0;
}

/** Entries for the logs of this machine: the plugin settings only list those. */
export const localRegexes = (regexes: FileRegexes): FileRegexes =>
    Object.fromEntries(Object.entries(regexes).filter(([key]) => !isRemoteRef(key)));
