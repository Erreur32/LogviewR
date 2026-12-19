/**
 * Follow mode (live tail) releases its file watcher when its AbortSignal aborts. Before v0.18.15
 * nothing ever stopped a follow: every /ws/log-viewer subscription left a permanent fs.watch that
 * re-read and parsed each append, even after unsubscribe or disconnect.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { logReaderService } from '../logReaderService.js';

let dir: string;
const watchers = (): number => process.getActiveResourcesInfo().filter((r) => r === 'FSEventWrap').length;

/** Wait until `check` holds, up to about 2 s (fs.watch events are asynchronous) */
async function until(check: () => boolean): Promise<void> {
    for (let i = 0; i < 100 && !check(); i++) await sleep(20);
}

/** Start following a new empty file; resolves once its watcher is active */
async function followNewFile(name: string, isAllowedPath?: (realPath: string) => boolean) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, '');
    const baseline = watchers();
    const ctl = new AbortController();
    const seen: string[] = [];
    const done = logReaderService.streamLogFile(file, (l) => seen.push(l.line), { follow: true, signal: ctl.signal, isAllowedPath });
    await until(() => watchers() > baseline);
    const stop = async (): Promise<void> => { ctl.abort(); await done; };
    return { file, seen, baseline, stop, done };
}

describe('logReaderService follow mode', () => {
    before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-follow-')); });
    after(() => { fs.rmSync(dir, { recursive: true, force: true }); });

    it('streams appended lines, then stops and releases the watcher on abort', async () => {
        const file = path.join(dir, 'a.log');
        fs.writeFileSync(file, 'old\n');
        const baseline = watchers();
        const seen: string[] = [];
        const ctl = new AbortController();
        const done = logReaderService.streamLogFile(file, (l) => seen.push(l.line), { follow: true, signal: ctl.signal });

        await until(() => watchers() > baseline);
        fs.appendFileSync(file, 'one\ntwo\n');
        await until(() => seen.length >= 2);
        assert.deepEqual(seen, ['one', 'two']);

        ctl.abort();
        await done;
        await until(() => watchers() === baseline);
        assert.equal(watchers(), baseline);
        fs.appendFileSync(file, 'three\n');
        await sleep(150);
        assert.deepEqual(seen, ['one', 'two']);
    });

    it('many subscribe/abort cycles leave no watcher behind', async () => {
        const file = path.join(dir, 'b.log');
        fs.writeFileSync(file, '');
        const baseline = watchers();
        for (let i = 0; i < 20; i++) {
            const ctl = new AbortController();
            const done = logReaderService.streamLogFile(file, () => {}, { follow: true, signal: ctl.signal });
            await sleep(5);
            ctl.abort();
            await done;
        }
        await until(() => watchers() === baseline);
        assert.equal(watchers(), baseline);
    });

    it('an already aborted signal never starts a watcher', async () => {
        const file = path.join(dir, 'c.log');
        fs.writeFileSync(file, 'x\n');
        await until(() => watchers() === 0);
        await logReaderService.streamLogFile(file, () => {}, { follow: true, signal: AbortSignal.abort() });
        await sleep(50);
        assert.equal(watchers(), 0);
    });

    it('keeps following the file after a log rotation (rename, then a new file)', async () => {
        const { file, seen, baseline, stop } = await followNewFile('rotated.log');
        try {
            fs.appendFileSync(file, 'before\n');
            await until(() => seen.length >= 1);

            fs.renameSync(file, `${file}.1`);
            fs.writeFileSync(file, 'after 1\n');
            await until(() => seen.length >= 2);
            fs.appendFileSync(file, 'after 2\n');
            await until(() => seen.length >= 3);
            assert.deepEqual(seen, ['before', 'after 1', 'after 2']);
        } finally {
            await stop();
        }
        await until(() => watchers() === baseline);
        assert.equal(watchers(), baseline);
    });

    it('stops with an error when the file is replaced by a link to a file that is not allowed', async () => {
        const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-outside-'));
        const root = fs.realpathSync(dir) + '/';
        const { file, seen, baseline, stop, done } = await followNewFile('swapped.log', (p) => p.startsWith(root));
        const ended = done.then(() => 'stopped', (e: Error) => e.name);
        try {
            fs.writeFileSync(path.join(outside, 'private'), 'private line\n');
            fs.appendFileSync(file, 'public line\n');
            await until(() => seen.length >= 1);

            fs.symlinkSync(path.join(outside, 'private'), `${file}.new`);
            fs.renameSync(`${file}.new`, file);
            assert.equal(await Promise.race([ended, sleep(2000, 'still following')]), 'LogFileRefusedError');
            assert.deepEqual(seen, ['public line']);
            await until(() => watchers() === baseline);
            assert.equal(watchers(), baseline);
        } finally {
            await stop().catch(() => { /* already ended with the refusal */ });
            fs.rmSync(outside, { recursive: true, force: true });
        }
    });

    it('refuses a link to a file that is not allowed on a plain read too', async () => {
        const root = fs.realpathSync(dir) + '/';
        const link = path.join(dir, 'link.log');
        fs.symlinkSync('/etc/hostname', link);
        await assert.rejects(
            logReaderService.readLogFile(link, { isAllowedPath: (p) => p.startsWith(root) }),
            { name: 'LogFileRefusedError' }
        );
    });

    it('waits for the new file when a rotation does not create it at once', async () => {
        const { file, seen, baseline, stop } = await followNewFile('late.log');
        try {
            fs.renameSync(file, `${file}.1`);
            await until(() => watchers() === baseline);
            await sleep(100);
            fs.writeFileSync(file, 'late 1\n');
            await until(() => seen.length >= 1);
            assert.deepEqual(seen, ['late 1']);
        } finally {
            await stop();
        }
    });
});
