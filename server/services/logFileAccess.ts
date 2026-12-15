/**
 * Why a log file can or cannot be opened, so the UI can say it instead of hiding the file.
 * Paths given here are already resolved for the container (e.g. /host/var/log/x.log in Docker).
 */
import fs from 'node:fs/promises';

export type LogFileAccess =
    | 'ok'
    | 'missing'          // no such file (or a parent is not a folder)
    | 'folder-blocked'   // a parent folder cannot be traversed: the file cannot even be seen
    | 'unreadable'       // the file is there but its permissions do not allow reading
    | 'not-a-file';      // a folder, socket, device...

function errorCode(err: unknown): string | undefined {
    return (err as NodeJS.ErrnoException | undefined)?.code;
}

export async function checkLogFileAccess(filePath: string): Promise<LogFileAccess> {
    let stats: Awaited<ReturnType<typeof fs.stat>>;
    try {
        stats = await fs.stat(filePath);
    } catch (err) {
        const code = errorCode(err);
        return code === 'EACCES' || code === 'EPERM' ? 'folder-blocked' : 'missing';
    }
    if (!stats.isFile()) return 'not-a-file';
    try {
        await fs.access(filePath, fs.constants.R_OK);
        return 'ok';
    } catch {
        return 'unreadable';
    }
}

export type LogDirAccess = 'ok' | 'missing' | 'folder-blocked' | 'unreadable' | 'not-a-folder';

/** Same for a logs folder (plugin base path): it must be listable and traversable. */
export async function checkLogDirAccess(dirPath: string): Promise<LogDirAccess> {
    let stats: Awaited<ReturnType<typeof fs.stat>>;
    try {
        stats = await fs.stat(dirPath);
    } catch (err) {
        const code = errorCode(err);
        return code === 'EACCES' || code === 'EPERM' ? 'folder-blocked' : 'missing';
    }
    if (!stats.isDirectory()) return 'not-a-folder';
    try {
        await fs.access(dirPath, fs.constants.R_OK | fs.constants.X_OK);
        return 'ok';
    } catch {
        return 'unreadable';
    }
}
