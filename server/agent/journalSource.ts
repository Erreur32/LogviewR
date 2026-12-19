/** Reads the systemd journal, the only system log of many machines. */

import { spawn } from 'node:child_process';
import { redact } from './redact.js';
import { type Block, CHUNK_BYTES, type Source } from './source.js';

/** Asked to journalctl, and the only ones sent */
const FIELDS = ['MESSAGE', 'PRIORITY', '_HOSTNAME', '_SYSTEMD_UNIT', 'SYSLOG_IDENTIFIER', '_COMM', '_PID'];
const FIRST_READ_LINES = 10_000;
const INTERVAL_MS = 5_000;
const TIMEOUT_MS = 30_000;

/** Set by the journal itself, never by the program that wrote the entry: always short */
const TRUSTED_FIELDS = ['_HOSTNAME', '_SYSTEMD_UNIT', '_COMM', '_PID'];
const NOT_COPIED = '[logviewr-agent] message too long, not copied';

/** Binary messages come as a list of bytes, and several messages in one entry as a list of them */
function textOf(message: unknown[]): string {
    if (message.every((item) => typeof item === 'number')) return Buffer.from(message as number[]).toString('utf8');
    return message.map((item) => {
        if (Array.isArray(item)) return textOf(item);
        return typeof item === 'string' ? item : NOT_COPIED;
    }).join(' ');
}

/** One entry without the bookkeeping fields, or null when it is not one */
function toLine(text: string): { line: string; cursor: string } | null {
    try {
        const entry = JSON.parse(text) as Record<string, unknown>;
        if (typeof entry.__CURSOR !== 'string') return null;
        const kept = Object.fromEntries(['__REALTIME_TIMESTAMP', ...FIELDS].filter((name) => name in entry).map((name) => [name, entry[name]]));
        if (Array.isArray(kept.MESSAGE)) kept.MESSAGE = textOf(kept.MESSAGE);
        if (kept.MESSAGE === null) kept.MESSAGE = NOT_COPIED; // those too long come as null
        if (typeof kept.MESSAGE === 'string') kept.MESSAGE = redact(kept.MESSAGE);
        return { line: JSON.stringify(kept), cursor: entry.__CURSOR };
    } catch {
        return null;
    }
}

export class JournalSource implements Source {
    readonly pluginId = 'host-system';
    readonly logType = 'journald';
    readonly originPath = '/journald/system';
    private nextRead = 0;

    constructor(private readonly command = '/usr/bin/journalctl') {}

    async read(cursor: unknown): Promise<Block | null> {
        if (Date.now() < this.nextRead) return null;
        const from = typeof cursor === 'string' ? `--after-cursor=${cursor}` : `--lines=${FIRST_READ_LINES}`;
        const { text, more } = await this.run(FIELDS, from);
        if (more && text === '') return this.skipFirst(from);
        if (!more) this.nextRead = Date.now() + INTERVAL_MS;
        const entries = text.split('\n').map(toLine).filter((entry) => entry !== null);
        const last = entries.at(-1);
        return last ? { lines: Buffer.from(`${entries.map(({ line }) => line).join('\n')}\n`), cursor: last.cursor } : null;
    }

    /** An entry larger than a block: its message is left out, or it would hold back all those after it. */
    private async skipFirst(from: string): Promise<Block> {
        const { text } = await this.run(TRUSTED_FIELDS, from);
        const entry = toLine(text.slice(0, text.indexOf('\n')));
        if (!entry) throw new Error('Journal entry too large, and it cannot be skipped');
        return { lines: Buffer.from(`${JSON.stringify({ ...JSON.parse(entry.line), MESSAGE: NOT_COPIED })}\n`), cursor: entry.cursor };
    }

    /** Stops journalctl once there is enough for a block: the cursor says where to go on. */
    private run(fields: string[], from: string): Promise<{ text: string; more: boolean }> {
        const args = ['--no-pager', '--quiet', '--output=json', `--output-fields=${fields.join(',')}`, from];
        return new Promise((resolve, reject) => {
            const child = spawn(this.command, args, { stdio: ['ignore', 'pipe', 'ignore'], env: { LC_ALL: 'C' }, timeout: TIMEOUT_MS });
            const parts: Buffer[] = [];
            let size = 0;
            let more = false;
            child.stdout.on('data', (part: Buffer) => {
                if (more) return;
                parts.push(part);
                size += part.length;
                more = size >= CHUNK_BYTES;
                if (more) child.kill();
            });
            child.once('error', reject);
            child.once('close', (code) => {
                const text = Buffer.concat(parts).toString('utf8');
                if (code === 0 || more) resolve({ text: text.slice(0, text.lastIndexOf('\n') + 1), more });
                else reject(new Error(`journalctl stopped (code ${code})`));
            });
        });
    }
}
