/**
 * Run a user-supplied regex off the main thread, under a time budget.
 *
 * Static checks (safe-regex2, quantifier caps) cannot rule out every super-linear
 * pattern ('(.|.)*Z', large bounded repeats, stacked '.*'). Matching therefore runs
 * in a worker thread: a batch that exceeds its timeout, or a search that exceeds
 * its total budget, terminates the worker, so the event loop never stalls.
 */

import { Worker } from 'node:worker_threads';

/** Plain JS (eval worker): compiles the pattern once, answers { id, hits } per batch. */
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const re = new RegExp(workerData.pattern, workerData.flags);
parentPort.on('message', ({ id, lines }) => {
    const hits = new Uint8Array(lines.length);
    for (let i = 0; i < lines.length; i++) hits[i] = re.test(lines[i]) ? 1 : 0;
    parentPort.postMessage({ id, hits }, [hits.buffer]);
});
`;

export class RegexTimeoutError extends Error {
    constructor() {
        super('Regex search exceeded its time budget');
        this.name = 'RegexTimeoutError';
    }
}

export interface RegexMatcherOptions {
    /** Max wall time for one batch, in ms. */
    batchTimeoutMs?: number;
    /** Max cumulative wall time of all batches of this matcher, in ms. */
    totalBudgetMs?: number;
}

interface Pending {
    resolve: (hits: boolean[]) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
    started: number;
}

/** Workers alive at once across all searches (each costs a V8 isolate, about 10 MB). */
export const MAX_CONCURRENT_REGEX_WORKERS = 4;
let activeWorkers = 0;

export class RegexMatcher {
    /** False when MAX_CONCURRENT_REGEX_WORKERS matchers are already running. */
    static canStart(): boolean {
        return activeWorkers < MAX_CONCURRENT_REGEX_WORKERS;
    }

    private readonly worker: Worker;
    private readonly pending = new Map<number, Pending>();
    private readonly batchTimeoutMs: number;
    private remainingBudgetMs: number;
    private nextId = 0;
    private failure: Error | null = null;

    /** Throws SyntaxError (from the worker's RegExp) only when match() is called. */
    constructor(pattern: string, flags: string, options: RegexMatcherOptions = {}) {
        this.batchTimeoutMs = options.batchTimeoutMs ?? 2000;
        this.remainingBudgetMs = options.totalBudgetMs ?? 10000;
        this.worker = new Worker(WORKER_SOURCE, { eval: true, workerData: { pattern, flags } });
        activeWorkers++;
        this.worker.unref();
        this.worker.on('message', ({ id, hits }: { id: number; hits: Uint8Array }) => {
            const p = this.pending.get(id);
            if (!p) return;
            this.pending.delete(id);
            clearTimeout(p.timer);
            this.remainingBudgetMs -= Date.now() - p.started;
            p.resolve(Array.from(hits, (h) => h === 1));
        });
        this.worker.on('error', (err) => this.fail(err));
        this.worker.on('exit', () => this.fail(new Error('Regex worker exited')));
    }

    /** Test every line; resolves with one boolean per line, in order. */
    match(lines: string[]): Promise<boolean[]> {
        if (this.failure) return Promise.reject(this.failure);
        if (lines.length === 0) return Promise.resolve([]);
        if (this.remainingBudgetMs <= 0) {
            this.fail(new RegexTimeoutError());
            return Promise.reject(this.failure);
        }
        const id = this.nextId++;
        const timeout = Math.min(this.batchTimeoutMs, this.remainingBudgetMs);
        return new Promise<boolean[]>((resolve, reject) => {
            const timer = setTimeout(() => this.fail(new RegexTimeoutError()), timeout);
            this.pending.set(id, { resolve, reject, timer, started: Date.now() });
            this.worker.postMessage({ id, lines });
        });
    }

    /** Stop the worker (always call when the search ends). */
    close(): void {
        this.fail(new Error('Regex matcher closed'));
    }

    private fail(err: Error): void {
        if (!this.failure) {
            this.failure = err;
            activeWorkers--;
        }
        for (const p of this.pending.values()) {
            clearTimeout(p.timer);
            p.reject(this.failure);
        }
        this.pending.clear();
        void this.worker.terminate();
    }
}
