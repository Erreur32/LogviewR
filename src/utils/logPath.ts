/**
 * How the path of a log is written on screen. A log received from another machine is named by a
 * reference, /@remote/<machine>/<stream>/<name>.<day>: only its name and its day mean something to the reader.
 */

const RECEIVED_RE = /^\/@remote\/[^/]+\/[^/]+\/([^/]+)\.(\d{4})(\d{2})(\d{2})$/;

/** One day of a log sent by another machine: today's is live, it is no rotated copy */
export const isReceivedLog = (path: string): boolean => RECEIVED_RE.test(path);

/** Path to show: without the Docker /host prefix, or the name and the day of a received log */
export function displayPath(path: string): string {
    const received = RECEIVED_RE.exec(path);
    if (!received) return path.replace(/^\/host/, '');
    const [, name, year, month, day] = received;
    return `${name} (${year}-${month}-${day})`;
}

/** File name to show, without its directory */
export const logFileName = (path: string): string => displayPath(path).split('/').pop() || path;
