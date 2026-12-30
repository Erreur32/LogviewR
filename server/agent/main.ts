/**
 * LogviewR agent: sends the logs listed in its settings to a LogviewR, and does nothing else.
 *   logviewr-agent            runs
 *   logviewr-agent enroll     exchanges the code read on its standard input for a secret
 *   logviewr-agent --version
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { version } from '../../package.json';
import { ReceiverClient, ReceiverUnavailableError } from './client.js';
import { type AgentConfig, loadConfig } from './config.js';
import { FileSource } from './fileSource.js';
import { FolderWatcher } from './folders.js';
import { JournalSource } from './journalSource.js';
import { type Credentials, Sender, writeFileSafely } from './sender.js';
import { CHUNK_BYTES, type Source } from './source.js';

const CONFIG_FILE = process.env.LOGVIEWR_AGENT_CONFIG || '/etc/logviewr-agent/agent.json';
const STATE_DIR = process.env.STATE_DIRECTORY || '/var/lib/logviewr-agent';
const CREDENTIALS_FILE = path.join(STATE_DIR, 'credentials.json');

const BYTES_PER_SECOND = 2 * 1024 * 1024;
const POLL_MS = 2_000;
const FOLDERS_POLL_MS = 30_000;
const FIRST_RETRY_MS = 5_000;
const LAST_RETRY_MS = 5 * 60_000;
const REFUSED_LOG_RETRY_MS = 10 * 60_000;

/** `fingerprint`: the secret is never shown to another server */
type StoredCredentials = Credentials & { fingerprint: string };

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error);

async function enroll(config: AgentConfig): Promise<void> {
    const code = fs.readFileSync(0, 'utf8').trim();
    const { status, body } = await new ReceiverClient(config.server, config.certificate)
        .post('/v1/enroll', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ code })));
    const { machineId, secret } = body;
    if (status !== 200 || typeof machineId !== 'string' || typeof secret !== 'string') {
        throw new Error(status === 401 ? 'Code refused: wrong, already used, or older than 15 minutes' : `Enrollment refused (HTTP ${status})`);
    }
    const stored: StoredCredentials = { machineId, secret, fingerprint: config.certificate.fingerprint256 };
    writeFileSafely(CREDENTIALS_FILE, JSON.stringify(stored));
    console.log('Enrolled.');
}

function loadCredentials(config: AgentConfig): Credentials {
    if (!fs.existsSync(CREDENTIALS_FILE)) throw new Error('Not enrolled yet: run the installer with a code made in LogviewR');
    const stored = JSON.parse(fs.readFileSync(CREDENTIALS_FILE, 'utf8')) as StoredCredentials;
    if (stored.fingerprint !== config.certificate.fingerprint256) throw new Error('Enrolled with another server: a new code is needed');
    return stored;
}

async function run(config: AgentConfig): Promise<void> {
    const sender = new Sender(new ReceiverClient(config.server, config.certificate), loadCredentials(config), path.join(STATE_DIR, 'state.json'));
    const listed: Source[] = config.logs.map((log) => new FileSource(log.plugin, log.type, log.path));
    if (config.journald) listed.push(new JournalSource());
    const watcher = new FolderWatcher(config.folders, config.logs, config.systemLogs ? '/var/log' : null);
    let sources: Source[] = [...listed, ...watcher.refresh()];
    let foldersReadAt = Date.now();
    const pausedUntil = new WeakMap<Source, number>();
    console.log(`LogviewR agent ${version}: ${sources.length} logs, to ${config.server.host}`);

    let retryMs = FIRST_RETRY_MS;
    for (;;) {
        if (Date.now() - foldersReadAt > FOLDERS_POLL_MS) {
            sources = [...listed, ...watcher.refresh()];
            foldersReadAt = Date.now();
        }
        let behind = false;
        try {
            for (const source of sources) {
                if ((pausedUntil.get(source) ?? 0) > Date.now()) continue;
                const bytes = await sendOrPause(sender, source, pausedUntil);
                behind ||= bytes > CHUNK_BYTES / 2; // a large block: there is probably more to read
                await sleep((bytes / BYTES_PER_SECOND) * 1000);
            }
            retryMs = FIRST_RETRY_MS;
            // Even when lines were sent: on a busy machine there are always some, and each round has a cost
            if (!behind) await sleep(POLL_MS);
        } catch (error) {
            console.error(`${messageOf(error)}. Next try in ${Math.round(retryMs / 1000)} s`);
            await sleep(retryMs);
            retryMs = Math.min(retryMs * 2, LAST_RETRY_MS);
        }
    }
}

/** A log that cannot be read or is refused does not stop the others; an unreachable server does. */
async function sendOrPause(sender: Sender, source: Source, pausedUntil: WeakMap<Source, number>): Promise<number> {
    try {
        return await sender.sendNext(source);
    } catch (error) {
        if (error instanceof ReceiverUnavailableError) throw error;
        console.error(`${source.originPath}: ${messageOf(error)}. Next try in ${REFUSED_LOG_RETRY_MS / 60_000} min`);
        pausedUntil.set(source, Date.now() + REFUSED_LOG_RETRY_MS);
        return 0;
    }
}

async function main(command: string | undefined): Promise<void> {
    if (command === '--version') console.log(version);
    else if (command === 'enroll') await enroll(loadConfig(CONFIG_FILE));
    else if (command === undefined) await run(loadConfig(CONFIG_FILE));
    else throw new Error(`Unknown command: ${command}`);
}

main(process.argv[2]).catch((error: unknown) => {
    console.error(messageOf(error));
    process.exit(1);
});
