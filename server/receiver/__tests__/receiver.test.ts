/**
 * Reception of the logs sent by the agents: enrollment, then blocks appended at the expected position.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import net from 'node:net';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { AddressInfo } from 'node:net';

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-receiver-')));
process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.REMOTE_LOGS_DIR = dir;

const { remoteLogStore } = await import('../../services/remoteLogStore.js');
const { remoteAgents } = await import('../../services/remoteAgents.js');
const { logReaderService } = await import('../../services/logReaderService.js');
const { closeRemoteDatabase, getRemoteDatabase } = await import('../../database/remoteDatabase.js');
const { createReceiver, RECEIVER_LIMITS } = await import('../receiver.js');
const { makeCertificate } = await import('../tls.js');

type Answer = { status: number; body: { machineId?: string; secret?: string; position?: number; error?: string; update?: boolean } };

describe('reception of the logs of other machines', () => {
    let server: http.Server;
    let port = 0;
    let count = 0;
    let agent = { machineId: '', secret: '' };

    function post(url: string, headers: Record<string, string>, body: Buffer): Promise<Answer> {
        return new Promise((resolve, reject) => {
            const req = http.request({ port, host: '127.0.0.1', method: 'POST', path: url, headers: { ...headers, 'content-length': String(body.length) } }, (res) => {
                const parts: Buffer[] = [];
                res.on('data', (part: Buffer) => parts.push(part));
                res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(parts).toString() || '{}') }));
            });
            req.on('error', reject);
            req.end(body);
        });
    }
    const enroll = (code: string): Promise<Answer> => post('/v1/enroll', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ code })));
    const append = (position: number, text: string | Buffer, over: Record<string, string> = {}): Promise<Answer> => post('/v1/append', {
        authorization: `Bearer ${agent.machineId}.${agent.secret}`,
        'x-log-plugin': 'nginx', 'x-log-type': 'access', 'x-log-path': '/var/log/nginx/access.log', 'x-log-position': String(position), ...over
    }, gzipSync(text));
    const stored = (): string => {
        const [file] = remoteLogStore.listFiles(agent.machineId, 'nginx');
        const located = file && remoteLogStore.locate('nginx', file.path);
        return located ? fs.readFileSync(located.path, 'utf8') : '';
    };

    before(async () => {
        RECEIVER_LIMITS.freeDiskBytes = 0; // whatever this machine has left
        server = createReceiver((handler) => http.createServer(handler));
        server.listen(0, '127.0.0.1');
        await new Promise<void>((r) => { server.once('listening', () => r()); });
        port = (server.address() as AddressInfo).port;
    });
    beforeEach(async () => {
        const { body } = await enroll(remoteAgents.createEnrollCode(`machine-${++count}`).code);
        agent = { machineId: body.machineId ?? '', secret: body.secret ?? '' };
    });
    after(async () => {
        await new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); });
        closeRemoteDatabase();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('enrolls once with a code, for 15 minutes', async () => {
        const { code } = remoteAgents.createEnrollCode('tower');
        assert.equal((await enroll(code)).status, 200);
        assert.equal((await enroll(code)).status, 401);
        const late = remoteAgents.createEnrollCode('late', Date.now() - 15 * 60_000 - 1).code;
        assert.equal((await enroll(late)).status, 401);
        assert.equal((await enroll('')).status, 401);
    });

    it('keeps neither the code nor the secret in its database', () => {
        const { code } = remoteAgents.createEnrollCode('nothing-in-clear');
        const bytes = fs.readdirSync(dir).filter((name) => name.startsWith('remote.db')).map((name) => fs.readFileSync(path.join(dir, name), 'latin1')).join('');
        assert.ok(bytes.length > 0);
        assert.ok(!bytes.includes(code) && !bytes.includes(agent.secret));
    });

    it('keeps the version of the agent, and tells it once that an update is asked', async () => {
        const version = (): string | null | undefined => remoteAgents.list().find(({ id }) => id === agent.machineId)?.agentVersion;
        await append(0, 'a\n', { 'x-agent-version': '1.2.3' });
        assert.equal(version(), '1.2.3');
        remoteAgents.askUpdate(agent.machineId);
        assert.deepEqual((await append(2, 'b\n', { 'x-agent-version': '1.2.3' })).body, { position: 4, update: true });
        assert.deepEqual((await append(4, 'c\n', { 'x-agent-version': '1.2.3' })).body, { position: 6 });
        await append(6, 'd\n', { 'x-agent-version': '<b>1.2.3</b>' });
        assert.equal(version(), null);
    });

    it('appends blocks, and says the expected position for any other one', async () => {
        assert.deepEqual(await append(0, 'one\n'), { status: 200, body: { position: 4 } });
        assert.deepEqual(await append(4, 'two\n'), { status: 200, body: { position: 8 } });
        assert.deepEqual(await append(4, 'two\n'), { status: 409, body: { error: 'POSITION', position: 8 } });
        assert.deepEqual(await append(100, 'gap\n'), { status: 409, body: { error: 'POSITION', position: 8 } });
        assert.equal(stored(), 'one\ntwo\n');
    });

    it('drops the bytes of a write that was not confirmed', async () => {
        await append(0, 'one\n');
        const [file] = remoteLogStore.listFiles(agent.machineId, 'nginx');
        fs.appendFileSync(remoteLogStore.locate('nginx', file.path)!.path, 'tw'); // stopped in the middle
        assert.equal((await append(4, 'two\n')).status, 200);
        assert.equal(stored(), 'one\ntwo\n');
    });

    it('refuses a wrong, replaced or revoked secret', async () => {
        assert.equal((await append(0, 'x\n', { authorization: `Bearer ${agent.machineId}.${'0'.repeat(64)}` })).status, 401);
        assert.equal((await append(0, 'x\n', { authorization: '' })).status, 401);
        remoteAgents.revoke(agent.machineId);
        assert.equal((await append(0, 'x\n')).status, 401);
        assert.equal(stored(), '');
    });

    it('refuses a block whose machine is revoked while it is sent', async () => {
        const body = gzipSync('late\n');
        const answer = await new Promise<number>((resolve, reject) => {
            const req = http.request({ port, host: '127.0.0.1', method: 'POST', path: '/v1/append', headers: {
                authorization: `Bearer ${agent.machineId}.${agent.secret}`, 'content-length': String(body.length),
                'x-log-plugin': 'nginx', 'x-log-type': 'access', 'x-log-path': '/var/log/nginx/access.log', 'x-log-position': '0'
            } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
            req.on('error', reject);
            req.write(body.subarray(0, 5));
            setTimeout(() => { remoteAgents.revoke(agent.machineId); req.end(body.subarray(5)); }, 100);
        });
        assert.equal(answer, 401);
        assert.equal(stored(), '');
    });

    it('refuses what is not whole lines of a declared log', async () => {
        for (const [text, over] of [
            ['no end of line', {}],
            ['nul\0byte\n', {}],
            ['', {}],
            ['x\n', { 'x-log-path': '/var/log/../../etc/passwd' }],
            ['x\n', { 'x-log-plugin': '../nginx' }],
            ['x\n', { 'x-log-plugin': 'unknown' }],
            ['x\n', { 'x-log-type': 'a b' }],
            ['x\n', { 'x-log-position': '-1' }],
            ['x\n', { 'x-log-position': '1e3' }]
        ] as [string, Record<string, string>][]) {
            assert.equal((await append(0, text, over)).status, 400, JSON.stringify([text, over]));
        }
        assert.equal((await post('/v1/other', {}, Buffer.alloc(0))).status, 404);
    });

    it('refuses a small block that grows too much, and a block too big', async () => {
        assert.equal((await append(0, Buffer.alloc(RECEIVER_LIMITS.blockBytes + 1, 'a\n'))).status, 413);
        const answer = await post('/v1/append', {
            authorization: `Bearer ${agent.machineId}.${agent.secret}`,
            'x-log-plugin': 'nginx', 'x-log-type': 'access', 'x-log-path': '/var/log/nginx/access.log', 'x-log-position': '0'
        }, Buffer.alloc(RECEIVER_LIMITS.compressedBytes + 1)).catch(() => ({ status: 413 }));
        assert.equal(answer.status, 413);
        assert.equal(stored(), '');
    });

    it('stops a log at its daily limit', async () => {
        const before = RECEIVER_LIMITS.dayBytesPerLog;
        RECEIVER_LIMITS.dayBytesPerLog = 6;
        try {
            assert.equal((await append(0, 'one\n')).status, 200);
            assert.deepEqual(await append(4, 'two\n'), { status: 429, body: { error: 'DAY_LIMIT', position: 4 } });
        } finally {
            RECEIVER_LIMITS.dayBytesPerLog = before;
        }
    });

    it('stops a machine at its daily limit, whatever the number of logs', async () => {
        const before = RECEIVER_LIMITS.dayBytesPerMachine;
        RECEIVER_LIMITS.dayBytesPerMachine = 6;
        try {
            assert.equal((await append(0, 'one\n')).status, 200);
            assert.equal((await append(0, 'two\n', { 'x-log-path': '/var/log/nginx/other.log' })).body.error, 'DAY_LIMIT');
        } finally {
            RECEIVER_LIMITS.dayBytesPerMachine = before;
        }
    });

    it('keeps a quarter of the day of a machine for its system logs', async () => {
        const before = RECEIVER_LIMITS.dayBytesPerMachine;
        RECEIVER_LIMITS.dayBytesPerMachine = 16;
        const system = { 'x-log-plugin': 'host-system', 'x-log-type': 'auth', 'x-log-path': '/var/log/auth.log' };
        try {
            assert.equal((await append(0, '12345678901\n')).status, 200); // 12 bytes: the share of the web logs
            assert.equal((await append(12, 'x\n')).body.error, 'DAY_LIMIT');
            assert.equal((await append(0, 'x\n', { 'x-log-plugin': 'apache' })).body.error, 'DAY_LIMIT');
            assert.equal((await append(0, 'abc\n', system)).status, 200);
            assert.equal((await append(4, 'x\n', system)).body.error, 'DAY_LIMIT', 'the limit of the machine still holds');
            // The other way: what the system logs took is not taken from the share of the web ones
            const { body } = await enroll(remoteAgents.createEnrollCode('system-first').code);
            agent = { machineId: body.machineId ?? '', secret: body.secret ?? '' };
            assert.equal((await append(0, 'abc\n', system)).status, 200);
            assert.equal((await append(0, '12345678901\n')).status, 200);
        } finally {
            RECEIVER_LIMITS.dayBytesPerMachine = before;
        }
    });

    it('takes one block at a time from a machine', async () => {
        const answers = await Promise.all([1, 2, 3].map((n) => append(0, 'one\n', { 'x-log-path': `/var/log/nginx/${n}.log` })));
        assert.ok(answers.some(({ status }) => status === 200));
        assert.ok(answers.every(({ status, body }) => status === 200 || body.error === 'BUSY'));
        assert.equal((await append(0, 'one\n')).status, 200); // free again
    });

    it('closes the connections of an address beyond its share', async () => {
        const sockets = Array.from({ length: RECEIVER_LIMITS.connectionsPerAddress + 5 }, () => net.connect(port, '127.0.0.1'));
        let closed = 0;
        await new Promise<void>((done) => {
            for (const socket of sockets) {
                socket.on('error', () => { /* closed by the receiver */ });
                socket.on('close', () => { if (++closed === 5) done(); });
            }
        });
        for (const socket of sockets) socket.destroy();
    });

    it('never closes a signed connection for those that did not sign in, over TLS', async () => {
        const pair = makeCertificate();
        const secure = createReceiver((handler) => https.createServer(pair, handler));
        secure.listen(0, '127.0.0.1');
        await new Promise<void>((r) => { secure.once('listening', () => r()); });
        const target = { port: (secure.address() as AddressInfo).port, host: '127.0.0.1', ca: pair.cert, checkServerIdentity: () => undefined }; // trusts this certificate only, like an agent
        const body = gzipSync('one\n');
        const strangers: tls.TLSSocket[] = [];
        try {
            const answer = await new Promise<number>((resolve, reject) => {
                const req = https.request({ ...target, agent: false, method: 'POST', path: '/v1/append', headers: {
                    authorization: `Bearer ${agent.machineId}.${agent.secret}`, 'content-length': String(body.length),
                    'x-log-plugin': 'nginx', 'x-log-type': 'access', 'x-log-path': '/var/log/nginx/access.log', 'x-log-position': '0'
                } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
                req.on('error', reject);
                req.write(body.subarray(0, 5));
                // Signed in, its body half sent: many more connections than the share of its address
                setTimeout(() => {
                    let closed = 0;
                    for (let i = 0; i < RECEIVER_LIMITS.connectionsPerAddress * 4; i++) {
                        const socket = tls.connect(target);
                        socket.on('error', () => { /* closed by the receiver */ });
                        socket.on('close', () => { if (++closed === RECEIVER_LIMITS.connectionsPerAddress * 3 + 1) req.end(body.subarray(5)); });
                        strangers.push(socket);
                    }
                }, 200);
            });
            assert.equal(answer, 200);
            assert.equal(stored(), 'one\n');
        } finally {
            for (const socket of strangers) socket.destroy();
            await new Promise<void>((r) => { secure.close(() => r()); secure.closeAllConnections(); });
        }
    });

    it('does not wait long for an installation code', async () => {
        const before = RECEIVER_LIMITS.enrollMs;
        RECEIVER_LIMITS.enrollMs = 50;
        try {
            await assert.rejects(new Promise((resolve, reject) => {
                const req = http.request({ port, host: '127.0.0.1', method: 'POST', path: '/v1/enroll', headers: { 'content-length': '100' } }, resolve);
                req.on('error', reject);
                req.write('{');
            }));
        } finally {
            RECEIVER_LIMITS.enrollMs = before;
        }
    });

    it('gives its place back to a log with nothing left, and takes it again from the start', async () => {
        const now = Date.now();
        await append(0, 'one\n');
        remoteLogStore.prune({ days: 30, bytesPerMachine: 1e9 }, new Date(now + 40 * 86_400_000));
        assert.equal(remoteLogStore.listFiles(agent.machineId, 'nginx').length, 0);
        assert.deepEqual(await append(4, 'two\n'), { status: 409, body: { error: 'POSITION', position: 0 } });
    });

    describe('compression of the past days', () => {
        const now = new Date('2026-12-20T12:00:00Z');
        const log = () => ({ machineId: agent.machineId, pluginId: 'nginx', logType: 'access', originPath: '/var/log/nginx/access.log' });
        const days = (list: string[]): string => {
            const { id } = remoteLogStore.createStream(log());
            for (const day of list) remoteLogStore.append(id, day, Buffer.from(`first ${day}\nlast ${day}\n`));
            return path.join(dir, agent.machineId, id);
        };
        const compress = () => remoteLogStore.compressPastDays(now);

        it('leaves today and yesterday, and reads the others under the same reference', async () => {
            const folder = days(['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
            const date = new Date('2026-12-17T23:59:00Z');
            fs.utimesSync(path.join(folder, '2026-12-17.log'), date, date);
            const before = remoteLogStore.listFiles(agent.machineId, 'nginx');
            await compress();
            assert.deepEqual(fs.readdirSync(folder).sort(), ['2026-12-17.log.gz', '2026-12-18.log.gz', '2026-12-19.log', '2026-12-20.log']);
            const after = remoteLogStore.listFiles(agent.machineId, 'nginx');
            assert.deepEqual(after.map((file) => file.path), before.map((file) => file.path));
            assert.equal(after.at(-1)!.modified.getTime(), date.getTime());
            assert.equal(fs.statSync(path.join(folder, '2026-12-17.log.gz')).mode & 0o777, 0o600);
            const { path: stored } = remoteLogStore.locate('nginx', after.at(-1)!.path)!;
            // The plugin setting about .gz files is off by default: it does not hide these days
            const page = await logReaderService.readLogPage(stored, { maxLines: 1 });
            assert.deepEqual(page.lines, ['last 2026-12-17']);
            assert.deepEqual((await logReaderService.readLogPage(stored, { maxLines: 1, before: page.olderCursor! })).lines, ['first 2026-12-17']);
            assert.deepEqual((await logReaderService.readLastLines(stored, 10)).map(({ line }) => line), ['first 2026-12-17', 'last 2026-12-17']);
        });

        it('leaves the newest day of a silent log, which may be followed', async () => {
            const folder = days(['2026-12-01', '2026-12-02']);
            await compress();
            assert.deepEqual(fs.readdirSync(folder).sort(), ['2026-12-01.log.gz', '2026-12-02.log']);
        });

        it('starts again after a stop in the middle, and counts a day once', async () => {
            const folder = days(['2026-12-10', '2026-12-20']);
            fs.writeFileSync(path.join(folder, '2026-12-10.log.gz.new'), 'half');
            fs.writeFileSync(path.join(folder, '2026-12-10.log.gz'), gzipSync('first\n'));
            assert.equal(remoteLogStore.listFiles(agent.machineId, 'nginx').length, 2);
            await compress();
            assert.deepEqual(fs.readdirSync(folder).sort(), ['2026-12-10.log.gz', '2026-12-20.log']);
            assert.equal(gunzipSync(fs.readFileSync(path.join(folder, '2026-12-10.log.gz'))).toString(), 'first 2026-12-10\nlast 2026-12-10\n');
        });

        it('removes the old archives like the logs', async () => {
            const folder = days(['2026-11-01', '2026-12-10', '2026-12-20']);
            await compress();
            remoteLogStore.prune({ days: 30, bytesPerMachine: 1e9 }, now);
            assert.deepEqual(fs.readdirSync(folder).sort(), ['2026-12-10.log.gz', '2026-12-20.log']);
        });
    });

    it('never follows an id that is not one of ours', () => {
        const kept = path.join(dir, '..', `${path.basename(dir)}-kept`);
        fs.mkdirSync(kept);
        const id = `../${path.basename(kept)}`;
        const db = getRemoteDatabase();
        db.prepare('INSERT INTO machines (id, name) VALUES (?, ?)').run(id, 'forged');
        try {
            assert.throws(() => remoteLogStore.deleteMachine(id), /Invalid id/);
            assert.ok(fs.existsSync(kept));
        } finally {
            db.prepare('DELETE FROM machines WHERE id = ?').run(id);
            fs.rmdirSync(kept);
        }
    });

    it('takes nothing when the disk is nearly full', async () => {
        const before = RECEIVER_LIMITS.freeDiskBytes;
        RECEIVER_LIMITS.freeDiskBytes = Number.MAX_SAFE_INTEGER;
        try {
            assert.equal((await append(0, 'one\n')).status, 507);
        } finally {
            RECEIVER_LIMITS.freeDiskBytes = before;
        }
        assert.equal(stored(), '');
    });

    it('slows down an address that keeps failing to sign in', async () => {
        let status = 0;
        for (let i = 0; i <= RECEIVER_LIMITS.failuresPerMinute; i++) ({ status } = await enroll('wrong'));
        assert.equal(status, 429);
        assert.equal((await append(0, 'one\n')).status, 200, 'a known machine at the same address is not kept out');
        assert.equal((await enroll(remoteAgents.createEnrollCode('newcomer').code)).status, 200, 'nor is a good code');
    });
});
