/**
 * Receiver of the logs of other machines, run on its own (container logviewr-receiver).
 * Never import the LogviewR logger or main database here: this process answers the network and
 * must not be able to read the accounts and secrets of LogviewR.
 */

import { createServer } from 'node:https';
import { closeRemoteDatabase } from '../database/remoteDatabase.js';
import { remoteLogStore } from '../services/remoteLogStore.js';
import { createReceiver, RECEIVER_LIMITS } from './receiver.js';
import { loadReceiverTls } from './tls.js';

const GB = 1024 ** 3;
const CLEANING_MS = 60 * 60_000;

/** Positive number of an environment variable; a wrong one stops the start instead of removing logs */
function setting(name: string, byDefault: number): number {
    const value = Number(process.env[name] || byDefault);
    if (!(value > 0)) throw new Error(`${name} must be a number above 0`);
    return value;
}

const port = Number(process.env.RECEIVER_PORT || 7501);
const kept = { days: setting('RECEIVER_RETENTION_DAYS', 30), bytesPerMachine: setting('RECEIVER_MAX_GB_PER_MACHINE', 2) * GB };
// Several days always fit: a machine cannot push its past days out by sending a lot today
RECEIVER_LIMITS.dayBytesPerMachine = kept.bytesPerMachine / 4;
RECEIVER_LIMITS.freeDiskBytes = setting('RECEIVER_MIN_FREE_GB', 10) * GB;

let cleaning = false;

async function clean(): Promise<void> {
    if (cleaning) return; // the first compression of many days may outlast the interval
    cleaning = true;
    try {
        const { files, saved } = await remoteLogStore.compressPastDays();
        if (files > 0) console.log(`[Receiver] ${files} past days compressed (${Math.round(saved / 1024 / 1024)} MB saved)`);
    } catch (error) {
        console.error('[Receiver] Compression failed:', error);
    }
    try {
        const { files, bytes } = remoteLogStore.prune(kept);
        if (files > 0) console.log(`[Receiver] ${files} old logs removed (${Math.round(bytes / 1024 / 1024)} MB)`);
    } catch (error) {
        console.error('[Receiver] Cleaning failed:', error);
    }
    cleaning = false;
}
setInterval(() => void clean(), CLEANING_MS).unref();

const { key, cert, fingerprint } = loadReceiverTls();
const server = createReceiver((handler) => createServer({ key, cert, minVersion: 'TLSv1.3', handshakeTimeout: 10_000 }, handler));

server.listen(port, process.env.RECEIVER_HOST || '0.0.0.0', () => {
    console.log(`[Receiver] Listening on port ${port}, certificate ${fingerprint}`);
    void clean();
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
        server.close(() => {
            closeRemoteDatabase();
            process.exit(0);
        });
        server.closeIdleConnections();
    });
}
