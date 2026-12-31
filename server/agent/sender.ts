/**
 * Sends the blocks of each log, one at a time, and remembers where it is. The receiver says which
 * position it expects: after a lost answer or a restart, it tells whether a block was received.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { version } from '../../package.json';
import { type Answer, type ReceiverClient, ReceiverUnavailableError } from './client.js';
import type { Block, Source } from './source.js';

const gzipAsync = promisify(gzip);
/** Watched by logviewr-agent-update.path */
const UPDATE_ASKED_FILE = 'update-asked';

export interface Credentials {
    machineId: string;
    secret: string;
}

interface Place {
    position: number;
    cursor: unknown;
}

interface StreamState extends Place {
    /** Where the log will be if a block sent without an answer was received */
    pending: Place[];
}

/** Written whole or not at all: a stop in the middle keeps the previous one */
export function writeFileSafely(file: string, text: string): void {
    fs.writeFileSync(`${file}.new`, text, { mode: 0o600, flush: true });
    fs.renameSync(`${file}.new`, file);
}

export class Sender {
    private readonly states: Record<string, StreamState>;
    /** Block sent without an answer: the same one is sent again */
    private readonly unanswered = new Map<string, Block>();

    constructor(
        private readonly client: Pick<ReceiverClient, 'post'>,
        private readonly credentials: Credentials,
        private readonly stateFile: string
    ) {
        this.states = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) as Record<string, StreamState> : {};
    }

    /** Sends the next block of a log. Returns its size (received now or earlier), 0 when there is nothing new. */
    async sendNext(source: Source): Promise<number> {
        const key = `${source.pluginId} ${source.originPath}`;
        const state = this.states[key] ??= { position: 0, cursor: null, pending: [] };
        let block = this.unanswered.get(key) ?? null;
        if (!block) {
            block = await source.read(state.cursor);
            if (!block) return 0;
            state.pending.push({ position: state.position + block.lines.length, cursor: block.cursor });
            writeFileSafely(this.stateFile, JSON.stringify(this.states)); // before sending: see `pending`
            this.unanswered.set(key, block);
        }

        const answer = await this.client.post('/v1/append', {
            authorization: `Bearer ${this.credentials.machineId}.${this.credentials.secret}`,
            'x-agent-version': version,
            'x-log-plugin': source.pluginId,
            'x-log-type': source.logType,
            'x-log-path': source.originPath,
            'x-log-position': String(state.position)
        }, await gzipAsync(block.lines));
        // Only a wish: root then looks for a newer signed release (install-agent.sh). Nothing else can be asked
        if (answer.body.update === true) writeFileSafely(path.join(path.dirname(this.stateFile), UPDATE_ASKED_FILE), '');
        let place: Place;
        try {
            place = this.placeAfter(answer, state, block);
        } catch (error) {
            // Refused for good: it is read again at the next try, not kept in memory until then
            if (!(error instanceof ReceiverUnavailableError)) {
                state.pending = [];
                this.unanswered.delete(key);
            }
            throw error;
        }
        this.states[key] = { ...place, pending: [] };
        this.unanswered.delete(key);
        return block.lines.length;
    }

    private placeAfter({ status, body }: Answer, state: StreamState, block: Block): Place {
        const { position } = body;
        const known = Number.isSafeInteger(position) && (position as number) >= 0;
        if (status === 200 && position === state.position + block.lines.length) return { position, cursor: block.cursor };
        if (status === 409 && known) {
            // An earlier block was received without its answer; else the receiver restarted from another place
            return state.pending.find((place) => place.position === position) ?? { position: position as number, cursor: state.cursor };
        }
        const reason = `HTTP ${status} ${String(body.error ?? '').slice(0, 40)}`;
        if (status === 400 || (status === 429 && body.error === 'DAY_LIMIT')) throw new Error(`Log refused: ${reason}`);
        throw new ReceiverUnavailableError(`Refused by the server: ${reason}`);
    }
}
