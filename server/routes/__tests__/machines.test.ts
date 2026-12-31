/**
 * Administration of the machines that send their logs, and cleaning of what they sent.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AddressInfo } from 'node:net';
import express from 'express';

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-machines-')));
process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.REMOTE_LOGS_DIR = dir;

const { initializeDatabase, closeDatabase, getDatabase } = await import('../../database/connection.js');
const { closeRemoteDatabase } = await import('../../database/remoteDatabase.js');
const { authService } = await import('../../services/authService.js');
const { remoteAgents } = await import('../../services/remoteAgents.js');
const { remoteLogStore } = await import('../../services/remoteLogStore.js');
const { loadReceiverTls } = await import('../../receiver/tls.js');
const { default: machinesRoutes } = await import('../machines.js');

const PW = 'dummy-pass-1';
const LOG = { pluginId: 'nginx', logType: 'access', originPath: '/var/log/nginx/access.log' };

interface Result {
    ok?: boolean;
    error?: string;
    code?: string;
    machineId?: string;
    certificate?: string | null;
    machines?: { id: string; name: string; status: string; bytes: number; logs: number; lastSeenAt: number | null; agentVersion: string | null; updateAskedAt: number | null }[];
}

describe('administration of the machines', () => {
    let server: http.Server;
    let base = '';
    const tokens: Record<string, string> = {};

    before(async () => {
        initializeDatabase();
        await authService.registerFirstAdmin({ username: 'alice', email: 'a@example.test', password: PW });
        await authService.register({ username: 'bob', email: 'b@example.test', password: PW, role: 'user' });
        for (const name of ['alice', 'bob']) tokens[name] = (await authService.login(name, PW)).token;
        const app = express();
        app.use(express.json());
        app.use('/api/machines', machinesRoutes);
        server = app.listen(0, '127.0.0.1');
        await new Promise<void>((r) => { server.once('listening', () => r()); });
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/machines`;
    });
    after(async () => {
        await new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); });
        closeDatabase();
        closeRemoteDatabase();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    async function call(method: string, route = '', body?: object, user = 'alice'): Promise<{ status: number; result: Result }> {
        const res = await fetch(base + route, {
            method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens[user]}` }, body: body && JSON.stringify(body)
        });
        const json = await res.json() as { result?: Result };
        return { status: res.status, result: json.result ?? {} };
    }
    const listed = async (id?: string): Promise<NonNullable<Result['machines']>[number] | undefined> =>
        (await call('GET')).result.machines?.find((machine) => machine.id === id);

    it('is for administrators only', async () => {
        for (const [method, route] of [['GET', ''], ['POST', '/code'], ['POST', '/0000000000000000/revoke'], ['POST', '/0000000000000000/update'], ['PUT', '/0000000000000000'], ['DELETE', '/0000000000000000']]) {
            assert.equal((await call(method, route, method === 'GET' ? undefined : { name: 'x' }, 'bob')).status, 403, method + route);
        }
    });

    it('gives the certificate of the receiver once it has started', async () => {
        assert.equal((await call('GET')).result.certificate, null);
        const { cert } = loadReceiverTls();
        assert.equal((await call('GET')).result.certificate, cert.replaceAll(/-----.*-----|\n/g, ''));
    });

    it('follows a machine from its code to its removal', async () => {
        const { code = '', machineId = '' } = (await call('POST', '/code', { name: 'tower' })).result;
        assert.equal((await listed(machineId))?.status, 'waiting');
        remoteAgents.enroll(code);
        remoteLogStore.receive({ machineId, ...LOG }, 0, Buffer.from('one\n'), { log: 1000, machine: 1000 });
        getDatabase().prepare("INSERT INTO log_daily_stats (date, plugin_id, machine_id, count) VALUES ('2026-12-18', 'nginx', ?, 1)").run(machineId);
        const active = await listed(machineId);
        assert.deepEqual([active?.name, active?.status, active?.bytes, active?.logs], ['tower', 'active', 4, 1]);
        assert.ok(active?.lastSeenAt);

        assert.equal((await call('POST', `/${machineId}/revoke`)).result.ok, true);
        assert.deepEqual([(await listed(machineId))?.status, (await listed(machineId))?.bytes], ['revoked', 4]); // logs kept

        assert.equal((await call('DELETE', `/${machineId}`)).result.ok, true);
        assert.equal(await listed(machineId), undefined);
        assert.equal(fs.existsSync(path.join(dir, machineId)), false);
        assert.equal((getDatabase().prepare('SELECT COUNT(*) AS n FROM log_daily_stats').get() as { n: number }).n, 0);
    });

    it('renames a machine, except to the name of another one', async () => {
        const { machineId = '', code = '' } = (await call('POST', '/code', { name: 'old name' })).result;
        const access = remoteAgents.enroll(code);
        await call('POST', '/code', { name: 'other' });
        assert.equal((await call('PUT', `/${machineId}`, { name: 'new name' })).result.ok, true);
        assert.deepEqual([(await listed(machineId))?.name, remoteAgents.isAllowed(machineId, access?.secret ?? '')], ['new name', true]);
        assert.equal((await call('PUT', `/${machineId}`, { name: 'other' })).result.error, 'NAME_TAKEN');
        assert.equal((await call('PUT', `/${machineId}`, { name: '<b>' })).result.error, 'INVALID_NAME');
        assert.equal((await call('PUT', '/0000000000000000', { name: 'x' })).result.error, 'UNKNOWN_MACHINE');
        assert.equal((await listed(machineId))?.name, 'new name');
    });

    it('asks an agent for an update once, if it can do it', async () => {
        const { machineId = '' } = (await call('POST', '/code', { name: 'updated' })).result;
        assert.equal((await call('POST', `/${machineId}/update`)).result.error, 'AGENT_TOO_OLD');
        assert.equal(remoteAgents.noteVersion(machineId, '0.25.4'), false);
        assert.equal((await call('POST', `/${machineId}/update`)).result.ok, true);
        const asked = await listed(machineId);
        assert.equal(asked?.agentVersion, '0.25.4');
        assert.ok(asked?.updateAskedAt);
        assert.deepEqual([1, 2].map(() => remoteAgents.noteVersion(machineId, '0.25.4')), [true, false]);
        remoteAgents.noteVersion(machineId, null);
        assert.equal((await listed(machineId))?.agentVersion, null);
        assert.equal((await call('POST', '/0000000000000000/update')).result.error, 'UNKNOWN_MACHINE');
    });

    it('refuses odd names and unknown machines', async () => {
        for (const name of ['', ' ', 'a'.repeat(41), 'a\nb', '<b>', 42]) {
            assert.equal((await call('POST', '/code', { name })).result.ok, false, JSON.stringify(name));
        }
        for (const id of ['0000000000000000', '..%2Ftls', 'tls']) {
            assert.equal((await call('POST', `/${id}/revoke`)).result.ok, false, id);
            assert.equal((await call('DELETE', `/${id}`)).result.ok, false, id);
        }
        assert.ok(fs.existsSync(path.join(dir, 'tls', 'receiver.pem')));
    });

    it('removes the old days, then the oldest ones of a machine over its limit', () => {
        const { id: machineId } = remoteLogStore.createMachine('full');
        const stream = remoteLogStore.createStream({ machineId, ...LOG });
        for (const day of ['2026-11-01', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']) remoteLogStore.append(stream.id, day, Buffer.from('0123456789\n'));
        const days = (): string[] => remoteLogStore.listFiles(machineId, 'nginx').map((file) => file.path.slice(-4));
        const now = new Date('2026-12-19T12:00:00Z');
        assert.deepEqual(remoteLogStore.prune({ days: 30, bytesPerMachine: 1000 }, now), { files: 1, bytes: 11 });
        assert.deepEqual(days(), ['1219', '1218', '1217', '1216']);
        remoteLogStore.prune({ days: 30, bytesPerMachine: 30 }, now);
        assert.deepEqual(days(), ['1219', '1218']);
        remoteLogStore.prune({ days: 30, bytesPerMachine: 1 }, now);
        assert.deepEqual(days(), ['1219']); // the day being written always stays
    });
});
