/**
 * Key file of the two-factor secrets, their migration, and the command that turns two-factor off.
 */

import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvr-secret-'));
const dbPath = path.join(dir, 'test.db');
const keyFile = path.join(dir, 'secret.key');
process.env.DATABASE_PATH = dbPath;
process.env.NODE_ENV = 'test';

const { closeDatabase, getDatabase, initializeDatabase } = await import('../connection.js');
const { openSecret, SecretKeyError, sealSecret } = await import('../fieldEncryption.js');
const { authService, sessionFingerprint } = await import('../../services/authService.js');
const { UserRepository } = await import('../models/User.js');

const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const stored = (id: number) => (getDatabase().prepare('SELECT totp_secret AS s FROM users WHERE id = ?').get(id) as { s: string | null }).s;

describe('two-factor secrets at rest', () => {
    after(() => {
        closeDatabase();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('encrypts at the start the secrets written in clear, nothing of them stays in the files', async () => {
        initializeDatabase();
        await authService.registerFirstAdmin({ username: 'alice', email: 'a@example.test', password: 'dummy-pass-1' });
        assert.ok(!fs.existsSync(keyFile), 'no key without a secret');
        getDatabase().prepare('UPDATE users SET totp_secret = ?, totp_enabled_at = 1 WHERE id = 1').run(SECRET);
        assert.equal(openSecret(dbPath, 1, SECRET), SECRET, 'one in clear is still read');
        closeDatabase();
        initializeDatabase();
        assert.match(stored(1)!, /^v1:/);
        assert.equal(openSecret(dbPath, 1, stored(1)!), SECRET);
        for (const name of fs.readdirSync(dir)) assert.ok(!fs.readFileSync(path.join(dir, name)).includes(SECRET), name);
        const before = stored(1);
        closeDatabase();
        initializeDatabase();
        assert.equal(stored(1), before, 'once only');
    });

    it('keeps the key in its own file, for its owner only', () => {
        assert.equal(fs.statSync(keyFile).mode & 0o777, 0o600);
        const key = fs.readFileSync(keyFile, 'utf8').trim();
        assert.equal(Buffer.from(key, 'base64').length, 32);
        assert.ok(!fs.readFileSync(dbPath).includes(key));
    });

    it('ties a secret to its account, and notices any change', () => {
        assert.throws(() => openSecret(dbPath, 2, stored(1)!), SecretKeyError);
        const data = Buffer.from(stored(1)!.slice(3), 'base64');
        data[data.length - 1] ^= 1;
        assert.throws(() => openSecret(dbPath, 1, `v1:${data.toString('base64')}`), SecretKeyError);
    });

    it('says that the key is missing or wrong, and never replaces a file already there', () => {
        const key = fs.readFileSync(keyFile);
        fs.unlinkSync(keyFile);
        assert.throws(() => openSecret(dbPath, 1, stored(1)!), SecretKeyError);
        assert.ok(!fs.existsSync(keyFile), 'reading makes no new key');
        fs.writeFileSync(keyFile, 'damaged');
        assert.throws(() => sealSecret(dbPath, 1, SECRET), SecretKeyError);
        assert.equal(fs.readFileSync(keyFile, 'utf8'), 'damaged');
        fs.writeFileSync(keyFile, key);
        assert.equal(openSecret(dbPath, 1, stored(1)!), SECRET, 'put back, it works at once');
    });

    it('ends the sessions when two-factor is turned off from the command line', () => {
        const before = sessionFingerprint(UserRepository.findById(1)!);
        execFileSync(process.execPath, ['--import', 'tsx', 'server/cli/disableTwoFactor.ts', 'alice'], { env: process.env, stdio: 'pipe' });
        assert.equal(stored(1), null);
        assert.notEqual(sessionFingerprint(UserRepository.findById(1)!), before);
    });
});
