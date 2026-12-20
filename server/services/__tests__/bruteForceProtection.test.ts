/**
 * Counts and locks of the failed sign-ins: 5 for an account from an address, 20 for an address,
 * 100 for an account, kept in the database.
 */

import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvr-lockout-'));
process.env.DATABASE_PATH = path.join(dir, 'test.db');
process.env.NODE_ENV = 'test';

const { closeDatabase, getDatabase, initializeDatabase } = await import('../../database/connection.js');
const { bruteForceProtection: guard, ipLockKey, loginLockKey, userLockKey } = await import('../bruteForceProtection.js');
const { beginLogin } = await import('../loginGuard.js');

const MIN = 60_000;
const alice = { id: 1, username: 'alice', lastLoginIp: '198.51.100.1' };
const fail = async (username: string, ip: string, account: typeof alice | null = null) => (await beginLogin(username, account, ip)).failed();
const refused = (code: string) => (error: { code?: string }) => error.code === code;

describe('failed sign-ins', () => {
    before(() => initializeDatabase());
    after(() => {
        closeDatabase();
        fs.rmSync(dir, { recursive: true, force: true });
    });
    beforeEach(() => { getDatabase().exec('DELETE FROM login_failures'); });

    it('locks an account from one address after 5, not from the others', async () => {
        for (let i = 0; i < 5; i++) await fail('alice', '192.0.2.1');
        await assert.rejects(beginLogin('alice', null, '192.0.2.1'), refused('ACCOUNT_LOCKED'));
        (await beginLogin('alice', null, '192.0.2.2')).passed();
        (await beginLogin('bob', null, '192.0.2.1')).passed();
    });

    it('locks an address after 20, and a sign-in does not clear it', async () => {
        for (let i = 0; i < 19; i++) await fail(`user${i}`, '192.0.2.1');
        (await beginLogin('mallory', null, '192.0.2.1')).signedIn();
        assert.equal(guard.failuresOf(ipLockKey('192.0.2.1')), 19);
        await fail('other', '192.0.2.1');
        await assert.rejects(beginLogin('mallory', null, '192.0.2.1'), refused('IP_BLOCKED'));
    });

    it('locks an account after 100 from everywhere, except for the address it last came from', async () => {
        for (let i = 0; i < 100; i++) await fail('alice', `192.0.2.${i}`, alice);
        await assert.rejects(beginLogin('alice', alice, '203.0.113.9'), refused('ACCOUNT_LOCKED'));
        (await beginLogin('alice', alice, alice.lastLoginIp)).passed();
        for (let i = 0; i < 5; i++) await fail('alice', alice.lastLoginIp, alice);
        await assert.rejects(beginLogin('alice', alice, alice.lastLoginIp), refused('ACCOUNT_LOCKED'), 'this address keeps its own limit');
    });

    it('counts an IPv6 client by its /64', async () => {
        for (let i = 0; i < 5; i++) await fail('alice', `2001:db8:1:2::${i + 1}`);
        await assert.rejects(beginLogin('alice', null, '2001:db8:1:2:ffff::9'), refused('ACCOUNT_LOCKED'));
        (await beginLogin('alice', null, '2001:db8:1:3::1')).passed();
        assert.equal(ipLockKey('2001:DB8:1:2::5'), 'ip:2001:db8:1:2::/64');
        assert.equal(ipLockKey('::ffff:192.0.2.1'), 'ip:192.0.2.1');
    });

    it('survives a restart, locks, counts and settings', async () => {
        for (let i = 0; i < 5; i++) await fail('alice', '192.0.2.1');
        await fail('bob', '192.0.2.2');
        guard.setConfig({ maxAttempts: 3, lockoutDuration: 20 });
        closeDatabase();
        initializeDatabase();
        await assert.rejects(beginLogin('alice', null, '192.0.2.1'), refused('ACCOUNT_LOCKED'));
        assert.equal(guard.failuresOf(loginLockKey('bob', '192.0.2.2')), 1);
        assert.deepEqual([guard.getConfig().maxAttempts, guard.getConfig().lockoutDuration], [3, 20]);
        guard.setConfig({ maxAttempts: 5, lockoutDuration: 15 });
    });

    it('holds a lock 15 minutes even when the 30 minute window ends first, then starts afresh', () => {
        const key = loginLockKey('alice', '192.0.2.1');
        const t0 = Date.now();
        assert.equal(guard.reserve([key], undefined, t0), null);
        for (let i = 0; i < 4; i++) guard.reserve([key], undefined, t0 + 29 * MIN);
        assert.equal(guard.reserve([key], undefined, t0 + 43 * MIN), key);
        guard.cleanup(t0 + 43 * MIN);
        assert.ok(guard.isBlocked(key, t0 + 43 * MIN));
        assert.equal(guard.reserve([key], undefined, t0 + 45 * MIN), null);
        assert.equal(guard.failuresOf(key, t0 + 45 * MIN), 1);
        assert.equal(guard.failuresOf(key, t0 + 76 * MIN), 0, 'forgotten after the window');
    });

    it('never mixes a username with an address, lists the locks and lifts them', async () => {
        for (let i = 0; i < 5; i++) await fail('192.0.2.10', '198.51.100.7');
        assert.equal(guard.failuresOf(ipLockKey('192.0.2.10')), 0);
        assert.equal(guard.failuresOf(userLockKey('192.0.2.10')), 5);
        const [locked] = guard.getBlockedIdentifiers();
        assert.equal(locked.identifier, 'login:198.51.100.7 192.0.2.10');
        assert.equal(guard.unblock(locked.identifier), true);
        (await beginLogin('192.0.2.10', null, '198.51.100.7')).passed();
    });
});
