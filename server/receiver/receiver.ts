/**
 * Receives the logs sent by the agents. Two routes:
 * - POST /v1/enroll  { code }      -> { machineId, secret }
 * - POST /v1/append  gzip lines    -> { position }, the one expected for the next block, and once
 *   `update: true` when an administrator wants this agent to look for a newer signed release.
 *   Nothing else can be asked of an agent.
 *
 * Runs on its own, with access to the received logs only (see remoteDatabase.ts).
 */

import { randomInt } from 'node:crypto';
import { statfs } from 'node:fs/promises';
import type { IncomingMessage, RequestListener, Server, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { remoteLogsDirectory } from '../database/remoteDatabase.js';
import { remoteAgents } from '../services/remoteAgents.js';
import { InvalidRemoteLogError, remoteLogStore } from '../services/remoteLogStore.js';

export const RECEIVER_LIMITS = {
    compressedBytes: 1024 * 1024,
    blockBytes: 8 * 1024 * 1024,
    dayBytesPerLog: 200 * 1024 * 1024,
    dayBytesPerMachine: 512 * 1024 * 1024,
    freeDiskBytes: 10 * 1024 ** 3,
    failuresPerMinute: 10,
    connections: 200,
    connectionsPerAddress: 20,
    requestMs: 60_000,
    /** An enrollment is a few bytes, and holds a connection without any secret */
    enrollMs: 10_000
};

const PLUGINS = new Set(['host-system', 'apache', 'npm', 'nginx']);
const LOG_TYPE_RE = /^[a-z0-9_-]{1,32}$/;
const POSITION_RE = /^\d{1,15}$/;
const VERSION_RE = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;
const MAX_WATCHED_ADDRESSES = 10_000;

const gunzipAsync = promisify(gunzip);

class Refused extends Error {
    constructor(readonly status: number, readonly code: string, readonly position?: number) {
        super(code);
    }
}

/** Failed sign-ins per address over the current minute. */
class Failures {
    private minute = 0;
    private readonly counts = new Map<string, number>();

    private current(): Map<string, number> {
        const minute = Math.floor(Date.now() / 60_000);
        if (minute !== this.minute || this.counts.size > MAX_WATCHED_ADDRESSES) this.counts.clear();
        this.minute = minute;
        return this.counts;
    }

    check(address: string): void {
        if ((this.current().get(address) ?? 0) >= RECEIVER_LIMITS.failuresPerMinute) throw new Refused(429, 'TOO_MANY_FAILURES');
    }

    refuse(address: string): never {
        const counts = this.current();
        counts.set(address, (counts.get(address) ?? 0) + 1);
        throw new Refused(401, 'UNAUTHORIZED');
    }
}

async function readBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
    if (Number(req.headers['content-length'] ?? 0) > maxBytes) throw new Refused(413, 'TOO_BIG');
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of req as AsyncIterable<Buffer>) {
        size += part.length;
        if (size > maxBytes) throw new Refused(413, 'TOO_BIG');
        parts.push(part);
    }
    return Buffer.concat(parts);
}

async function unzip(body: Buffer): Promise<Buffer> {
    try {
        return await gunzipAsync(body, { maxOutputLength: RECEIVER_LIMITS.blockBytes });
    } catch (error) {
        throw (error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE' ? new Refused(413, 'TOO_BIG') : new Refused(400, 'BAD_BLOCK');
    }
}

function declaredLog(req: IncomingMessage): { pluginId: string; logType: string; originPath: string; position: number } {
    const header = (name: string): string => String(req.headers[name] ?? '');
    const [pluginId, logType, originPath, position] = ['x-log-plugin', 'x-log-type', 'x-log-path', 'x-log-position'].map(header);
    if (!PLUGINS.has(pluginId) || !LOG_TYPE_RE.test(logType) || !POSITION_RE.test(position)) throw new Refused(400, 'BAD_LOG');
    return { pluginId, logType, originPath, position: Number(position) };
}

async function enroll(req: IncomingMessage, address: string, failures: Failures): Promise<object> {
    let code: unknown;
    const timer = setTimeout(() => req.destroy(), RECEIVER_LIMITS.enrollMs);
    try {
        code = (JSON.parse((await readBody(req, 1024)).toString('utf8')) as { code?: unknown } | null)?.code;
    } catch (error) {
        if (error instanceof Refused) throw error;
        throw new Refused(400, 'BAD_REQUEST');
    } finally {
        clearTimeout(timer);
    }
    const enrolled = typeof code === 'string' && code !== '' ? remoteAgents.enroll(code) : null;
    // After the code, as for the secrets: wrong ones from the same address must not keep a good one out
    if (!enrolled) {
        failures.check(address);
        return failures.refuse(address);
    }
    console.log(`[Receiver] Machine ${enrolled.machineId} enrolled from ${address}`);
    return enrolled;
}

/** Machines whose block is being received. One at a time, as the agent does: each takes memory. */
const receiving = new Set<string>();

async function append(req: IncomingMessage, address: string, failures: Failures, connections: Connections): Promise<object> {
    const [, machineId = '', secret = ''] = /^Bearer ([0-9a-f]{16})\.([0-9a-f]{64})$/.exec(req.headers.authorization ?? '') ?? [];
    // The secret first: wrong requests from the same address must not keep a known machine out
    if (!remoteAgents.isAllowed(machineId, secret)) {
        failures.check(address);
        failures.refuse(address);
    }
    connections.sign(req.socket);
    if (receiving.has(machineId)) throw new Refused(429, 'BUSY');
    receiving.add(machineId);
    try {
        return await receiveBlock(req, machineId, secret);
    } finally {
        receiving.delete(machineId);
    }
}

async function receiveBlock(req: IncomingMessage, machineId: string, secret: string): Promise<object> {
    const { position, ...log } = declaredLog(req);
    const lines = await unzip(await readBody(req, RECEIVER_LIMITS.compressedBytes));
    if (lines.at(-1) !== 0x0a || lines.includes(0)) throw new Refused(400, 'BAD_BLOCK');
    const disk = await statfs(remoteLogsDirectory());
    if (disk.bavail * disk.bsize < RECEIVER_LIMITS.freeDiskBytes) throw new Refused(507, 'DISK_FULL');
    // Checked again after the last wait: the machine may have been revoked meanwhile
    if (!remoteAgents.isAllowed(machineId, secret)) throw new Refused(401, 'UNAUTHORIZED');
    const result = remoteLogStore.receive({ machineId, ...log }, position, lines, {
        log: RECEIVER_LIMITS.dayBytesPerLog, machine: RECEIVER_LIMITS.dayBytesPerMachine
    });
    if (result.refused === 'POSITION') throw new Refused(409, 'POSITION', result.position);
    if (result.refused === 'DAY_LIMIT') throw new Refused(429, 'DAY_LIMIT', result.position);
    const version = String(req.headers['x-agent-version'] ?? '');
    const update = remoteAgents.noteVersion(machineId, VERSION_RE.test(version) ? version : null);
    return { position: result.position, ...(update && { update }) };
}

async function route(req: IncomingMessage, address: string, failures: Failures, connections: Connections): Promise<object> {
    if (req.method === 'POST' && req.url === '/v1/enroll') return enroll(req, address, failures);
    if (req.method === 'POST' && req.url === '/v1/append') return append(req, address, failures, connections);
    throw new Refused(404, 'NOT_FOUND');
}

function answer(req: IncomingMessage, res: ServerResponse, status: number, body: object): void {
    // The rest of a refused body is not read: the connection ends with the answer
    if (!req.complete) res.setHeader('Connection', 'close');
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
}

/**
 * Connections of each address. One address cannot hold them all, and an agent shares its address
 * with every user of its machine: over the share, a connection that has not signed in is closed,
 * picked at random (the oldest could be the agent's, still opening), never a signed one.
 */
class Connections {
    private readonly open = new Map<string, Map<string, Socket>>();
    private readonly signed = new WeakSet<Socket>();

    add(socket: Socket): void {
        const { address, port } = endOf(socket);
        const same = this.open.get(address) ?? new Map<string, Socket>();
        this.open.set(address, same.set(port, socket));
        socket.once('close', () => {
            if (same.get(port) === socket) same.delete(port);
            if (same.size === 0 && this.open.get(address) === same) this.open.delete(address);
        });
        if (same.size <= RECEIVER_LIMITS.connectionsPerAddress) return;
        const strangers = [...same.values()].filter((other) => !this.signed.has(other));
        const closed = strangers[randomInt(strangers.length)];
        same.delete(endOf(closed).port);
        closed.destroy();
    }

    /** The secret was right. Over TLS the request has another socket object: same address and port. */
    sign(socket: Socket): void {
        const { address, port } = endOf(socket);
        const connection = this.open.get(address)?.get(port);
        if (connection) this.signed.add(connection);
    }
}

const endOf = (socket: Socket): { address: string; port: string } => ({ address: socket.remoteAddress ?? '', port: String(socket.remotePort ?? '') });

export function createReceiver<S extends Server>(createServer: (handler: RequestListener) => S): S {
    const failures = new Failures();
    const connections = new Connections();
    const server = createServer((req, res) => {
        // The address of the connection: X-Forwarded-* headers are never read here
        const address = req.socket.remoteAddress ?? '';
        route(req, address, failures, connections)
            .then((body) => answer(req, res, 200, body))
            .catch((error: unknown) => {
                if (res.headersSent || res.destroyed) return;
                if (error instanceof Refused) answer(req, res, error.status, { error: error.code, position: error.position });
                else if (error instanceof InvalidRemoteLogError) answer(req, res, 400, { error: 'BAD_LOG' });
                else {
                    console.error('[Receiver] Request failed:', error);
                    answer(req, res, 500, { error: 'INTERNAL' });
                }
            });
    });
    server.requestTimeout = RECEIVER_LIMITS.requestMs;
    server.headersTimeout = 10_000;
    server.maxConnections = RECEIVER_LIMITS.connections;
    server.on('connection', (socket) => connections.add(socket));
    return server;
}
