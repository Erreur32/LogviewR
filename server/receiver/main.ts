/**
 * Receiver of the logs of other machines, run on its own (container logviewr-receiver).
 * Never import the LogviewR logger or main database here: this process answers the network and
 * must not be able to read the accounts and secrets of LogviewR.
 */

import { createServer } from 'node:https';
import { closeRemoteDatabase } from '../database/remoteDatabase.js';
import { createReceiver, RECEIVER_LIMITS } from './receiver.js';
import { loadReceiverTls } from './tls.js';

const port = Number(process.env.RECEIVER_PORT || 7501);
const minFreeGb = Number(process.env.RECEIVER_MIN_FREE_GB || 10);
if (!(minFreeGb >= 1)) throw new Error('RECEIVER_MIN_FREE_GB must be a number, 1 or more');
RECEIVER_LIMITS.freeDiskBytes = minFreeGb * 1024 ** 3;

const { key, cert, fingerprint } = loadReceiverTls();
const server = createReceiver((handler) => createServer({ key, cert, minVersion: 'TLSv1.3' }, handler));

server.listen(port, process.env.RECEIVER_HOST || '0.0.0.0', () => {
    console.log(`[Receiver] Listening on port ${port}, certificate ${fingerprint}`);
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
