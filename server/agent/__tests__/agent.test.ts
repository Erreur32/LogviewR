/**
 * The agent: follows log files and the journal, and sends them to a real receiver over pinned TLS.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import * as fs from 'node:fs';
import * as https from 'node:https';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AddressInfo } from 'node:net';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-agent-')));
process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.REMOTE_LOGS_DIR = path.join(root, 'remote');

const { remoteLogStore } = await import('../../services/remoteLogStore.js');
const { remoteAgents } = await import('../../services/remoteAgents.js');
const { closeRemoteDatabase } = await import('../../database/remoteDatabase.js');
const { createReceiver, RECEIVER_LIMITS } = await import('../../receiver/receiver.js');
const { loadReceiverTls, makeCertificate } = await import('../../receiver/tls.js');
const { ReceiverClient, ReceiverUnavailableError } = await import('../client.js');
const { FileSource } = await import('../fileSource.js');
const { FolderWatcher, typeOfLog } = await import('../folders.js');
const { JournalSource } = await import('../journalSource.js');
const { Sender } = await import('../sender.js');
const { parseConfig } = await import('../config.js');
const { redact } = await import('../redact.js');

const LONG_AGO = new Date(Date.now() - 60_000);
let count = 0;
let dir = '';
let log = '';
beforeEach(() => {
    dir = path.join(root, `logs-${++count}`);
    fs.mkdirSync(dir);
    log = path.join(dir, 'access.log');
});
after(() => {
    closeRemoteDatabase();
    fs.rmSync(root, { recursive: true, force: true });
});

describe('following a log file', () => {
    /** Reads all there is, with the cursor stored as JSON between two reads */
    async function drain(source: InstanceType<typeof FileSource>, from: unknown = null): Promise<{ text: string; cursor: unknown }> {
        let cursor = from;
        let text = '';
        for (let block = await source.read(cursor); block; block = await source.read(cursor)) {
            text += block.lines.toString();
            cursor = JSON.parse(JSON.stringify(block.cursor));
        }
        return { text, cursor };
    }
    const follow = (): InstanceType<typeof FileSource> => new FileSource('nginx', 'access', log);

    it('reads whole lines, then only the new ones', async () => {
        const source = follow();
        fs.writeFileSync(log, 'one\ntwo\nunfini');
        const first = await drain(source);
        assert.equal(first.text, 'one\ntwo\n');
        fs.appendFileSync(log, 'shed\n');
        assert.equal((await drain(source, first.cursor)).text, 'unfinished\n');
    });

    for (const restarted of [false, true]) {
        it(`ends a renamed file before the new one${restarted ? ', after a restart' : ''}`, async () => {
            let source = follow();
            fs.writeFileSync(log, 'one\n');
            const { cursor } = await drain(source);
            fs.renameSync(log, `${log}.1`);
            fs.appendFileSync(`${log}.1`, 'late\nlast without end');
            fs.writeFileSync(log, 'new\n');
            if (restarted) source = follow();
            const busy = await drain(source, cursor);
            assert.equal(busy.text, 'late\n'); // just written: the program may go on
            fs.utimesSync(`${log}.1`, LONG_AGO, LONG_AGO);
            assert.equal((await drain(source, busy.cursor)).text, 'last without end\nnew\n');
        });
    }

    it('ends a deleted file it had open, and says what it could not read', async () => {
        const source = follow();
        fs.writeFileSync(log, 'one\n');
        const { cursor } = await drain(source);
        fs.appendFileSync(log, 'two\n');
        fs.utimesSync(log, LONG_AGO, LONG_AGO);
        fs.rmSync(log);
        assert.equal((await drain(source, cursor)).text, 'two\n');
        fs.writeFileSync(path.join(dir, 'other'), 'keeps the inode of the deleted file busy\n');
        fs.writeFileSync(log, 'new\n');
        assert.match((await drain(follow(), cursor)).text, /^\[logviewr-agent\] .*\nnew\n$/);
    });

    it('starts again after a truncation, even when the file has grown since', async () => {
        const source = follow();
        fs.writeFileSync(log, 'one\ntwo\n');
        const { cursor } = await drain(source);
        fs.writeFileSync(log, 'another start, longer\n');
        assert.match((await drain(source, cursor)).text, /^\[logviewr-agent\] .*truncated.*\nanother start, longer\n$/);
    });

    it('reads the last 50 MB of a big log, and says so', async () => {
        const line = `${'x'.repeat(1023)}\n`;
        fs.writeFileSync(log, line.repeat(60 * 1024));
        const { text } = await drain(follow());
        assert.match(text.slice(0, 60), /^\[logviewr-agent\] first 10 MB not copied\n/);
        assert.ok(text.slice(text.indexOf('\n') + 1) === line.repeat(50 * 1024)); // no 100 MB diff
    });

    it('cuts a line without end, keeps its bytes, drops NUL', async () => {
        fs.writeFileSync(log, Buffer.concat([Buffer.alloc(2_000_000, 'a'), Buffer.from([0x0a, 0xe9, 0, 0x0a])]));
        const { text } = await drain(follow());
        assert.equal(text.replaceAll('\n', '').length, 2_000_001);
        const block = await follow().read(null);
        assert.ok(block && block.lines.length < 1024 * 1024);
    });

    it('does not open again a log with nothing new, and sees any change', async () => {
        fs.writeFileSync(log, 'one\n');
        const source = follow();
        const { cursor } = await drain(source);
        fs.utimesSync(log, LONG_AGO, LONG_AGO);
        assert.equal(await source.read(cursor), null);
        const opened = mock.method(source as unknown as { openCurrent(): unknown }, 'openCurrent');
        try {
            assert.equal(await source.read(cursor), null);
            assert.equal(opened.mock.callCount(), 0);
        } finally {
            opened.mock.restore();
        }
        fs.appendFileSync(log, 'two');
        assert.equal(await source.read(cursor), null); // unfinished line
        fs.appendFileSync(log, '\n');
        const next = await drain(source, cursor);
        assert.equal(next.text, 'two\n');
        fs.writeFileSync(log, 'new 678\n'); // same size, other content
        assert.match((await drain(source, next.cursor)).text, /truncated[^]*new 678/);
    });

    it('refuses a link, and anything that is not a file', async () => {
        const target = path.join(root, `private-${count}`);
        fs.writeFileSync(target, 'private\n');
        fs.symlinkSync(target, log);
        await assert.rejects(follow().read(null));
        fs.symlinkSync(dir, `${dir}-link`);
        fs.writeFileSync(path.join(dir, 'error.log'), 'x\n');
        await assert.rejects(new FileSource('nginx', 'error', path.join(`${dir}-link`, 'error.log')).read(null), /link/);
        await assert.rejects(new FileSource('nginx', 'error', dir).read(null), /regular/);
    });
});

describe('following a folder', () => {
    const MINUTE = 60_000;
    const create = (...names: string[]): void => { for (const name of names) fs.writeFileSync(path.join(dir, name), `from ${name}\n`); };
    const watch = (over: { fixed?: string; warnings?: string[]; plugin?: 'apache' | 'host-system'; system?: boolean } = {}): InstanceType<typeof FolderWatcher> => new FolderWatcher(
        [{ plugin: over.plugin ?? 'apache', path: dir }],
        over.fixed ? [{ plugin: 'apache', type: 'access', path: path.join(dir, over.fixed) }] : [],
        over.system ? dir : null,
        (message) => over.warnings?.push(message)
    );
    const names = (watcher: InstanceType<typeof FolderWatcher>, now?: number): string[] => watcher.refresh(now).map((source) => `${source.logType} ${path.basename(source.originPath)}`);

    it('sends the access and error logs of a web folder, nothing else', () => {
        create('access.log', 'error.site.example.log', 'nextcloud_access.log', 'modsec_audit.log', 'access.log.1', 'access.log.2.gz', 'access-20261218.log', 'error.2026-12-18.log', 'access.1.log', 'notes.txt', 'access with space.log');
        fs.mkdirSync(path.join(dir, 'old_access.log'));
        fs.symlinkSync('/etc/passwd', path.join(dir, 'link_access.log'));
        assert.deepEqual(names(watch()), ['access access.log', 'error error.site.example.log', 'access nextcloud_access.log']);
        assert.deepEqual(names(watch({ fixed: 'access.log' })), ['error error.site.example.log', 'access nextcloud_access.log']);
    });

    it('adds the usual system logs to the folders chosen, once each', () => {
        create('access.log', 'syslog', 'auth.log', 'dpkg.log', 'kern.log', 'backup.log');
        fs.utimesSync(path.join(dir, 'kern.log'), 0, 0);
        assert.deepEqual(names(watch({ system: true })), ['syslog syslog', 'auth auth.log', 'packages dpkg.log', 'access access.log']);
        assert.deepEqual(names(watch({ system: true, plugin: 'host-system' })), ['syslog syslog', 'auth auth.log', 'packages dpkg.log', 'custom access.log', 'custom backup.log']);
        assert.deepEqual(names(watch()), ['access access.log']);
    });

    it('drops a system log deleted for good', () => {
        create('auth.log');
        const watcher = watch({ system: true });
        const now = Date.now();
        assert.equal(watcher.refresh(now).length, 1);
        fs.rmSync(path.join(dir, 'auth.log'));
        assert.equal(watcher.refresh(now).length, 1);
        assert.equal(watcher.refresh(now + 3 * MINUTE).length, 0);
    });

    it('leaves out a log nobody writes to any more', () => {
        create('access.log', 'old_access.log');
        fs.utimesSync(path.join(dir, 'old_access.log'), 0, 0);
        assert.deepEqual(names(watch()), ['access access.log']);
    });

    it('takes a log created later, and keeps following the same one', () => {
        create('access.log');
        const watcher = watch();
        const [first] = watcher.refresh();
        create('new_access.log');
        const after = watcher.refresh();
        assert.equal(after.length, 2);
        assert.equal(after[0], first);
    });

    it('waits for the end of a rotation before it drops a log, then frees the file', async () => {
        create('access.log');
        const watcher = watch();
        const [source] = watcher.refresh();
        await source.read(null);
        const isOpen = (): boolean => fs.readdirSync('/proc/self/fd').some((fd) => {
            try { return fs.readlinkSync(`/proc/self/fd/${fd}`).startsWith(log); } catch { return false; }
        });
        fs.rmSync(log);
        const now = Date.now();
        assert.equal(watcher.refresh(now).length, 1);
        assert.equal(watcher.refresh(now + MINUTE).length, 1);
        assert.equal(isOpen(), true);
        assert.equal(watcher.refresh(now + 3 * MINUTE).length, 0);
        assert.equal(isOpen(), false);
        create('access.log');
        assert.equal(watcher.refresh(now + 4 * MINUTE).length, 1);
    });

    it('says once that a folder is missing, and takes it when it comes', () => {
        const warnings: string[] = [];
        const watcher = watch({ warnings });
        fs.rmdirSync(dir);
        assert.deepEqual([names(watcher), names(watcher)], [[], []]);
        assert.equal(warnings.length, 1);
        fs.mkdirSync(dir);
        create('access.log');
        assert.equal(names(watcher).length, 1);
    });

    it('stops at the number of logs the receiver takes', () => {
        const warnings: string[] = [];
        create(...Array.from({ length: 205 }, (_, i) => `site${i}_access.log`));
        const watcher = watch({ warnings });
        assert.equal(watcher.refresh().length, 199);
        assert.equal(watcher.refresh().length, 199);
        assert.equal(warnings.length, 1);
    });

    it('tells the line format by the name', () => {
        assert.deepEqual([
            typeOfLog('npm', 'proxy-host-12_error.log'), typeOfLog('npm', 'proxy-host-12_access.log'), typeOfLog('npm', 'letsencrypt.log'),
            typeOfLog('nginx', 'debug.log'), typeOfLog('host-system', 'auth.log'), typeOfLog('host-system', 'syslog'), typeOfLog('host-system', 'backup.log')
        ], ['error', 'access', 'error', null, 'auth', 'syslog', 'custom']);
        create('syslog', 'backup.log', 'wtmp');
        assert.deepEqual(names(watch({ plugin: 'host-system' })), ['custom backup.log', 'syslog syslog']);
    });
});

describe('reading the journal', () => {
    /** Stands for journalctl: prints its arguments, then two entries */
    function fakeJournal(): InstanceType<typeof JournalSource> {
        const command = path.join(dir, 'journalctl');
        fs.writeFileSync(command, `#!/bin/sh
echo "$@" >> ${dir}/args
echo '{"__CURSOR":"s=1;i=1","_PID":"7","_BOOT_ID":"b","__REALTIME_TIMESTAMP":"1797690026780934","MESSAGE":"GET /?token=abcdef"}'
echo '{"__CURSOR":"s=1;i=2","MESSAGE":[104,105,10,33]}'
`, { mode: 0o755 });
        return new JournalSource(command);
    }

    it('sends the useful fields only, secrets hidden, one entry per line', async () => {
        const block = await fakeJournal().read(null);
        assert.equal(block?.cursor, 's=1;i=2');
        assert.deepEqual(block.lines.toString().trimEnd().split('\n').map((line) => JSON.parse(line) as unknown), [
            { __REALTIME_TIMESTAMP: '1797690026780934', MESSAGE: 'GET /?token=***', _PID: '7' },
            { MESSAGE: 'hi\n!' }
        ]);
    });

    it('leaves out the message of an entry larger than a block, then goes on', async () => {
        const command = path.join(dir, 'journalctl');
        // The whole entry is endless; asked without its message, it is short
        fs.writeFileSync(command, `#!/bin/sh
case "$*" in
  *MESSAGE*) printf '{"__CURSOR":"s=1;i=9","MESSAGE":"'; head -c 3000000 /dev/zero | tr '\\0' a; echo '"}' ;;
  *) echo '{"__CURSOR":"s=1;i=9","_PID":"7"}' ;;
esac
`, { mode: 0o755 });
        const block = await new JournalSource(command).read('s=1;i=8');
        assert.equal(block?.cursor, 's=1;i=9');
        assert.match(block.lines.toString(), /too long, not copied/);
    });

    it('goes on after its cursor', async () => {
        await fakeJournal().read('s=1;i=2');
        assert.match(fs.readFileSync(path.join(dir, 'args'), 'utf8'), /--after-cursor=s=1;i=2$/m);
    });
});

describe('sending to the receiver', () => {
    let server: https.Server;
    let url: URL;
    let certificate: X509Certificate;
    let client: InstanceType<typeof ReceiverClient>;
    let credentials = { machineId: '', secret: '' };

    before(async () => {
        RECEIVER_LIMITS.freeDiskBytes = 0;
        const tls = loadReceiverTls();
        certificate = new X509Certificate(tls.cert);
        server = createReceiver((handler) => https.createServer({ key: tls.key, cert: tls.cert }, handler));
        server.listen(0, '127.0.0.1');
        await new Promise<void>((r) => { server.once('listening', () => r()); });
        url = new URL(`https://127.0.0.1:${(server.address() as AddressInfo).port}`);
        client = new ReceiverClient(url, certificate);
    });
    beforeEach(async () => {
        const { code } = remoteAgents.createEnrollCode(`machine-${count}`);
        const { body } = await client.post('/v1/enroll', {}, Buffer.from(JSON.stringify({ code })));
        credentials = body as typeof credentials;
    });
    after(async () => {
        await new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); });
    });

    const newSender = (through: Pick<InstanceType<typeof ReceiverClient>, 'post'> = client): InstanceType<typeof Sender> =>
        new Sender(through, credentials, path.join(dir, 'state.json'));
    const received = (): string => {
        const [file] = remoteLogStore.listFiles(credentials.machineId, 'nginx');
        return file ? fs.readFileSync(remoteLogStore.locate('nginx', file.path)!.path, 'utf8') : '';
    };

    it('copies a log as it grows, across a restart', async () => {
        const source = new FileSource('nginx', 'access', log);
        fs.writeFileSync(log, 'one\n');
        const sender = newSender();
        assert.equal(await sender.sendNext(source), 4);
        assert.equal(await sender.sendNext(source), 0);
        fs.appendFileSync(log, 'two\n');
        const restarted = newSender();
        const reopened = new FileSource('nginx', 'access', log);
        while (await restarted.sendNext(reopened) > 0);
        assert.equal(received(), 'one\ntwo\n');
    });

    for (const restarted of [false, true]) {
        for (const reached of [false, true]) {
            it(`neither loses nor repeats a line when the ${reached ? 'answer' : 'request'} is lost${restarted ? ', then a restart' : ''}`, async () => {
                fs.writeFileSync(log, 'one\n');
                let cut = true;
                const flaky = { post: async (...args: Parameters<typeof client.post>) => {
                    const answer = !cut || reached ? await client.post(...args) : null;
                    if (cut) { cut = false; throw new ReceiverUnavailableError('cut'); }
                    return answer!;
                } };
                let sender = newSender(flaky);
                let source = new FileSource('nginx', 'access', log);
                await assert.rejects(sender.sendNext(source), ReceiverUnavailableError);
                fs.appendFileSync(log, 'two\n');
                if (restarted) {
                    sender = newSender();
                    source = new FileSource('nginx', 'access', log);
                }
                while (await sender.sendNext(source) > 0);
                assert.equal(received(), 'one\ntwo\n');
            });
        }
    }

    it('gives its version, and leaves a request for root when an update is asked', async () => {
        const asked = path.join(dir, 'update-asked');
        fs.writeFileSync(log, 'one\n');
        const sender = newSender();
        const source = new FileSource('nginx', 'access', log);
        await sender.sendNext(source);
        assert.ok(!fs.existsSync(asked));
        assert.ok(remoteAgents.askUpdate(credentials.machineId)); // its version is known
        fs.appendFileSync(log, 'two\n');
        await sender.sendNext(source);
        assert.ok(fs.existsSync(asked));
        fs.unlinkSync(asked);
        fs.appendFileSync(log, 'three\n');
        await sender.sendNext(source);
        assert.ok(!fs.existsSync(asked));
        assert.equal(received(), 'one\ntwo\nthree\n');
    });

    it('keeps no block of a log refused for good', async () => {
        let reads = 0;
        const source = { pluginId: 'nginx', logType: 'access', originPath: log, read: async () => { reads++; return { lines: Buffer.from('one\n'), cursor: 1 }; } } as unknown as Parameters<InstanceType<typeof Sender>['sendNext']>[0];
        const sender = newSender({ post: async () => ({ status: 400, body: { error: 'BAD_LOG' } }) } as never);
        for (let i = 1; i <= 2; i++) {
            await assert.rejects(sender.sendNext(source), /Log refused/);
            assert.equal(reads, i); // read again, not held in memory
        }
    });

    it('stops when its secret is revoked', async () => {
        fs.writeFileSync(log, 'one\n');
        remoteAgents.revoke(credentials.machineId);
        await assert.rejects(newSender().sendNext(new FileSource('nginx', 'access', log)), ReceiverUnavailableError);
        assert.equal(received(), '');
    });

    it('never follows a redirection with its secret', async () => {
        let followed = 0;
        const tls = makeCertificate();
        const server = https.createServer(tls, (req, res) => {
            if (req.url === '/elsewhere') followed++;
            res.writeHead(307, { Location: '/elsewhere' }).end('{}');
        });
        server.listen(0, '127.0.0.1');
        await new Promise<void>((r) => { server.once('listening', () => r()); });
        const client = new ReceiverClient(new URL(`https://127.0.0.1:${(server.address() as AddressInfo).port}`), new X509Certificate(tls.cert));
        assert.equal((await client.post('/v1/enroll', { authorization: 'Bearer x' }, Buffer.from('{}'))).status, 307);
        assert.equal(followed, 0);
        await new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); });
    });

    it('sends nothing to a server with another certificate', async () => {
        let requests = 0;
        const other = https.createServer(makeCertificate(), (_req, res) => { requests++; res.end('{}'); });
        other.listen(0, '127.0.0.1');
        await new Promise<void>((r) => { other.once('listening', () => r()); });
        const impostor = new URL(`https://127.0.0.1:${(other.address() as AddressInfo).port}`);
        await assert.rejects(new ReceiverClient(impostor, certificate).post('/v1/enroll', {}, Buffer.from('{}')), /not the expected server/);
        assert.equal(requests, 0);
        await new Promise<void>((r) => { other.close(() => r()); other.closeAllConnections(); });
    });
});

describe('what leaves the machine', () => {
    it('hides the usual secrets', () => {
        for (const [text, expected] of [
            ['GET /a?x=1&access_token=abc&y=2 HTTP/1.1', 'GET /a?x=1&access_token=***&y=2 HTTP/1.1'],
            ['"/reset?password=p%40ss"', '"/reset?password=***"'],
            ['Authorization: Bearer abcdefgh.ijk', 'Authorization: Bearer ***'],
            ['cookie eyJhbGciOiJI.eyJzdWIiOiIx.c2lnbmF0', 'cookie ***'],
            ['https://bob:hunter2@example.org/x', 'https://bob:***@example.org/x'],
            ['GET /tokens?page=2', 'GET /tokens?page=2']
        ]) assert.equal(redact(text), expected);
    });

    it('stays fast on a hostile line', () => {
        const start = Date.now();
        for (const piece of ['a_', 'eyJaaaaa.', 'eyJ-', 'eyJaaaaa-', '://a:', 'token', 'Bearer ']) redact(piece.repeat(150_000));
        assert.ok(Date.now() - start < 3_000, `${Date.now() - start} ms`);
    });
});

describe('settings of the agent', () => {
    const certificate = new X509Certificate(makeCertificate().cert);
    const settings = (over: object): string => JSON.stringify({
        server: 'https://192.0.2.1:7501', certificate: certificate.raw.toString('base64'), logs: [{ plugin: 'nginx', type: 'access', path: '/var/log/nginx/access.log' }], ...over
    });

    it('accepts an https server and text logs only', () => {
        assert.equal(parseConfig(settings({})).certificate.fingerprint256, certificate.fingerprint256);
        assert.equal(parseConfig(settings({})).systemLogs, true); // settings of an older agent
        assert.equal(parseConfig(settings({ systemLogs: false })).systemLogs, false);
        const log = (file: string): object => ({ logs: [{ plugin: 'nginx', type: 'access', path: file }] });
        for (const over of [
            { server: 'http://192.0.2.1:7501' }, { certificate: 'YWJj' }, { certificate: '' }, { insecure: true },
            log('/var/log/../../etc/shadow'), log('relative.log'), log('/var/log/wtmp'), log('/var/log/syslog.2.gz'),
            { folders: [{ plugin: 'apache', path: '/var/log/../../etc' }] }, { folders: [{ plugin: 'other', path: '/var/log' }] }
        ]) assert.throws(() => parseConfig(settings(over)), undefined, JSON.stringify(over));
    });
});

describe('the receiver program', () => {
    it('starts without the main database of LogviewR', async () => {
        const data = path.join(root, 'data');
        fs.mkdirSync(data);
        const child = spawn(process.execPath, ['--import', 'tsx', 'server/receiver/main.ts'], {
            env: { PATH: process.env.PATH, DATABASE_PATH: path.join(data, 'dashboard.db'), RECEIVER_PORT: '0', RECEIVER_HOST: '127.0.0.1' },
            stdio: ['ignore', 'pipe', 'inherit']
        });
        const line = await new Promise<string>((resolve, reject) => {
            child.stdout.once('data', (part: Buffer) => resolve(part.toString()));
            child.once('exit', () => reject(new Error('stopped')));
        });
        assert.match(line, /certificate ([0-9A-F]{2}:){31}[0-9A-F]{2}/);
        const stopped = new Promise((r) => { child.once('exit', r); });
        child.kill('SIGTERM');
        assert.equal(await stopped, 0);
        assert.deepEqual(fs.readdirSync(data), ['remote']);
        assert.equal(fs.statSync(path.join(data, 'remote', 'tls', 'receiver.pem')).mode & 0o777, 0o600);
    });
});
