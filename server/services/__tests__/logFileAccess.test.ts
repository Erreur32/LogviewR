/**
 * Why a log file or folder cannot be opened (missing, folder not traversable, unreadable...).
 * Permission cases are skipped as root, who reads everything.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { checkLogFileAccess, checkLogDirAccess } from '../logFileAccess.js';
import { HostSystemLogPlugin } from '../../plugins/host-system/HostSystemLogPlugin.js';

const isRoot = process.getuid?.() === 0;

describe('checkLogFileAccess / checkLogDirAccess', () => {
    let dir: string;
    before(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-access-'));
        fs.writeFileSync(path.join(dir, 'ok.log'), 'x\n');
        fs.mkdirSync(path.join(dir, 'sub'));
    });
    after(() => {
        fs.chmodSync(dir, 0o755);
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('classifies files', async () => {
        assert.equal(await checkLogFileAccess(path.join(dir, 'ok.log')), 'ok');
        assert.equal(await checkLogFileAccess(path.join(dir, 'absent.log')), 'missing');
        assert.equal(await checkLogFileAccess(path.join(dir, 'ok.log', 'below')), 'missing');
        assert.equal(await checkLogFileAccess(path.join(dir, 'sub')), 'not-a-file');
    });

    it('classifies folders', async () => {
        assert.equal(await checkLogDirAccess(dir), 'ok');
        assert.equal(await checkLogDirAccess(path.join(dir, 'absent')), 'missing');
        assert.equal(await checkLogDirAccess(path.join(dir, 'ok.log')), 'not-a-folder');
    });

    it('tells an unreadable file from a folder that cannot be traversed', { skip: isRoot && 'root reads everything' }, async () => {
        const locked = path.join(dir, 'locked.log');
        fs.writeFileSync(locked, 'x\n');
        fs.chmodSync(locked, 0o000);
        assert.equal(await checkLogFileAccess(locked), 'unreadable');
        fs.chmodSync(path.join(dir, 'sub'), 0o000);
        assert.equal(await checkLogFileAccess(path.join(dir, 'sub', 'x.log')), 'folder-blocked');
        assert.equal(await checkLogDirAccess(path.join(dir, 'sub')), 'unreadable');
        fs.chmodSync(path.join(dir, 'sub'), 0o755);
    });
});

describe('HostSystemLogPlugin lists the files it cannot open, with the cause', () => {
    it('keeps hand-added files, drops missing OS-detected ones', async () => {
        const base = fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-access-base-'));
        fs.writeFileSync(path.join(base, 'syslog'), 'x\n');
        fs.mkdirSync(path.join(base, 'myapp'));
        const inSubdir = path.join(base, 'myapp', 'app.log');
        fs.writeFileSync(inSubdir, 'x\n');
        const userMissing = path.join(base, 'gone', 'user.log');
        const osMissing = path.join(os.tmpdir(), 'logviewr-no-such-dir', 'messages');
        const plugin = new HostSystemLogPlugin();
        await plugin.initialize({
            id: 'host-system',
            enabled: true,
            settings: {
                customFiles: [
                    { path: inSubdir, type: 'custom', enabled: true, detected: false, customParserConfig: { regex: '' } },
                    { path: userMissing, type: 'custom', enabled: true, detected: false, customParserConfig: { regex: '' } },
                ],
                systemBaseFiles: [{ path: osMissing, type: 'syslog', enabled: true, detected: true }],
            },
        });
        try {
            const files = await plugin.scanLogFiles(base, ['syslog*']);
            const byPath = new Map(files.map(f => [f.path, f]));
            assert.equal(byPath.get(inSubdir)?.access, 'ok', 'a hand-added file in an unscanned subfolder of the base is listed');
            assert.equal(byPath.get(userMissing)?.access, 'missing');
            assert.equal(byPath.has(osMissing), false, 'OS-detected files that do not exist on this host stay hidden');
        } finally {
            fs.rmSync(base, { recursive: true, force: true });
        }
    });
});
