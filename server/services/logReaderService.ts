/**
 * Log Reader Service
 * 
 * Service for reading log files with streaming support
 * Handles log rotation, compressed files, and memory-efficient reading
 */

import * as fs from 'node:fs/promises';
import * as fsSync from 'node:fs';
import { createInterface } from 'readline';
import * as zlib from 'node:zlib';
import * as path from 'node:path';
import { pipeline } from 'stream/promises';
import type { Readable } from 'node:stream';
import { FollowedFile, type LineSink } from './followedFile.js';
import { isReceivedArchive } from './remoteLogStore.js';

export interface FileInfo {
    path: string;
    size: number;
    modified: Date;
    exists: boolean;
    readable: boolean;
    compressed?: boolean;
    rotated?: boolean;
}

/** Tells whether the real path of an opened file may be read (see openedPathCheck in logPathGuard.ts) */
export type PathCheck = (realPath: string) => boolean;

export interface ReadLogOptions {
    maxLines?: number;
    fromLine?: number;
    follow?: boolean;
    encoding?: BufferEncoding;
    readCompressed?: boolean; // Enable reading compressed files (.gz)
    /** Aborting it stops a read early; in follow mode it closes the watcher/poller and resolves the stream. */
    signal?: AbortSignal;
    /** Tested on the real path of each file opened; when false, the read fails with LogFileRefusedError */
    isAllowedPath?: PathCheck;
    /** readLastLines on a plain file: stops once the lines kept reach this size, even with fewer lines */
    maxBytes?: number;
}

/** A page of a log, in file order */
export interface LogPage {
    lines: string[];
    /** Pass it as `before` to read the lines just before this page; null when the log starts here */
    olderCursor: string | null;
}

export interface LogPageOptions extends ReadLogOptions {
    maxLines: number;
    /** `olderCursor` of the page already read */
    before?: string;
}

/** Position of a page: the file it was read from, and an offset (a line number in a .gz) */
interface LogCursor {
    ino: number;
    position: number;
}

/** The log was rotated or emptied since the page before: its older lines are no longer where they were */
export class LogCursorExpiredError extends Error {
    constructor() {
        super('This log changed since it was opened, reload it');
        this.name = 'LogCursorExpiredError';
    }
}

function parseCursor(text: string): LogCursor {
    const match = /^(\d{1,20}):(\d{1,15})$/.exec(text);
    if (!match) throw new LogCursorExpiredError();
    return { ino: Number(match[1]), position: Number(match[2]) };
}

/** Missing, unreadable or damaged log: shown as empty, not as a failure */
function isUnreadableLog(error: unknown): boolean {
    return ['EACCES', 'EPERM', 'ENOENT', 'Z_DATA_ERROR'].includes((error as NodeJS.ErrnoException | null)?.code ?? '');
}

/** Lines sent at most when a stream starts (backlog), whatever the request asks. */
export const STREAM_BACKLOG_MAX_LINES = 10_000;

export interface LogLine {
    line: string;
    lineNumber: number;
    filePath: string;
}

const CHUNK_BYTES = 1024 * 1024;

/** A file renamed by a rotation is left once nothing was added to it for this long */
const ROTATED_QUIET_MS = 30_000;

/** Longest line kept by the backward reader; the rest of a longer one is dropped */
const MAX_LINE_BYTES = 1024 * 1024;

/**
 * Reads the complete lines between `from` and `to` (bytes). Returns them with the offset right
 * after the last newline consumed; a trailing partial line is left for the next read. With
 * `skipFirst`, the first line is dropped (the read started in the middle of a line).
 */
export async function readCompleteLines(
    filePath: string,
    from: number,
    to: number,
    skipFirst = false,
    isAllowedPath?: PathCheck
): Promise<{ lines: string[]; end: number }> {
    const lines: string[] = [];
    let end = from;
    let skip = skipFirst;
    const { handle } = await openLogFile(filePath, isAllowedPath);
    try {
        let pos = from;
        let carry: Buffer = Buffer.alloc(0);
        while (pos < to) {
            const buf = Buffer.alloc(Math.min(CHUNK_BYTES, to - pos));
            const { bytesRead } = await handle.read(buf, 0, buf.length, pos);
            if (bytesRead === 0) break;
            pos += bytesRead;
            const data = carry.length > 0 ? Buffer.concat([carry, buf.subarray(0, bytesRead)]) : buf.subarray(0, bytesRead);
            let start = 0;
            let nl = data.indexOf(0x0a, start);
            while (nl !== -1) {
                if (skip) {
                    skip = false;
                } else {
                    let line = data.toString('utf8', start, nl);
                    if (line.endsWith('\r')) line = line.slice(0, -1);
                    if (line.length > 0) lines.push(line);
                }
                start = nl + 1;
                nl = data.indexOf(0x0a, start);
            }
            end = pos - (data.length - start);
            carry = Buffer.from(data.subarray(start));
        }
    } finally {
        await handle.close();
    }
    return { lines, end };
}

/** The file behind the path is not one the caller may read (the path became a link, or a special file) */
export class LogFileRefusedError extends Error {
    constructor() {
        super('This file is outside the log directories configured for this plugin');
        this.name = 'LogFileRefusedError';
    }
}

/**
 * Opens a log file, then checks the file really opened: a check on the path alone can be
 * bypassed by replacing the file with a link between the check and the opening.
 */
export async function openLogFile(filePath: string, isAllowedPath?: PathCheck): Promise<{ handle: fs.FileHandle; stats: fsSync.Stats }> {
    // O_NONBLOCK: opening a named pipe would otherwise wait for a writer
    const handle = await fs.open(filePath, fsSync.constants.O_RDONLY | fsSync.constants.O_NONBLOCK);
    try {
        const stats = await handle.stat();
        if (!stats.isFile() || (isAllowedPath && !isAllowedPath(await fs.readlink(`/proc/self/fd/${handle.fd}`)))) {
            throw new LogFileRefusedError();
        }
        return { handle, stats };
    } catch (error) {
        await handle.close();
        throw error;
    }
}

/**
 * Opens a log file for reading, decompressed when it is a .gz. The caller must always call
 * `destroy`: leaving a read early, or a gunzip error, would otherwise keep the file open.
 */
export async function openLogStream(
    filePath: string,
    gzip: boolean,
    encoding: BufferEncoding,
    isAllowedPath?: PathCheck
): Promise<{ stream: Readable; destroy: () => void; ino: number }> {
    const { handle, stats: { ino } } = await openLogFile(filePath, isAllowedPath);
    if (!gzip) {
        const stream = handle.createReadStream({ encoding });
        return { stream, destroy: () => stream.destroy(), ino };
    }
    const source = handle.createReadStream();
    const gunzip = zlib.createGunzip();
    // pipe() does not forward errors: unhandled, one on the source would end the process
    source.on('error', (error) => gunzip.destroy(error));
    source.pipe(gunzip);
    return { stream: gunzip, destroy: () => { source.destroy(); gunzip.destroy(); }, ino };
}

/**
 * Service for reading log files efficiently
 */
export class LogReaderService {
    private readonly MAX_BUFFER_SIZE = 1000; // Maximum lines to keep in memory
    private readonly DEFAULT_ENCODING: BufferEncoding = 'utf8';

    /**
     * Get file information
     */
    async getFileInfo(filePath: string): Promise<FileInfo> {
        try {
            const stats = await fs.stat(filePath);
            const compressed = this.isCompressed(filePath);
            
            // Readable: a regular file (not a directory, a pipe...) with the right permissions
            let readable = stats.isFile();
            try {
                await fs.access(filePath, fs.constants.R_OK);
            } catch (accessError: any) {
                if (accessError.code === 'EACCES' || accessError.code === 'EPERM') {
                    readable = false;
                }
            }
            
            // Note: We don't validate gzip files here to avoid performance issues
            // Corrupted gzip files will be handled gracefully in readLogFile()
            
            return {
                path: filePath,
                size: stats.size,
                modified: stats.mtime,
                exists: true,
                readable,
                compressed,
                rotated: this.isRotated(filePath)
            };
        } catch (error: any) {
            if (error.code === 'ENOENT') {
                return {
                    path: filePath,
                    size: 0,
                    modified: new Date(),
                    exists: false,
                    readable: false
                };
            }
            throw error;
        }
    }

    /**
     * Check if file is compressed
     */
    private isCompressed(filePath: string): boolean {
        const ext = path.extname(filePath).toLowerCase();
        // Check for .gz, .bz2, .xz, or .tar.gz
        return ext === '.gz' || ext === '.bz2' || ext === '.xz' || filePath.toLowerCase().endsWith('.tar.gz');
    }

    /** Only .gz can be read, when the plugin setting is on; always for the past days of received logs */
    private canDecompress(filePath: string, readCompressed: boolean): boolean {
        return (readCompressed || isReceivedArchive(filePath)) && filePath.toLowerCase().endsWith('.gz');
    }

    /**
     * Check if file is rotated
     */
    private isRotated(filePath: string): boolean {
        const basename = path.basename(filePath);
        // Check for rotation patterns: .1, .2, .20240101, etc.
        return /\.[\d]+(\.gz|\.bz2|\.xz)?$/.test(basename);
    }

    /**
     * Read log file lines (non-streaming, for initial load)
     * @param filePath Path to log file
     * @param options Read options
     * @returns Array of log lines
     */
    async readLogFile(filePath: string, options: ReadLogOptions = {}): Promise<LogLine[]> {
        const {
            maxLines = 0, // 0 = no limit (was 1000)
            fromLine = 0,
            encoding = this.DEFAULT_ENCODING,
            readCompressed = false,
            signal,
            isAllowedPath
        } = options;

        const lines: LogLine[] = [];
        let lineNumber = 0;

        try {
            // Check if file exists
            const fileInfo = await this.getFileInfo(filePath);
            if (!fileInfo.exists || !fileInfo.readable) {
                return lines;
            }

            // Only .gz can be read among compressed files, and only when readCompressed is on
            if (fileInfo.compressed && !this.canDecompress(filePath, readCompressed)) {
                return lines;
            }
            const { stream, destroy } = await openLogStream(filePath, fileInfo.compressed === true, encoding, isAllowedPath);

            // Create readline interface
            const rl = createInterface({
                input: stream,
                crlfDelay: Infinity
            });

            // Track if we encountered a decompression error
            let decompressionError: NodeJS.ErrnoException | null = null;
            
            // Listen for errors on the stream before reading
            stream.on('error', (error: NodeJS.ErrnoException) => {
                decompressionError = error;
            });

            // Read lines
            try {
                for await (const line of rl) {
                    // If we had a decompression error, stop reading
                    if (decompressionError || signal?.aborted) {
                        break;
                    }
                    
                    lineNumber++;

                    // Skip lines before fromLine
                    if (lineNumber <= fromLine) {
                        continue;
                    }

                    // Stop if maxLines reached (0 means no limit)
                    if (maxLines > 0 && lines.length >= maxLines) {
                        break;
                    }

                    lines.push({
                        line: line,
                        lineNumber: lineNumber,
                        filePath: filePath
                    });
                }
            } catch (readError: any) {
                // If it's a decompression error, handle it gracefully
                if (readError?.code === 'Z_DATA_ERROR' || decompressionError?.code === 'Z_DATA_ERROR') {
                    // Corrupted gzip - return empty array (already handled above)
                    return lines;
                }
                // Re-throw other errors
                throw readError;
            } finally {
                rl.close();
                destroy();
            }

            // If we had a decompression error, handle it
            if (decompressionError) {
                if (decompressionError.code === 'Z_DATA_ERROR') {
                    // Corrupted gzip - return empty array
                    return lines;
                }
                // Other stream errors should be thrown
                throw decompressionError;
            }

            return lines;
        } catch (error: any) {
            // Handle specific errors gracefully
            if (error?.code === 'Z_DATA_ERROR') {
                // Corrupted gzip - return empty array instead of throwing
                return lines;
            }
            if (error?.code === 'EACCES' || error?.code === 'EPERM' || error?.code === 'ENOENT') {
                return lines;
            }
            console.error(`[LogReaderService] Unexpected error reading file ${filePath}:`, error);
            throw error;
        }
    }

    /**
     * Read the last N lines of a log file (tail).
     * For uncompressed files: reads from the end of the file in chunks (O(1) memory for large files).
     * For compressed files (.gz): must decompress from start (no random access in gzip).
     * @param filePath Path to log file
     * @param maxLines Maximum number of lines to return (from the end)
     * @param options Read options
     * @returns Array of log lines (last maxLines)
     */
    async readLastLines(filePath: string, maxLines: number, options: ReadLogOptions = {}): Promise<LogLine[]> {
        return (await this.readTail(filePath, maxLines, options)).lines;
    }

    /** Same, and whether a limit left older lines out */
    async readTail(filePath: string, maxLines: number, options: ReadLogOptions = {}): Promise<{ lines: LogLine[]; cut: boolean }> {
        const { encoding = this.DEFAULT_ENCODING, isAllowedPath, maxBytes } = options;
        const nothing = { lines: [], cut: false };
        if (maxLines <= 0) return nothing;

        try {
            const fileInfo = await this.getFileInfo(filePath);
            if (!fileInfo.exists || !fileInfo.readable) return nothing;

            // Compressed files: no random access, must stream from start (keep original behavior)
            if (fileInfo.compressed) {
                const { lines } = await this.readLastLinesStreaming(filePath, maxLines, options);
                return { lines, cut: (lines[0]?.lineNumber ?? 1) > 1 };
            }

            // Uncompressed: read from end efficiently (O(chunk size) memory, not O(file size))
            const { lines, start } = await this.readBackward(filePath, maxLines, encoding, isAllowedPath, undefined, maxBytes);
            return { lines: lines.map((line, i) => ({ line, lineNumber: i + 1, filePath })), cut: start > 0 };
        } catch (error) {
            if (isUnreadableLog(error)) return nothing;
            throw error;
        }
    }

    /**
     * Read one page of a log for the Log Viewer: its latest lines, or the ones just before a
     * previous page. The cursor is a position in the file, so lines added meanwhile shift nothing.
     */
    async readLogPage(filePath: string, options: LogPageOptions): Promise<LogPage> {
        try {
            return await this.readPageOrThrow(filePath, options);
        } catch (error) {
            if (isUnreadableLog(error)) return { lines: [], olderCursor: null };
            throw error;
        }
    }

    private async readPageOrThrow(filePath: string, options: LogPageOptions): Promise<LogPage> {
        const { maxLines, before, encoding = this.DEFAULT_ENCODING, isAllowedPath } = options;
        const cursor = before === undefined ? undefined : parseCursor(before);
        const fileInfo = await this.getFileInfo(filePath);
        if (fileInfo.compressed) {
            // No random access in gzip: the cursor is a line number, the archive is read from its start
            const { lines: kept, ino } = await this.readLastLinesStreaming(filePath, maxLines, options, cursor);
            const first = kept[0]?.lineNumber ?? 1;
            return { lines: kept.map(({ line }) => line), olderCursor: first > 1 ? `${ino}:${first}` : null };
        }
        const { lines, start, ino } = await this.readBackward(filePath, maxLines, encoding, isAllowedPath, cursor);
        return { lines, olderCursor: start > 0 ? `${ino}:${start}` : null };
    }

    /**
     * Read last N lines by streaming from start (used for compressed files, no random access).
     * With `before`, the last N lines before that one.
     */
    private async readLastLinesStreaming(filePath: string, maxLines: number, options: ReadLogOptions, before?: LogCursor): Promise<{ lines: LogLine[]; ino: number }> {
        const { encoding = this.DEFAULT_ENCODING, readCompressed = false, isAllowedPath, maxBytes = Infinity } = options;
        const sliding: LogLine[] = [];
        let slidingChars = 0;
        let lineNumber = 0;
        const dropOldest = (count: number): void => {
            for (const dropped of sliding.splice(0, count)) slidingChars -= dropped.line.length;
        };

        const fileInfo = await this.getFileInfo(filePath);
        if (!fileInfo.exists || !fileInfo.readable) return { lines: [], ino: 0 };

        if (fileInfo.compressed && !this.canDecompress(filePath, readCompressed)) return { lines: [], ino: 0 };
        const { stream, destroy, ino } = await openLogStream(filePath, fileInfo.compressed === true, encoding, isAllowedPath);
        if (before && before.ino !== ino) {
            destroy();
            throw new LogCursorExpiredError();
        }

        const rl = createInterface({ input: stream, crlfDelay: Infinity });
        try {
            for await (const line of rl) {
                lineNumber++;
                if (before && lineNumber >= before.position) break;
                const kept = line.length > MAX_LINE_BYTES ? line.slice(0, MAX_LINE_BYTES) : line;
                sliding.push({ line: kept, lineNumber, filePath });
                slidingChars += kept.length;
                // Trim in batches: shift() per line is O(n) on large arrays
                if (sliding.length >= maxLines * 2) dropOldest(sliding.length - maxLines);
                if (slidingChars >= maxBytes * 2) dropOldest(this.linesOver(sliding, slidingChars - maxBytes));
            }
        } finally {
            rl.close();
            destroy();
        }
        return { lines: sliding.slice(-maxLines), ino };
    }

    /** How many of the oldest lines to drop to free this many characters, the last line always kept */
    private linesOver(lines: LogLine[], excess: number): number {
        let count = 0;
        for (let freed = 0; freed < excess && count < lines.length - 1; count++) freed += lines[count].line.length;
        return count;
    }

    /**
     * The maxLines lines ending at `before` (end of the file by default), and the offset where they
     * start, for a file that is not compressed. Reads backwards in 64 KB chunks,
     * so memory stays O(chunk) whatever the file size. Works on bytes: a line (or a multi-byte
     * character) cut by a chunk boundary is joined before decoding, and each byte is read once.
     */
    private async readBackward(
        filePath: string,
        maxLines: number,
        encoding: BufferEncoding,
        isAllowedPath?: PathCheck,
        before?: LogCursor,
        maxBytes = Infinity
    ): Promise<{ lines: string[]; start: number; ino: number }> {
        const CHUNK_SIZE = 65536; // 64 KB
        const { handle: fd, stats: { size, ino } } = await openLogFile(filePath, isAllowedPath);
        const readEnd = before?.position ?? size;
        const reversed: string[] = [];
        let firstLineStart = readEnd;
        let keptBytes = 0;
        const enough = (): boolean => reversed.length >= maxLines || keptBytes >= maxBytes;
        // Pieces, in file order, of the line whose start is not read yet
        let pieces: Buffer[] = [];
        let pieceBytes = 0;
        const addPiece = (piece: Buffer): void => {
            pieces.unshift(piece);
            pieceBytes += piece.length;
            // Over the limit: drop the end of the line, its start (date, level) is what matters
            while (pieceBytes > MAX_LINE_BYTES && pieces.length > 1) pieceBytes -= pieces.pop()!.length;
        };
        const takeLine = (): string => {
            const line = Buffer.concat(pieces).toString(encoding);
            pieces = [];
            keptBytes += pieceBytes;
            pieceBytes = 0;
            return line.endsWith('\r') ? line.slice(0, -1) : line;
        };

        try {
            if (before && (before.ino !== ino || before.position > size)) throw new LogCursorExpiredError();
            let pos = readEnd;
            while (pos > 0 && !enough()) {
                const start = Math.max(0, pos - CHUNK_SIZE);
                const chunk = Buffer.alloc(pos - start);
                const { bytesRead } = await fd.read(chunk, 0, chunk.length, start);
                let end = bytesRead;
                // The newline ending the part read terminates the last line, it does not start an empty one
                if (pos === readEnd && end > 0 && chunk[end - 1] === 0x0a) end--;
                let nl = end > 0 ? chunk.lastIndexOf(0x0a, end - 1) : -1;
                while (nl !== -1 && !enough()) {
                    addPiece(chunk.subarray(nl + 1, end));
                    reversed.push(takeLine());
                    firstLineStart = start + nl + 1;
                    end = nl;
                    nl = end > 0 ? chunk.lastIndexOf(0x0a, end - 1) : -1;
                }
                addPiece(chunk.subarray(0, end));
                pos = start;
            }
            // Start of the file reached: what is left is the first line
            if (pos === 0 && !enough()) {
                if (pieceBytes > 0) reversed.push(takeLine());
                firstLineStart = 0;
            }

            return { lines: reversed.reverse(), start: firstLineStart, ino };
        } finally {
            await fd.close();
        }
    }

    /**
     * Stream log file lines (for real-time following)
     * @param filePath Path to log file
     * @param callback Callback for each line; when it returns a promise, reading waits for it
     * @param options Stream options
     */
    async streamLogFile(
        filePath: string,
        callback: (line: LogLine) => unknown,
        options: ReadLogOptions = {}
    ): Promise<void> {
        const {
            follow = false,
            encoding = this.DEFAULT_ENCODING,
            fromLine = 0,
            readCompressed = false,
            signal,
            isAllowedPath
        } = options;

        try {
            // Check if file exists
            const fileInfo = await this.getFileInfo(filePath);
            if (!fileInfo.exists || !fileInfo.readable) {
                throw new Error(`File not found or not readable: ${filePath}`);
            }

            // Compressed files cannot be followed in real-time (they must be fully decompressed)
            if (fileInfo.compressed && follow) {
                // For compressed files, just read all lines (no follow mode)
                const allLines = await this.readLogFile(filePath, {
                    maxLines: STREAM_BACKLOG_MAX_LINES,
                    fromLine: 0,
                    encoding,
                    readCompressed,
                    signal,
                    isAllowedPath
                });

                for (const logLine of allLines) {
                    if (logLine.lineNumber > fromLine) {
                        await callback(logLine);
                    }
                }
                return;
            }

            let lineNumber = 0;

            // Read existing lines first (if fromLine > 0)
            if (fromLine > 0) {
                const existingLines = await this.readLogFile(filePath, {
                    maxLines: STREAM_BACKLOG_MAX_LINES,
                    fromLine: 0,
                    encoding,
                    readCompressed,
                    signal,
                    isAllowedPath
                });

                for (const logLine of existingLines) {
                    if (logLine.lineNumber > fromLine) {
                        await callback(logLine);
                    }
                }

                lineNumber = existingLines.length > 0 ? existingLines[existingLines.length - 1].lineNumber : 0;
            }

            // If follow mode, use tail-like behavior (only for uncompressed files)
            if (follow) {
                // For follow mode, we'll use a polling approach or file watching
                // This is a simplified version - in production, use chokidar or similar
                await this.followFile(filePath, callback, lineNumber, signal, isAllowedPath);
            } else {
                // Read remaining lines
                const remainingLines = await this.readLogFile(filePath, {
                    maxLines: 1000,
                    fromLine: lineNumber,
                    encoding,
                    readCompressed,
                    isAllowedPath
                });

                for (const logLine of remainingLines) {
                    await callback(logLine);
                }
            }
        } catch (error) {
            console.error(`[LogReaderService] Error streaming file ${filePath}:`, error);
            throw error;
        }
    }

    /**
     * Follow file for new lines using fs.watch, with a polling fallback.
     * Each call owns its watcher, timers and open files; they are released when `signal`
     * aborts, which also resolves the returned promise. Without a signal the
     * follow never ends, so every caller must pass one.
     */
    private async followFile(
        filePath: string,
        callback: (line: LogLine) => unknown,
        startLineNumber: number,
        signal?: AbortSignal,
        isAllowedPath?: PathCheck
    ): Promise<void> {
        if (signal?.aborted) return;
        let errorCount = 0;
        const maxErrors = 5;
        const pollInterval = 1000;
        let watcher: fsSync.FSWatcher | null = null;
        let timer: NodeJS.Timeout | null = null;
        let reading = false;
        let pending = false;
        let stopped = false;
        let retry: NodeJS.Timeout | undefined;
        let current: FollowedFile | null = null;
        /** Renamed by a rotation, and maybe still written: the watcher no longer sees it */
        let rotated: FollowedFile | null = null;
        let rotatedTimer: NodeJS.Timeout | undefined;
        let refuse: (error: LogFileRefusedError) => void = () => { /* set once the follow runs */ };

        const deliver: LineSink = async (line, lineNumber) => {
            if (stopped) return false;
            await callback({ line, lineNumber, filePath });
            return !stopped;
        };

        const startPolling = (): void => {
            watcher?.close();
            watcher = null;
            if (!timer && !stopped) timer = setInterval(() => { void readNewLines(); }, pollInterval);
        };

        /** Last look at the renamed file: what it still holds comes before the lines of the new one */
        const leave = async (file: FollowedFile): Promise<void> => {
            try {
                await file.readNew(deliver, true);
            } finally {
                await file.close();
            }
        };

        const readRotated = async (): Promise<void> => {
            await rotated?.readNew(deliver);
            if (!rotated?.quietFor(ROTATED_QUIET_MS)) return;
            const file = rotated;
            rotated = null;
            clearInterval(rotatedTimer);
            await leave(file);
        };

        /** The path now holds another file: it is read from its first byte */
        const switchTo = async (next: FollowedFile): Promise<void> => {
            const older = rotated;
            if (current) rotated = current;
            current = next;
            clearInterval(rotatedTimer);
            if (rotated && !stopped) rotatedTimer = setInterval(() => { void readNewLines(); }, pollInterval);
            if (older && older !== rotated) await leave(older); // rotated twice in a short time
        };

        const readPass = async (): Promise<void> => {
            try {
                const { handle, stats } = await openLogFile(filePath, isAllowedPath);
                if (current?.isSame(stats)) await handle.close();
                else await switchTo(new FollowedFile(handle, stats));
            } catch (error) {
                await current?.readNew(deliver); // between the two steps of a rotation
                if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            }
            await readRotated();
            await current?.readNew(deliver);
            errorCount = 0;
        };

        const closeFiles = (): void => {
            for (const file of [current, rotated]) file?.close().catch(() => { /* already closed */ });
            current = null;
            rotated = null;
        };

        const readNewLines = async (): Promise<void> => {
            // One read at a time per follow; a change during a read triggers one more pass
            if (reading) { pending = true; return; }
            reading = true;
            try {
                do {
                    pending = false;
                    if (!stopped) await readPass();
                } while (pending && !stopped);
            } catch (error) {
                if (error instanceof LogFileRefusedError) {
                    refuse(error);
                    return;
                }
                errorCount++;
                console.error(`[LogReaderService] Error reading file ${filePath}:`, error);
                if (errorCount >= maxErrors && watcher) {
                    console.warn(`[LogReaderService] Too many errors, switching to polling for ${filePath}`);
                    startPolling();
                }
            } finally {
                reading = false;
                if (stopped) closeFiles();
            }
        };

        try {
            const { handle, stats } = await openLogFile(filePath, isAllowedPath);
            current = await FollowedFile.atEnd(handle, stats, startLineNumber);
        } catch (error) {
            if (error instanceof LogFileRefusedError) throw error;
            // Not there yet, or not readable yet: read from its start once it is
        }
        if (signal?.aborted) {
            closeFiles();
            return;
        }

        const attachWatcher = (): void => {
            watcher = fsSync.watch(filePath, (eventType) => {
                if (eventType === 'change') void readNewLines();
                else void reattach();
            });
            watcher.on('error', (error) => {
                console.warn(`[LogReaderService] fs.watch error for ${filePath}, falling back to polling:`, error);
                startPolling();
            });
        };

        /**
         * Log rotation: the watcher stays on the renamed file, so watch the path again. The new
         * file may come later, or be unreadable until its owner is set: retry until it opens.
         */
        const reattach = async (): Promise<void> => {
            watcher?.close();
            watcher = null;
            if (stopped) return;
            try {
                attachWatcher();
            } catch {
                clearTimeout(retry);
                if (!stopped) retry = setTimeout(() => { void reattach(); }, pollInterval);
                return;
            }
            await readNewLines();
        };

        try {
            attachWatcher();
        } catch (error) {
            console.warn(`[LogReaderService] fs.watch not available for ${filePath}, using polling:`, error);
            startPolling();
        }

        return new Promise<void>((resolve, reject) => {
            const release = (): void => {
                stopped = true;
                watcher?.close();
                watcher = null;
                if (timer) clearInterval(timer);
                timer = null;
                clearTimeout(retry);
                clearInterval(rotatedTimer);
                if (!reading) closeFiles(); // else once the read in progress ends
            };
            const stop = (): void => { release(); resolve(); };
            refuse = (error) => { release(); reject(error); };
            if (!signal) return; // never stops (no caller does this)
            if (signal.aborted) stop();
            else signal.addEventListener('abort', stop, { once: true });
        });
    }

    /**
     * Detect log rotation (when a log file is rotated)
     */
    async detectRotation(filePath: string): Promise<string | null> {
        // Check for rotated files: file.log.1, file.log.2.gz, etc.
        const dir = path.dirname(filePath);
        const basename = path.basename(filePath);
        const ext = path.extname(basename);
        const nameWithoutExt = path.basename(basename, ext);

        try {
            const files = await fs.readdir(dir);
            const rotatedFiles = files
                .filter(f => f.startsWith(nameWithoutExt) && f !== basename)
                .sort()
                .reverse(); // Most recent first

            return rotatedFiles.length > 0 ? path.join(dir, rotatedFiles[0]) : null;
        } catch {
            return null;
        }
    }
}

// Export singleton instance
export const logReaderService = new LogReaderService();
