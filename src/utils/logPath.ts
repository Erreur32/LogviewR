/**
 * How the path of a log is written on screen. A log received from another machine is named by a
 * reference, /@remote/<machine>/<stream>/<name>.<day>: only its name and its day mean something to the reader.
 */

const RECEIVED_RE = /^\/@remote\/[^/]+\/[^/]+\/([^/]+)\.(\d{4})(\d{2})(\d{2})$/;

/** One day of a log sent by another machine: today's is live, it is no rotated copy */
export const isReceivedLog = (path: string): boolean => RECEIVED_RE.test(path);

/** A received log whatever the day, /@remote/<machine>/<stream>/<name>: opens on its latest day */
const ANY_DAY_RE = /^\/@remote\/[^/]+\/[0-9a-f]{16}\/([^/]+)$/;
/** Custom regex of a log of another machine: /@remote/<machine><path there> */
const MACHINE_PATH_RE = /^\/@remote\/[0-9a-f]{16}(\/.+)$/;

/** What names a log from one day to the next: a received one has a new reference every day */
export const logKey = (path: string): string => isReceivedLog(path) ? path.replace(/\.\d{8}$/, '') : path;

/** Newest first, and a key is found on its latest day. A past day is only opened when it is asked. */
export function findLog<T extends { path: string }>(files: T[], path: string): T | undefined {
    const exact = files.find((file) => file.path === path);
    if (exact || isReceivedLog(path)) return exact;
    return files
        .filter((file) => isReceivedLog(file.path) && logKey(file.path) === path)
        .sort((a, b) => b.path.localeCompare(a.path))[0];
}

/** How to keep a log to open it again later: its key when it is on its latest day, else that very day */
export function lastingPath(files: { path: string }[], path: string): string {
    const key = logKey(path);
    return findLog(files, key)?.path === path ? key : path;
}

/** Path to show: without the Docker /host prefix, or the name and the day of a received log */
export function displayPath(path: string): string {
    const received = RECEIVED_RE.exec(path);
    if (!received) return (ANY_DAY_RE.exec(path) ?? MACHINE_PATH_RE.exec(path))?.[1] ?? path.replace(/^\/host/, '');
    const [, name, year, month, day] = received;
    return `${name} (${year}-${month}-${day})`;
}

/** File name to show, without its directory */
export const logFileName = (path: string): string => displayPath(path).split('/').pop() || path;
