/**
 * v0.18.16 bounds (audit run-5):
 * - readLogFile closes its file when it stops at maxLines (short lines left readline paused
 *   with the stream open: one leaked fd per capped read);
 * - generate-regex refuses oversized lines and too many fields (was quadratic in the field count).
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
import { generateRegexFromLogLine, MAX_GENERATE_REGEX_CHARS, MAX_GENERATE_REGEX_TOKENS } from '../regexGeneratorService.js';

const openFds = (): number => fs.readdirSync('/proc/self/fd').length;

describe('readLogFile early stop', () => {
    let dir: string;
    before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-caps-')); });
    after(() => { fs.rmSync(dir, { recursive: true, force: true }); });

    it('releases the file descriptor when maxLines stops the read', { skip: !fs.existsSync('/proc/self/fd') }, async () => {
        const file = path.join(dir, 'short.log');
        // Short lines: the first 64 KB chunk holds thousands of them, readline pauses the stream
        fs.writeFileSync(file, Array.from({ length: 20_000 }, (_, i) => `l${i}`).join('\n') + '\n');
        const before = openFds();
        for (let i = 0; i < 20; i++) {
            const lines = await logReaderService.readLogFile(file, { maxLines: 50 });
            assert.equal(lines.length, 50);
        }
        for (let i = 0; i < 50 && openFds() > before; i++) await sleep(20);
        assert.ok(openFds() <= before + 1, `fds before ${before}, after ${openFds()}`);
    });
});

describe('generateRegexFromLogLine bounds', () => {
    it('refuses a line over the length cap', () => {
        assert.throws(() => generateRegexFromLogLine('a'.repeat(MAX_GENERATE_REGEX_CHARS + 1)), RangeError);
    });

    it('refuses a line with too many fields', () => {
        const line = Array.from({ length: MAX_GENERATE_REGEX_TOKENS + 1 }, () => 'x').join(' ');
        assert.throws(() => generateRegexFromLogLine(line), RangeError);
    });

    it('still names repeated fields uniquely', () => {
        const { groups } = generateRegexFromLogLine('1.2.3.4 5.6.7.8 GET 200 200');
        assert.equal(new Set(groups).size, groups.length);
    });
});
