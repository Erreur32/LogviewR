/**
 * Follows a log file through its rotations. The file is known by its inode and a hash of its
 * start: renamed, it is read to its end before the new one; truncated, it is read from the start.
 */

import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { redact } from './redact.js';
import { type Block, CHUNK_BYTES, marker, type Source } from './source.js';

const FIRST_READ_BYTES = 50 * 1024 * 1024;
const HEAD_BYTES = 256;
/** A program may still write in a file just renamed: it is left once quiet for this long */
const QUIET_MS = 30_000;
/** Two writes closer than the clock of the file system leave the same date: a newer file is always read */
const SETTLED_MS = 1_000;
const NEWLINE = 0x0a;

interface FileCursor {
    dev: number;
    ino: number;
    offset: number;
    headBytes: number;
    head: string;
}

interface OpenFile {
    fd: number;
    stat: fs.Stats;
}

/** Opens a regular file at this exact place: a link, anywhere in the path, is refused. */
function openExact(file: string): OpenFile {
    const { O_NOFOLLOW, O_NONBLOCK, O_RDONLY } = fs.constants;
    const fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    try {
        const stat = fs.fstatSync(fd);
        if (!stat.isFile()) throw new Error(`Not a regular file: ${file}`);
        if (fs.readlinkSync(`/proc/self/fd/${fd}`) !== file) throw new Error(`Reached through a link: ${file}`);
        return { fd, stat };
    } catch (error) {
        fs.closeSync(fd);
        throw error;
    }
}

function readAt(fd: number, offset: number, wanted: number): Buffer {
    // No larger than what is there: most logs have nothing new, and memory is slow to clear
    const length = Math.max(0, Math.min(wanted, fs.fstatSync(fd).size - offset));
    const buffer = Buffer.alloc(length);
    let done = 0;
    while (done < length) {
        const read = fs.readSync(fd, buffer, done, length - done, offset + done);
        if (read === 0) break;
        done += read;
    }
    return buffer.subarray(0, done);
}

const hashHead = (fd: number, bytes: number): string => createHash('sha256').update(readAt(fd, 0, bytes)).digest('hex');

const isSame = (stat: fs.Stats, cursor: FileCursor): boolean => stat.dev === cursor.dev && stat.ino === cursor.ino;

/** Changes with any write, truncation or replacement of the file */
const stateOf = (stat: fs.Stats, { offset, head }: FileCursor): string => [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs, offset, head].join(' ');

function cursorAt({ fd, stat }: OpenFile, offset: number): FileCursor {
    const headBytes = Math.min(HEAD_BYTES, offset);
    return { dev: stat.dev, ino: stat.ino, offset, headBytes, head: hashHead(fd, headBytes) };
}

/** Bytes kept as they are, whatever their encoding; the receiver refuses NUL bytes */
const clean = (lines: Buffer): Buffer => Buffer.from(redact(lines.toString('latin1').replaceAll('\0', '')), 'latin1');

/** `closed`: nothing more will be written, an unfinished last line is sent too. */
function readLines(file: OpenFile, offset: number, closed = false): Block | null {
    const chunk = readAt(file.fd, offset, CHUNK_BYTES);
    const end = chunk.lastIndexOf(NEWLINE) + 1;
    if (end > 0) return { lines: clean(chunk.subarray(0, end)), cursor: cursorAt(file, offset + end) };
    if (chunk.length === 0 || (chunk.length < CHUNK_BYTES && !closed)) return null;
    return { lines: Buffer.concat([clean(chunk), Buffer.from('\n')]), cursor: cursorAt(file, offset + chunk.length) };
}

/** From a place where lines are missing: the marker comes first. */
function readAfterLoss(file: OpenFile, offset: number, text: string): Block {
    const block = readLines(file, offset);
    return { lines: Buffer.concat([marker(text), block?.lines ?? Buffer.alloc(0)]), cursor: block?.cursor ?? cursorAt(file, offset) };
}

export class FileSource implements Source {
    /** Kept open, so that a file renamed, compressed or deleted can still be read to its end */
    private held: OpenFile | null = null;
    /** State of the file, and place in it, when there was nothing new */
    private idle = '';

    constructor(readonly pluginId: string, readonly logType: string, readonly originPath: string) {}

    async read(cursor: unknown): Promise<Block | null> {
        const from = cursor as FileCursor | null;
        if (from && this.idle !== '' && this.idle === this.stateNow(from)) return null;
        const current = this.openCurrent();
        try {
            const block = this.next(current, from);
            const settled = !block && from && current && isSame(current.stat, from) && Date.now() - current.stat.mtimeMs > SETTLED_MS;
            this.idle = settled ? stateOf(current.stat, from) : '';
            return block;
        } finally {
            if (current && current !== this.held) fs.closeSync(current.fd);
        }
    }

    private stateNow(cursor: FileCursor): string | null {
        const stat = fs.lstatSync(this.originPath, { throwIfNoEntry: false });
        return stat ? stateOf(stat, cursor) : null;
    }

    /** The log is not followed any more: a deleted file kept open would still take its room */
    close(): void {
        if (this.held) fs.closeSync(this.held.fd);
        this.held = null;
    }

    private next(current: OpenFile | null, cursor: FileCursor | null): Block | null {
        if (!cursor) return current && this.first(this.hold(current));
        if (current && isSame(current.stat, cursor)) return this.follow(this.hold(current), cursor);

        const previous = this.findPrevious(cursor);
        if (previous) {
            const rest = readLines(previous, cursor.offset);
            if (rest) return rest;
            const quiet = Date.now() - fs.fstatSync(previous.fd).mtimeMs > QUIET_MS;
            if (!current || current.stat.size === 0 || !quiet) return null;
            const unfinished = readLines(previous, cursor.offset, true);
            if (unfinished) return unfinished;
            return readLines(this.hold(current), 0);
        }
        return current && readAfterLoss(this.hold(current), 0, 'lines lost: the previous file is gone');
    }

    private first(file: OpenFile): Block | null {
        const { size } = file.stat;
        if (size <= FIRST_READ_BYTES) return readLines(file, 0);
        const start = size - FIRST_READ_BYTES;
        // From the byte before: a line that starts right there is kept
        const offset = start + Math.max(0, readAt(file.fd, start - 1, CHUNK_BYTES).indexOf(NEWLINE));
        return readAfterLoss(file, offset, `first ${Math.round(offset / 1024 / 1024)} MB not copied`);
    }

    private follow(file: OpenFile, cursor: FileCursor): Block | null {
        const truncated = file.stat.size < cursor.offset || hashHead(file.fd, cursor.headBytes) !== cursor.head;
        return truncated ? readAfterLoss(file, 0, 'file truncated, its last lines may be missing') : readLines(file, cursor.offset);
    }

    private openCurrent(): OpenFile | null {
        try {
            return openExact(this.originPath);
        } catch (error) {
            // Between the two steps of a rotation
            if ((error as NodeJS.ErrnoException).code === 'ENOENT' && this.held) return null;
            throw error;
        }
    }

    private hold(file: OpenFile): OpenFile {
        this.close();
        this.held = file;
        return file;
    }

    private findPrevious(cursor: FileCursor): OpenFile | null {
        if (this.held && isSame(this.held.stat, cursor)) return this.held;
        if (cursor.headBytes === 0) return null; // nothing read of it: the inode alone could be the one of another file
        const dir = path.dirname(this.originPath);
        for (const name of fs.readdirSync(dir)) {
            const file = path.join(dir, name);
            const stat = fs.lstatSync(file, { throwIfNoEntry: false });
            if (!stat?.isFile() || !isSame(stat, cursor) || stat.size < cursor.offset) continue;
            const opened = openExact(file);
            if (isSame(opened.stat, cursor) && hashHead(opened.fd, cursor.headBytes) === cursor.head) return this.hold(opened);
            fs.closeSync(opened.fd);
        }
        return null;
    }
}
