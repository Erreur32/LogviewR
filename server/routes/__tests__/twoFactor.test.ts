/**
 * Two-factor sign-in through the real routes: setup, code step, lockout, recovery, sessions.
 */

import { describe, it, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';

const { initializeDatabase, closeDatabase, getDatabase } = await import('../../database/connection.js');
const { authService } = await import('../../services/authService.js');
const { bruteForceProtection, ipLockKey, loginLockKey, userLockKey } = await import('../../services/bruteForceProtection.js');
const { errorHandler } = await import('../../middleware/errorHandler.js');
const { stepAt, totpCode } = await import('../../utils/totp.js');
const { default: usersRoutes } = await import('../users.js');
const { default: twoFactorRoutes } = await import('../twoFactor.js');

const PW = 'dummy-pass-1';
const NEW_PW = 'dummy-pass-2';

interface Answer {
    status: number;
    text: string;
    result?: Record<string, any>;
    code?: string;
}

describe('two-factor sign-in', () => {
    let server: http.Server;
    let base = '';
    let token = '';
    // Each test comes from its own address: the limits per address do not add up
    let address = 0;

    const call = async (method: string, url: string, body?: object, as = token): Promise<Answer> => {
        const res = await fetch(base + url, {
            method,
            headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `203.0.113.${address}`, ...(as ? { Authorization: `Bearer ${as}` } : {}) },
            body: body && JSON.stringify(body),
        });
        const text = await res.text();
        const json = JSON.parse(text);
        return { status: res.status, text, result: json.result, code: json.error?.code };
    };
    const login = (password = PW, username = 'alice') => call('POST', '/users/login', { username, password }, '');
    const challengeOf = async () => (await login()).result!.challenge as string;
    const sendCode = (challenge: string, code: string) => call('POST', '/users/login/code', { challenge, code }, '');
    const codeAt = (secret: string, offset: number) => totpCode(secret, stepAt(Date.now()) + offset);

    /** Turned on with the step before now: the codes of now and of the next step stay free */
    async function enable() {
        const { secret } = (await call('POST', '/two-factor/setup', { password: PW })).result!;
        const done = await call('POST', '/two-factor/enable', { code: codeAt(secret, -1) });
        token = done.result!.token;
        return { secret: secret as string, recoveryCodes: done.result!.recoveryCodes as string[] };
    }

    before(async () => {
        // The clock stands still in the middle of a step: a test never crosses a code change
        const now = Date.now();
        mock.timers.enable({ apis: ['Date'], now: now - (now % 30_000) + 15_000 });
        const app = express();
        app.use(express.json());
        app.use('/users', usersRoutes);
        app.use('/two-factor', twoFactorRoutes);
        app.use(errorHandler);
        server = app.listen(0, '127.0.0.1');
        await new Promise((resolve) => server.once('listening', resolve));
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    after(() => {
        server.close();
        closeDatabase();
        mock.timers.reset();
    });
    beforeEach(async () => {
        closeDatabase();
        initializeDatabase();
        address += 1;
        await authService.registerFirstAdmin({ username: 'alice', email: 'a@example.test', password: PW });
        token = (await authService.login('alice', PW)).token;
    });

    it('changes nothing for an account that does not use it', async () => {
        const ok = await login();
        assert.ok(ok.result!.token);
        assert.equal(ok.result!.user.totp, false);
        const wrong = await login('wrong-pass-1');
        assert.deepEqual([wrong.status, wrong.code], [401, 'INVALID_CREDENTIALS']);
    });

    it('needs the password, then a first code, and ends the other sessions', async () => {
        const other = token;
        assert.equal((await call('POST', '/two-factor/setup', { password: 'nope' })).code, 'INVALID_PASSWORD');
        const setup = await call('POST', '/two-factor/setup', { password: PW });
        assert.match(setup.result!.qrSvg, /^<svg /);
        assert.equal((await call('GET', '/two-factor')).result!.enabled, false);
        assert.equal((await call('POST', '/two-factor/enable', { code: '000000' })).code, 'INVALID_CODE');

        const done = await call('POST', '/two-factor/enable', { code: codeAt(setup.result!.secret, 0) });
        assert.equal(done.result!.recoveryCodes.length, 10);
        assert.equal((await call('GET', '/two-factor', undefined, other)).status, 401);
        token = done.result!.token;
        assert.deepEqual((await call('GET', '/two-factor')).result, { enabled: true, recoveryCodesLeft: 10, oldRecoveryCodes: false });
        assert.equal((await call('POST', '/two-factor/setup', { password: PW })).code, 'TWO_FACTOR_ON');
    });

    it('never sends the secret back with the accounts', async () => {
        const { secret } = await enable();
        for (const url of ['/users/me', '/users', '/users/1']) {
            const { text } = await call('GET', url);
            assert.ok(!text.includes(secret), url);
            assert.ok(!/secret|salt|passwordHash/i.test(text), url);
            assert.ok(text.includes('"totp":true'), url);
        }
    });

    it('asks the code after the password, each code once', async () => {
        const { secret } = await enable();
        const first = await login();
        assert.deepEqual(Object.keys(first.result!), ['challenge']);
        // The challenge is not a session
        assert.equal((await call('GET', '/users/me', undefined, first.result!.challenge)).status, 401);

        assert.equal((await sendCode(first.result!.challenge, '123456')).code, 'INVALID_CODE');
        const right = await sendCode(first.result!.challenge, codeAt(secret, 0));
        assert.equal((await call('GET', '/users/me', undefined, right.result!.token)).status, 200);
        assert.equal((await sendCode(first.result!.challenge, codeAt(secret, 1))).code, 'CHALLENGE_EXPIRED');
        assert.equal((await sendCode(await challengeOf(), codeAt(secret, 0))).code, 'INVALID_CODE');
        await assert.rejects(authService.login('alice', PW), /two-factor/);
    });

    it('takes a recovery code once', async () => {
        const { recoveryCodes } = await enable();
        const typed = recoveryCodes[0].toUpperCase().replace(/-/g, ' ');
        assert.ok((await sendCode(await challengeOf(), typed)).result!.token);
        assert.equal((await call('GET', '/two-factor')).result!.recoveryCodesLeft, 9);
        assert.equal((await sendCode(await challengeOf(), typed)).code, 'INVALID_CODE');
    });

    it('still takes the shorter recovery codes made before, once, and says they are old', async () => {
        await enable();
        const old = (code: string) => getDatabase().prepare('INSERT INTO recovery_codes (user_id, code_hash) VALUES (1, ?)').run(createHash('sha256').update(code).digest('hex'));
        old('k7m2x3qd4f');
        // Not marked as a long one: a long code never matches it
        old('k7m2x3qd4fk7m2x3');
        assert.equal((await call('GET', '/two-factor')).result!.oldRecoveryCodes, true);
        assert.ok((await sendCode(await challengeOf(), 'K7M2-X3QD-4F')).result!.token);
        assert.equal((await sendCode(await challengeOf(), 'k7m2-x3qd-4f')).code, 'INVALID_CODE');
        assert.equal((await sendCode(await challengeOf(), 'k7m2-x3qd-4fk7-m2x3')).code, 'INVALID_CODE');
    });

    it('asks the code when two-factor is turned on during the check of the password', async () => {
        const { secret } = (await call('POST', '/two-factor/setup', { password: PW })).result!;
        const { enableTwoFactor } = await import('../../services/twoFactorService.js');
        const signIn = authService.checkCredentials('alice', PW);
        assert.ok(enableTwoFactor(1, codeAt(secret, -1)));
        assert.equal((await signIn).totp, true);
    });

    it('refuses a password changed, or an account deleted, during its check', async () => {
        const changed = authService.checkCredentials('alice', PW);
        getDatabase().prepare("UPDATE users SET password_hash = 'other' WHERE id = 1").run();
        await assert.rejects(changed, { code: 'INVALID_CREDENTIALS' });
        await authService.register({ username: 'bob', email: 'b@example.test', password: PW, role: 'user' });
        const deleted = authService.checkCredentials('bob', PW);
        getDatabase().prepare("DELETE FROM users WHERE username = 'bob'").run();
        await assert.rejects(deleted, { code: 'INVALID_CREDENTIALS' });
    });

    it('limits the tries of the first code, like those of a sign-in', async () => {
        const { secret } = (await call('POST', '/two-factor/setup', { password: PW })).result!;
        for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/two-factor/enable', { code: '000000' })).code, 'INVALID_CODE');
        assert.equal((await call('POST', '/two-factor/enable', { code: codeAt(secret, 0) })).code, 'ACCOUNT_LOCKED');
        assert.equal((await call('GET', '/two-factor')).result!.enabled, false);
    });

    it('forgets a setup after ten minutes, and counts nothing without one', async () => {
        const { secret } = (await call('POST', '/two-factor/setup', { password: PW })).result!;
        const { SETUP_TTL_MS, enableTwoFactor } = await import('../../services/twoFactorService.js');
        mock.timers.tick(SETUP_TTL_MS);
        assert.equal(enableTwoFactor(1, codeAt(secret, 0)), null);
        for (let i = 0; i < 6; i++) assert.equal((await call('POST', '/two-factor/enable', { code: codeAt(secret, 0) })).code, 'TWO_FACTOR_NOT_STARTED');
        await enable();
    });

    it('locks after five wrong codes, whatever the right password typed in between', async () => {
        const { secret } = await enable();
        const first = await challengeOf();
        for (let i = 0; i < 4; i++) assert.equal((await sendCode(first, '000000')).code, 'INVALID_CODE');
        const second = await challengeOf();
        await sendCode(second, '000000');
        // From another address too, and with a good code
        address += 100;
        assert.equal((await sendCode(second, codeAt(secret, 0))).code, 'ACCOUNT_LOCKED');
        assert.equal((await login()).code, 'ACCOUNT_LOCKED');
        // A new username does not start a new count
        await call('PUT', '/users/1', { username: 'alice2' });
        assert.equal((await login(PW, 'alice2')).code, 'ACCOUNT_LOCKED');
        address -= 100;
    });

    it('counts a wrong code like a wrong password, and the right password clears nothing', async () => {
        const { secret } = await enable();
        const here = `203.0.113.${address}`;
        const counts = () => [loginLockKey('alice', here), ipLockKey(here), userLockKey('alice')].map((key) => bruteForceProtection.failuresOf(key));
        await login('wrong-pass-1');
        const challenge = await challengeOf();
        assert.deepEqual(counts(), [1, 1, 1], 'the right password is neither a failure nor a pardon');
        await sendCode(challenge, '000000');
        assert.deepEqual(counts(), [2, 2, 2]);
        assert.ok((await sendCode(challenge, codeAt(secret, 0))).result!.token);
        assert.deepEqual(counts(), [0, 2, 0], 'a whole sign-in clears the account, never the address');
    });

    it('counts the requests sent together before their password is checked', async () => {
        const answers = await Promise.all(Array.from({ length: 9 }, () => login('wrong-pass-1')));
        const codes = answers.map((a) => a.code).sort();
        assert.deepEqual(codes, [...Array(4).fill('ACCOUNT_LOCKED'), ...Array(5).fill('INVALID_CREDENTIALS')]);
        assert.equal((await login()).code, 'ACCOUNT_LOCKED', 'the right password too');
    });

    it('locks the current password asked before a new one, like a sign-in', async () => {
        const change = (oldPassword: unknown, password = NEW_PW) => call('PUT', '/users/1', { oldPassword, password });
        assert.equal((await change('wrong-pass-1')).code, 'WRONG_PASSWORD');
        assert.equal((await change(['array'])).code, 'WRONG_PASSWORD');
        const ok = await change(PW);
        assert.ok(ok.result!.token);
        token = ok.result!.token;
        // The right one neither counts nor clears: three wrong ones are left
        for (let i = 0; i < 3; i++) assert.equal((await change('wrong-pass-1', 'dummy-pass-3')).code, 'WRONG_PASSWORD');
        address += 100; // from every address
        assert.equal((await change(NEW_PW, 'dummy-pass-3')).code, 'ACCOUNT_LOCKED');
        address -= 100;
        assert.ok(await authService.login('alice', NEW_PW), 'the password did not change');
    });

    it('keeps the secret encrypted, and takes a recovery code when the key is lost', async () => {
        const { secret, recoveryCodes } = await enable();
        const stored = () => (getDatabase().prepare('SELECT totp_secret AS s FROM users WHERE id = 1').get() as { s: string }).s;
        assert.ok(stored().startsWith('v1:') && !stored().includes(secret));
        // Encrypted with another key: what a lost key file leads to
        getDatabase().prepare('UPDATE users SET totp_secret = ? WHERE id = 1').run(`v1:${Buffer.alloc(60, 7).toString('base64')}`);
        const challenge = await challengeOf();
        for (let i = 0; i < 6; i++) assert.equal((await sendCode(challenge, codeAt(secret, 0))).code, 'TWO_FACTOR_KEY_LOST');
        const back = await sendCode(challenge, recoveryCodes[0]);
        assert.ok(back.result!.token);
        const off = await call('POST', '/two-factor/disable', { password: PW, code: recoveryCodes[1] }, back.result!.token);
        assert.ok(off.result!.token, 'two-factor can then be turned off, and set up again');
    });

    it('drops the challenge after five wrong codes, five minutes, or a new password', async () => {
        const { secret } = await enable();
        const changed = await challengeOf();
        await authService.changePassword(1, PW, NEW_PW);
        assert.equal((await sendCode(changed, codeAt(secret, 0))).code, 'CHALLENGE_EXPIRED');
        await authService.changePassword(1, NEW_PW, PW);
        const { CHALLENGE_TTL_MS, createChallenge, failChallenge, findChallenge } = await import('../../services/twoFactorService.js');
        const late = createChallenge(1, 'x');
        assert.ok(findChallenge(late));
        assert.equal(findChallenge(late, Date.now() + CHALLENGE_TTL_MS), null);
        const tried = createChallenge(1, 'x');
        for (let i = 0; i < 5; i++) failChallenge(tried);
        assert.equal(findChallenge(tried), null);
    });

    it('is changed or turned off only with the password and a code', async () => {
        const passwordOnly = token;
        const { secret, recoveryCodes } = await enable();
        assert.equal((await call('POST', '/two-factor/disable', { password: 'nope', code: codeAt(secret, 0) })).code, 'INVALID_PASSWORD');
        assert.equal((await call('POST', '/two-factor/disable', { password: PW, code: '000000' })).code, 'INVALID_CODE');
        const fresh = await call('POST', '/two-factor/recovery-codes', { password: PW, code: codeAt(secret, 0) });
        assert.ok(!fresh.result!.recoveryCodes.includes(recoveryCodes[0]));

        const off = await call('POST', '/two-factor/disable', { password: PW, code: codeAt(secret, 1) });
        assert.equal((await call('GET', '/two-factor', undefined, off.result!.token)).result!.enabled, false);
        // A session opened before two-factor does not come back to life
        assert.equal((await call('GET', '/users/me', undefined, passwordOnly)).status, 401);
        assert.ok((await login()).result!.token);
    });

    it('can be removed by an admin for someone else only', async () => {
        await authService.register({ username: 'bob', email: 'b@example.test', password: PW, role: 'user' });
        const admin = token;
        token = (await authService.login('bob', PW)).token;
        await enable();
        const bob = token;
        assert.equal((await call('DELETE', '/two-factor/users/1', undefined, bob)).status, 403);
        token = admin;
        await enable();
        assert.equal((await call('DELETE', '/two-factor/users/1')).code, 'TWO_FACTOR_OWN');
        assert.equal((await call('DELETE', '/two-factor/users/2')).status, 200);
        assert.equal((await call('GET', '/users/me', undefined, bob)).status, 401);
        assert.ok((await login(PW, 'bob')).result!.token);
        assert.equal((getDatabase().prepare('SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = 2').get() as { n: number }).n, 0);
    });
});
