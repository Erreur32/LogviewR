/**
 * One open file of a live tail: gives the lines added since the last look, each one once and whole.
 * It stays open through a log rotation: the program that writes keeps its renamed file for a while,
 * until it is told to open the new one.
 */

import type { Stats } from 'node:fs';
import type { FileHandle } from 'node:fs/promises';

/** Read at once; a longer line is cut there */
const CHUNK_BYTES = 1024 * 1024;
const NEWLINE = 0x0a;

/** False to stop reading */
export type LineSink = (line: string, lineNumber: number) => Promise<boolean>;

export class FollowedFile {
    private quietSince = Date.now();

    constructor(
        private readonly handle: FileHandle,
        private readonly stats: Pick<Stats, 'dev' | 'ino'>,
        private position = 0,
        private lineNumber = 0
    ) {}

    /** From the end of what is there: a last line still being written is given once whole */
    static async atEnd(handle: FileHandle, stats: Stats, lineNumber: number): Promise<FollowedFile> {
        const start = Math.max(0, stats.size - CHUNK_BYTES);
        const { buffer, bytesRead } = await handle.read(Buffer.alloc(stats.size - start), 0, stats.size - start, start).catch(async (error: unknown) => {
            await handle.close();
            throw error;
        });
        const newline = buffer.subarray(0, bytesRead).lastIndexOf(NEWLINE);
        const position = newline === -1 && start > 0 ? stats.size : start + newline + 1;
        return new FollowedFile(handle, stats, position, lineNumber);
    }

    isSame({ dev, ino }: Pick<Stats, 'dev' | 'ino'>): boolean {
        return this.stats.dev === dev && this.stats.ino === ino;
    }

    quietFor(ms: number): boolean {
        return Date.now() - this.quietSince > ms;
    }

    /** `ended`: nothing more will be written, an unfinished last line is given too */
    async readNew(sink: LineSink, ended = false): Promise<void> {
        const { size } = await this.handle.stat();
        if (size < this.position) { // emptied (copytruncate)
            this.position = 0;
            this.lineNumber = 0;
        }
        while (this.position < size) {
            const { buffer, bytesRead } = await this.handle.read(Buffer.alloc(Math.min(CHUNK_BYTES, size - this.position)), 0, undefined, this.position);
            const newline = buffer.subarray(0, bytesRead).lastIndexOf(NEWLINE);
            const cut = newline === -1 && (bytesRead === CHUNK_BYTES || ended);
            if (bytesRead === 0 || (newline === -1 && !cut)) return;
            const text = buffer.toString('utf8', 0, cut ? bytesRead : newline);
            for (const line of text.split('\n')) {
                if (!await sink(line.endsWith('\r') ? line.slice(0, -1) : line, ++this.lineNumber)) return;
            }
            this.position += cut ? bytesRead : newline + 1;
            this.quietSince = Date.now();
        }
    }

    close(): Promise<void> {
        return this.handle.close();
    }
}
