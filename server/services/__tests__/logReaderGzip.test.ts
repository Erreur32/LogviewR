/**
 * Damaged or odd .gz logs (audit run-6): reading one must release its file, and an error on the
 * source file must stay inside the request instead of ending the server process.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { setTimeout as sleep } from 'node:timers/promises';
import { logReaderService } from '../logReaderService.js';

const openFds = (): number => fs.readdirSync('/proc/self/fd').length;

describe('reading .gz logs', () => {
    let dir: string;
    before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-gz-')); });
    after(() => { fs.rmSync(dir, { recursive: true, force: true }); });

    it('reads the last lines of a valid archive', async () => {
        const file = path.join(dir, 'ok.log.gz');
        fs.writeFileSync(file, zlib.gzipSync('one\ntwo\nthree\n'));
        const lines = await logReaderService.readLastLines(file, 2, { readCompressed: true });
        assert.deepEqual(lines.map((l) => l.line), ['two', 'three']);
    });

    it('keeps the last lines that fit in the size asked', async () => {
        const file = path.join(dir, 'long.log.gz');
        fs.writeFileSync(file, zlib.gzipSync(Array.from({ length: 50 }, (_, i) => `${i} ${'x'.repeat(1000)}\n`).join('')));
        const lines = await logReaderService.readLastLines(file, 1000, { readCompressed: true, maxBytes: 5000 });
        assert.ok(lines.length >= 4 && lines.length <= 10, `${lines.length} lines kept`);
        assert.ok(lines.at(-1)!.line.startsWith('49 '));
    });

    it('releases the file when the content is not gzip', { skip: !fs.existsSync('/proc/self/fd') }, async () => {
        const file = path.join(dir, 'damaged.log.gz');
        fs.writeFileSync(file, 'plain text, not gzip\n'.repeat(5000));
        const baseline = openFds();
        for (let i = 0; i < 10; i++) {
            assert.deepEqual(await logReaderService.readLastLines(file, 10, { readCompressed: true }), []);
        }
        for (let i = 0; i < 50 && openFds() > baseline; i++) await sleep(20);
        assert.ok(openFds() <= baseline + 1, `${openFds() - baseline} descriptors left open`);
    });

    it('returns nothing for a directory named like an archive', async () => {
        const odd = path.join(dir, 'folder.gz');
        fs.mkdirSync(odd);
        assert.deepEqual(await logReaderService.readLastLines(odd, 10, { readCompressed: true }), []);
        assert.deepEqual(await logReaderService.readLogFile(odd, { readCompressed: true }), []);
    });
});
