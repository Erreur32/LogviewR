/**
 * Session and account hardening (security audit, v0.17.9):
 * - registration only bootstraps the first admin, then closes;
 * - a token is tied to the account state: role read from the DB,
 *   disabled/deleted accounts and password changes invalidate it.
 *
 * Uses Node.js built-in test runner, in-memory SQLite (dynamic imports so
 * DATABASE_PATH is set before connection.ts reads it).
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';

const { initializeDatabase, closeDatabase } = await import('../../database/connection.js');
const { UserRepository } = await import('../../database/models/User.js');
const { authService } = await import('../authService.js');

const PW = 'dummy-pass-1';
const PW2 = 'dummy-pass-2';

describe('first-admin registration', () => {
    beforeEach(() => {
        closeDatabase();
        initializeDatabase();
    });
    afterEach(() => closeDatabase());

    it('creates the first account as admin', async () => {
        const user = await authService.registerFirstAdmin({ username: 'alice', email: 'a@example.test', password: PW });
        assert.equal(user.role, 'admin');
    });

    it('refuses any registration once an account exists', async () => {
        await authService.registerFirstAdmin({ username: 'alice', email: 'a@example.test', password: PW });
        await assert.rejects(
            authService.registerFirstAdmin({ username: 'mallory', email: 'm@example.test', password: PW }),
            /Registration is closed/
        );
        assert.equal(UserRepository.count(), 1);
    });

    it('createFirst is atomic: a second insert into a non-empty table is a no-op', () => {
        const first = UserRepository.createFirst({ username: 'a1', email: 'a1@example.test', password: '', role: 'admin' }, 'h');
        const second = UserRepository.createFirst({ username: 'a2', email: 'a2@example.test', password: '', role: 'admin' }, 'h');
        assert.ok(first);
        assert.equal(second, null);
    });
});

describe('authenticateSession', () => {
    let userId: number;

    beforeEach(async () => {
        closeDatabase();
        initializeDatabase();
        const user = await authService.registerFirstAdmin({ username: 'alice', email: 'a@example.test', password: PW });
        userId = user.id;
    });
    afterEach(() => closeDatabase());

    it('accepts a fresh login token and returns the DB role', async () => {
        const { token } = await authService.login('alice', PW);
        const session = await authService.authenticateSession(token);
        assert.deepEqual(session, { userId, username: 'alice', role: 'admin' });
    });

    it('applies a demotion at once (role is not taken from the token)', async () => {
        const { token } = await authService.login('alice', PW);
        UserRepository.update(userId, { role: 'user' });
        const session = await authService.authenticateSession(token);
        assert.equal(session.role, 'user');
    });

    it('rejects the token of a disabled account', async () => {
        const { token } = await authService.login('alice', PW);
        UserRepository.update(userId, { enabled: false });
        await assert.rejects(authService.authenticateSession(token), /disabled/);
    });

    it('rejects the token of a deleted account', async () => {
        const { token } = await authService.login('alice', PW);
        UserRepository.delete(userId);
        await assert.rejects(authService.authenticateSession(token), /not found/);
    });

    it('invalidates older tokens after a password change, and the new one works', async () => {
        const { token } = await authService.login('alice', PW);
        await authService.changePassword(userId, PW, PW2);
        await assert.rejects(authService.authenticateSession(token), /Session expired/);
        const fresh = authService.issueToken(UserRepository.findById(userId)!);
        assert.equal((await authService.authenticateSession(fresh)).userId, userId);
    });

    it('gives the same answer for an unknown user and a wrong password', async () => {
        await assert.rejects(authService.login('nobody', PW), /Invalid credentials/);
        await assert.rejects(authService.login('alice', 'wrong-pass'), /Invalid credentials/);
    });

    it('only says "disabled" to someone who knows the password', async () => {
        UserRepository.update(userId, { enabled: false });
        await assert.rejects(authService.login('alice', 'wrong-pass'), /Invalid credentials/);
        await assert.rejects(authService.login('alice', PW), /disabled/);
    });

    it('rejects a revoked (logged out) token', async () => {
        const { token } = await authService.login('alice', PW);
        authService.revokeToken(token);
        await assert.rejects(authService.authenticateSession(token), /revoked/);
    });
});
