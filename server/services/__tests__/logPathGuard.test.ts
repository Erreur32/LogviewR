/**
 * Tests for the log path guard: reads are limited to the configured log directories.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';

// Dynamic import: logPathGuard -> repositories -> connection.ts reads DATABASE_PATH at load time.
const { isPathUnderRoots } = await import('../logPathGuard.js');

const ROOTS = ['/var/log', '/home/docker/npm/data/logs', '/opt/app/custom.log'];

describe('isPathUnderRoots', () => {
    it('accepts files under a root, the root itself and a listed file', () => {
        assert.ok(isPathUnderRoots('/var/log/nginx/access.log', ROOTS));
        assert.ok(isPathUnderRoots('/home/docker/npm/data/logs/proxy-host-1_access.log', ROOTS));
        assert.ok(isPathUnderRoots('/opt/app/custom.log', ROOTS));
    });

    it('maps the container prefix /host back to host paths', () => {
        assert.ok(isPathUnderRoots('/host/var/log/syslog', ROOTS));
        assert.ok(!isPathUnderRoots('/host/etc/shadow', ROOTS));
    });

    it('rejects other files, prefix tricks, traversal and null bytes', () => {
        for (const bad of ['/etc/shadow', '/var/logs-other/x.log', '/var/log/../../etc/passwd', '/opt/app/custom.log.bak', '/var/log/a\0b']) {
            assert.ok(!isPathUnderRoots(bad, ROOTS), bad);
        }
    });

    it('never treats / as an allowed root', () => {
        assert.ok(!isPathUnderRoots('/etc/shadow', ['/']));
    });
});

describe('isPathUnderRoots with symlinks', () => {
    it('refuses a link inside an allowed directory that points outside it', async () => {
        const fs = await import('node:fs');
        const os = await import('node:os');
        const path = await import('node:path');
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvr-guard-'));
        const logs = path.join(dir, 'logs');
        const secret = path.join(dir, 'secret.txt');
        fs.mkdirSync(logs);
        fs.writeFileSync(secret, 'x');
        fs.writeFileSync(path.join(logs, 'real.log'), 'x');
        fs.symlinkSync(secret, path.join(logs, 'evil.log'));
        try {
            const roots = [logs];
            assert.ok(isPathUnderRoots(path.join(logs, 'real.log'), roots));
            assert.ok(!isPathUnderRoots(path.join(logs, 'evil.log'), roots));
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
