/**
 * readLogPage: the Log Viewer shows the latest lines of a big log first, then older pages on
 * request. Before v0.18.22 it read the first 50,000 lines, so the newest ones stayed hidden.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { LogCursorExpiredError, logReaderService } from '../logReaderService.js';

let dir: string;
before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logpage-')); });
after(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const numbered = (from: number, to: number): string[] =>
    Array.from({ length: to - from + 1 }, (_, i) => `line ${from + i}`);

describe('logReaderService.readLogPage', () => {
    it('returns the latest lines of a log longer than the page', async () => {
        const file = path.join(dir, 'big.log');
        fs.writeFileSync(file, numbered(1, 60_000).join('\n') + '\n');
        const page = await logReaderService.readLogPage(file, { maxLines: 50_000 });
        assert.equal(page.lines.length, 50_000);
        assert.equal(page.lines[0], 'line 10001');
        assert.equal(page.lines.at(-1), 'line 60000');
    });

    it('walks back to the first line without gap or duplicate while the log grows', async () => {
        const file = path.join(dir, 'growing.log');
        fs.writeFileSync(file, numbered(1, 25).join('\n') + '\n');
        const latest = await logReaderService.readLogPage(file, { maxLines: 10 });
        fs.appendFileSync(file, numbered(26, 40).join('\n') + '\n');
        assert.ok(latest.olderCursor);
        const middle = await logReaderService.readLogPage(file, { maxLines: 10, before: latest.olderCursor });
        assert.ok(middle.olderCursor);
        const oldest = await logReaderService.readLogPage(file, { maxLines: 10, before: middle.olderCursor });
        assert.deepEqual([...oldest.lines, ...middle.lines, ...latest.lines], numbered(1, 25));
        assert.equal(oldest.olderCursor, null);
    });

    it('pages a .gz log the same way', async () => {
        const file = path.join(dir, 'old.log.1.gz');
        fs.writeFileSync(file, zlib.gzipSync(numbered(1, 15).join('\n') + '\n'));
        const options = { maxLines: 10, readCompressed: true };
        const latest = await logReaderService.readLogPage(file, options);
        assert.ok(latest.olderCursor);
        const oldest = await logReaderService.readLogPage(file, { ...options, before: latest.olderCursor });
        assert.deepEqual([oldest.lines, latest.lines], [numbered(1, 5), numbered(6, 15)]);
        assert.equal(oldest.olderCursor, null);
    });

    it('refuses an older page once the log was rotated or emptied', async () => {
        for (const change of ['rotated', 'emptied']) {
            const file = path.join(dir, `${change}.log`);
            fs.writeFileSync(file, numbered(1, 25).join('\n') + '\n');
            const { olderCursor } = await logReaderService.readLogPage(file, { maxLines: 10 });
            assert.ok(olderCursor);
            if (change === 'rotated') {
                fs.renameSync(file, `${file}.1`);
                fs.writeFileSync(file, numbered(26, 90).join('\n') + '\n');
            } else {
                fs.writeFileSync(file, 'line 26\n');
            }
            await assert.rejects(logReaderService.readLogPage(file, { maxLines: 10, before: olderCursor }), LogCursorExpiredError, change);
        }
    });

    it('refuses an older page of an archive replaced by the next rotation', async () => {
        const file = path.join(dir, 'next.log.1.gz');
        const options = { maxLines: 10, readCompressed: true };
        fs.writeFileSync(file, zlib.gzipSync(numbered(1, 25).join('\n') + '\n'));
        const { olderCursor } = await logReaderService.readLogPage(file, options);
        assert.ok(olderCursor);
        fs.renameSync(file, path.join(dir, 'next.log.2.gz'));
        fs.writeFileSync(file, zlib.gzipSync(numbered(26, 90).join('\n') + '\n'));
        await assert.rejects(logReaderService.readLogPage(file, { ...options, before: olderCursor }), LogCursorExpiredError);
    });

    it('returns an empty page for a missing, empty or damaged log', async () => {
        const empty = path.join(dir, 'empty.log');
        const damaged = path.join(dir, 'damaged.log.gz');
        fs.writeFileSync(empty, '');
        fs.writeFileSync(damaged, 'not a gzip archive');
        for (const file of [empty, damaged, path.join(dir, 'missing.log'), path.join(dir, 'missing.log.gz')]) {
            const page = await logReaderService.readLogPage(file, { maxLines: 10, readCompressed: true });
            assert.deepEqual(page, { lines: [], olderCursor: null }, file);
        }
    });
});
