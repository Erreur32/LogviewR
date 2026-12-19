/**
 * HTTP reads, search, analysis and statistics check the file really opened, not only its path:
 * a log replaced by a symbolic link after the path check must not be read (audit run-6,
 * http-read-check-open). The links below stand for a file replaced just after that check.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as zlib from 'node:zlib';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';

// Dynamic imports: connection.ts reads DATABASE_PATH at load time.
const { initializeDatabase, closeDatabase } = await import('../../database/connection.js');
const { PluginConfigRepository } = await import('../../database/models/PluginConfig.js');
const { logReaderService, readCompleteLines, LogFileRefusedError } = await import('../logReaderService.js');
const { isRealPathUnderRoots, openedPathCheck } = await import('../logPathGuard.js');
const { analyzeSingleFile } = await import('../errorSummaryService.js');
const { parsePlannedFile } = await import('../logAnalyticsService.js');
const { domainFromLogContent } = await import('../logFileDomain.js');
const { detectLogFormat } = await import('../../plugins/host-system/LogFormatDetector.js');

const LINE = '2026/12/19 10:00:00 [error] 1#1: *1 failed, client: 192.0.2.1, server: private.example.test, request: "GET / HTTP/1.1"\n';

describe('reads refuse a file replaced by a link', () => {
    let dir = '';
    let link = '';
    let gzLink = '';
    let real = '';
    let check: (realPath: string) => boolean;

    before(() => {
        initializeDatabase();
        dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-opened-')));
        const logs = path.join(dir, 'logs');
        fs.mkdirSync(logs);
        real = path.join(logs, 'real_error.log');
        link = path.join(logs, 'error.log');
        gzLink = path.join(logs, 'old.log.gz');
        fs.writeFileSync(real, LINE);
        fs.writeFileSync(path.join(dir, 'outside.txt'), LINE);
        fs.writeFileSync(path.join(dir, 'outside.gz'), zlib.gzipSync(LINE));
        fs.symlinkSync(path.join(dir, 'outside.txt'), link);
        fs.symlinkSync(path.join(dir, 'outside.gz'), gzLink);
        PluginConfigRepository.upsert({ pluginId: 'nginx', enabled: true, settings: { basePath: logs } });
        check = (p) => isRealPathUnderRoots(p, [logs]);
    });
    after(() => {
        closeDatabase();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('every reader, plain and .gz', async () => {
        const options = { isAllowedPath: check, readCompressed: true };
        for (const file of [link, gzLink]) {
            await assert.rejects(logReaderService.readLogFile(file, options), LogFileRefusedError);
            await assert.rejects(logReaderService.readLastLines(file, 10, options), LogFileRefusedError);
        }
        await assert.rejects(readCompleteLines(link, 0, LINE.length, false, check), LogFileRefusedError);
        assert.equal((await logReaderService.readLastLines(real, 10, options)).length, 1);
        assert.equal((await readCompleteLines(real, 0, LINE.length, false, check)).lines.length, 1);
    });

    it('the check built from the plugin settings', () => {
        const allowed = openedPathCheck('nginx');
        assert.ok(allowed(real));
        assert.ok(!allowed(path.join(dir, 'outside.txt')));
        assert.ok(!openedPathCheck('unknown-plugin')(real));
    });

    it('file analysis', async () => {
        const refused = await analyzeSingleFile('nginx', link, false);
        assert.equal(refused.summary, null);
        assert.ok(refused.error);
        assert.equal((await analyzeSingleFile('nginx', real, false)).error, null);
    });

    it('log analytics', async () => {
        const file = { path: link, type: 'access', size: LINE.length, modified: new Date() };
        await assert.rejects(parsePlannedFile('nginx', file, false, 100), LogFileRefusedError);
    });

    it('domain and format detection', async () => {
        assert.equal(await domainFromLogContent(link, check), undefined);
        assert.equal(await domainFromLogContent(gzLink, check), undefined);
        assert.equal(await domainFromLogContent(real, check), 'private.example.test');
        assert.equal(await detectLogFormat(link, 50, check), null);
    });
});
