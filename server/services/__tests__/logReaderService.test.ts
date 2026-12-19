/**
 * readLastLines on plain files (backward chunked reader) and readCompleteLines (incremental
 * rollup reader). Before v0.18.12 the backward reader read the start of files over 64 KB twice
 * and cut lines in two at chunk boundaries.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { logReaderService, readCompleteLines } from '../logReaderService.js';

let dir: string;

function writeLines(name: string, lines: string[], eol = '\n', trailing = true): string {
    const file = path.join(dir, name);
    fs.writeFileSync(file, lines.join(eol) + (trailing ? eol : ''));
    return file;
}

/** Lines of varied length, some with multi-byte characters, so chunk boundaries fall anywhere. */
function sampleLines(count: number): string[] {
    return Array.from({ length: count }, (_, i) =>
        `${i} 203.0.113.${i % 250} "GET /page-${i}?q=${'é'.repeat(i % 7)}${'x'.repeat((i * 37) % 300)}" 200`
    );
}

before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logreader-')); });
after(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('logReaderService.readLastLines (plain files)', () => {
    it('returns every line exactly once for a file over several 64 KB chunks', async () => {
        const lines = sampleLines(3000);
        const file = writeLines('big.log', lines);
        assert.ok(fs.statSync(file).size > 3 * 65536);
        const got = (await logReaderService.readLastLines(file, 100_000)).map((l) => l.line);
        assert.deepEqual(got, lines);
    });

    it('returns only the last maxLines lines, in file order', async () => {
        const lines = sampleLines(3000);
        const file = writeLines('tail.log', lines);
        const got = (await logReaderService.readLastLines(file, 250)).map((l) => l.line);
        assert.deepEqual(got, lines.slice(-250));
    });

    it('handles CRLF, a missing final newline and blank lines', async () => {
        const lines = ['first', '', 'third', ...sampleLines(800), 'last'];
        const file = writeLines('crlf.log', lines, '\r\n', false);
        const got = (await logReaderService.readLastLines(file, 100_000)).map((l) => l.line);
        assert.deepEqual(got, lines);
    });

    it('keeps only the start of a line longer than the limit, and the lines around it', async () => {
        const file = path.join(dir, 'huge-line.log');
        fs.writeFileSync(file, `before\nSTART${'x'.repeat(5 * 1024 * 1024)}END\nafter\n`);
        const got = (await logReaderService.readLastLines(file, 10)).map((l) => l.line);
        assert.equal(got.length, 3);
        assert.equal(got[0], 'before');
        assert.equal(got[2], 'after');
        assert.ok(got[1].startsWith('STARTxxx'));
        assert.ok(got[1].length <= 1024 * 1024 + 65536, `${got[1].length} characters kept`);
    });

    it('returns nothing for an empty file', async () => {
        const file = path.join(dir, 'empty.log');
        fs.writeFileSync(file, '');
        assert.deepEqual(await logReaderService.readLastLines(file, 10), []);
    });
});

describe('readCompleteLines (incremental rollup reader)', () => {
    it('reads complete lines and stops before a line still being written', async () => {
        const file = path.join(dir, 'grow.log');
        fs.writeFileSync(file, 'a 1\nb 2\nc par');
        const first = await readCompleteLines(file, 0, fs.statSync(file).size);
        assert.deepEqual(first.lines, ['a 1', 'b 2']);
        assert.equal(first.end, 8);

        fs.appendFileSync(file, 'tial\nd 4\n');
        const next = await readCompleteLines(file, first.end, fs.statSync(file).size);
        assert.deepEqual(next.lines, ['c partial', 'd 4']);
        assert.equal(next.end, fs.statSync(file).size);
    });

    it('reads every line once across 1 MB chunks, and can skip a first partial line', async () => {
        const lines = sampleLines(12_000);
        const file = writeLines('chunks.log', lines);
        const size = fs.statSync(file).size;
        assert.ok(size > 2 * 1024 * 1024);
        assert.deepEqual((await readCompleteLines(file, 0, size)).lines, lines);

        const from = lines[0].length + 5; // inside the second line
        const skipped = await readCompleteLines(file, from, size, true);
        assert.deepEqual(skipped.lines, lines.slice(2));
    });
});
