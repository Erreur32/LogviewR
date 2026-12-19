/** Reads the systemd journal, the only system log of many machines. */

import { spawn } from 'node:child_process';
import { redact } from './redact.js';
import { type Block, CHUNK_BYTES, type Source } from './source.js';

/** Asked to journalctl, and the only ones sent */
const FIELDS = ['MESSAGE', 'PRIORITY', '_HOSTNAME', '_SYSTEMD_UNIT', 'SYSLOG_IDENTIFIER', '_COMM', '_PID'];
const FIRST_READ_LINES = 10_000;
const INTERVAL_MS = 5_000;
const TIMEOUT_MS = 30_000;

/** One entry without the bookkeeping fields, or null when it is not one */
function toLine(text: string): { line: string; cursor: string } | null {
    try {
        const entry = JSON.parse(text) as Record<string, unknown>;
        if (typeof entry.__CURSOR !== 'string') return null;
        const kept = Object.fromEntries(['__REALTIME_TIMESTAMP', ...FIELDS].filter((name) => name in entry).map((name) => [name, entry[name]]));
        // Binary messages come as a list of bytes, those too long as null
        if (Array.isArray(kept.MESSAGE)) kept.MESSAGE = Buffer.from(kept.MESSAGE as number[]).toString('utf8');
        if (kept.MESSAGE === null) kept.MESSAGE = '[logviewr-agent] message too long, not copied';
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
        const { text, more } = await this.run(['--no-pager', '--quiet', '--output=json', `--output-fields=${FIELDS.join(',')}`, from]);
        if (!more) this.nextRead = Date.now() + INTERVAL_MS;
        const entries = text.split('\n').map(toLine).filter((entry) => entry !== null);
        const last = entries.at(-1);
        return last ? { lines: Buffer.from(`${entries.map(({ line }) => line).join('\n')}\n`), cursor: last.cursor } : null;
    }

    /** Stops journalctl once there is enough for a block: the cursor says where to go on. */
    private run(args: string[]): Promise<{ text: string; more: boolean }> {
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
