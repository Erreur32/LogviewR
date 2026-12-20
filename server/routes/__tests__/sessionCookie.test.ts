/**
 * Session cookie of the interface through the real routes: never readable by a page, never accepted
 * from another site, and the Bearer tokens of the scripts unchanged.
 */

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';

const { initializeDatabase, closeDatabase } = await import('../../database/connection.js');
const { authService } = await import('../../services/authService.js');
const { redeemWsTicket } = await import('../../services/wsTicketService.js');
const { errorHandler } = await import('../../middleware/errorHandler.js');
const { isTrustedProxy } = await import('../../utils/clientIp.js');
const { stepAt, totpCode } = await import('../../utils/totp.js');
const { default: usersRoutes } = await import('../users.js');
const { default: twoFactorRoutes } = await import('../twoFactor.js');

const PW = 'dummy-pass-1';
const NEW_PW = 'dummy-pass-2';

interface Answer { status: number; code?: string; result: Record<string, any>; setCookie: string }

describe('session cookie of the interface', () => {
    let server: http.Server;
    let port = 0;
    let own = '';
    // Each test comes from its own address: the limits per address do not add up
    let address = 0;

    const call = (method: string, path: string, headers: Record<string, string>, body?: object): Promise<Answer> => new Promise((resolve, reject) => {
        const req = http.request({ port, host: '127.0.0.1', method, path, headers: {
            'Content-Type': 'application/json', 'X-Forwarded-For': `203.0.113.${address}`, ...headers
        } }, (res) => {
            let text = '';
            res.on('data', (part: Buffer) => { text += part.toString(); });
            res.on('end', () => {
                const json = JSON.parse(text);
                resolve({ status: res.statusCode ?? 0, code: json.error?.code, result: json.result, setCookie: (res.headers['set-cookie'] ?? []).join('\n') });
            });
        });
        req.on('error', reject);
        req.end(body && JSON.stringify(body));
    });
    const cookieIn = (answer: Answer) => answer.setCookie.split(';')[0];
    const signIn = (headers: Record<string, string> = { Origin: own }, asCookie = true) =>
        call('POST', '/users/login', headers, { username: 'alice', password: PW, ...(asCookie ? { session: 'cookie' } : {}) });

    before(async () => {
        const app = express();
        app.set('trust proxy', isTrustedProxy);
        app.use(express.json());
        app.use('/users', usersRoutes);
        app.use('/two-factor', twoFactorRoutes);
        app.use(errorHandler);
        server = app.listen(0, '127.0.0.1');
        await new Promise((resolve) => server.once('listening', resolve));
        port = (server.address() as AddressInfo).port;
        own = `http://127.0.0.1:${port}`;
    });
    after(() => {
        server.close();
        closeDatabase();
    });
    beforeEach(async () => {
        closeDatabase();
        initializeDatabase();
        address += 1;
        await authService.registerFirstAdmin({ username: 'alice', email: 'a@example.test', password: PW });
    });

    it('puts the session in a cookie no script can read, and nowhere in the answer', async () => {
        const answer = await signIn();
        assert.match(answer.setCookie, /^logviewr_session=[\w.-]+; Path=\/; Expires=[^;]+; HttpOnly; SameSite=Strict$/);
        assert.equal(answer.result.token, undefined);
        assert.equal(answer.result.user.username, 'alice');
        const days = (Date.parse(/Expires=([^;]+)/.exec(answer.setCookie)![1]) - Date.now()) / 86_400_000;
        assert.ok(days > 6.9 && days <= 7, 'the cookie ends with the session');
        assert.equal((await call('GET', '/users/me', { Cookie: `other=1; ${cookieIn(answer)}` })).result.username, 'alice');
        assert.equal((await call('GET', '/users/me', {})).code, 'NO_TOKEN');
    });

    it('over HTTPS, uses a Secure cookie that a sibling domain cannot plant', async () => {
        const https = { 'X-Forwarded-Proto': 'https', Host: 'logs.example.test' };
        const answer = await signIn({ ...https, 'Sec-Fetch-Site': 'same-origin', Origin: 'https://logs.example.test' });
        assert.match(answer.setCookie, /^__Host-logviewr_session=.+; Path=\/; .*HttpOnly; Secure; SameSite=Strict$/);
        assert.doesNotMatch(answer.setCookie, /Domain/i);
        const cookie = cookieIn(answer);
        assert.equal((await call('GET', '/users/me', { ...https, Cookie: cookie })).status, 200);
        assert.equal((await call('GET', '/users/me', { ...https, Cookie: cookie.replace('__Host-', '') })).code, 'NO_TOKEN');
    });

    it('refuses the cookie sent by any other site, even of the same domain', async () => {
        const Cookie = cookieIn(await signIn());
        const refused: [string, Record<string, string>][] = [
            ['POST', { Origin: 'http://evil.test' }],
            ['POST', { Origin: 'null' }],
            ['POST', { Origin: `http://127.0.0.1:${port + 1}` }],
            ['POST', {}],
            ['GET', { Origin: 'http://evil.test' }],
            ['GET', { 'Sec-Fetch-Site': 'same-site' }],
            ['GET', { 'Sec-Fetch-Site': 'cross-site' }],
            ['POST', { 'Sec-Fetch-Site': 'same-site', Origin: own }],
            ['POST', { 'Sec-Fetch-Site': 'none' }]
        ];
        for (const [method, headers] of refused) {
            const answer = await call(method, method === 'GET' ? '/users/me' : '/users/logout', { Cookie, ...headers });
            assert.deepEqual([answer.status, answer.code, answer.setCookie], [403, 'CROSS_ORIGIN', ''], `${method} ${JSON.stringify(headers)}`);
        }
        // Still open, and a typed address works
        assert.equal((await call('GET', '/users/me', { Cookie, 'Sec-Fetch-Site': 'none' })).status, 200);
        // Nobody signs a browser in from elsewhere
        assert.equal((await signIn({ Origin: 'http://evil.test' })).code, 'CROSS_ORIGIN');
    });

    it('believes the address and the scheme only of a declared proxy', async () => {
        const Cookie = cookieIn(await signIn());
        const viaProxy = { Cookie, Host: 'inner:3000', 'X-Forwarded-Host': 'logs.example.test', Origin: 'http://logs.example.test' };
        assert.equal((await call('POST', '/users/ws-ticket', viaProxy)).status, 200);
        assert.equal((await call('POST', '/users/ws-ticket', { ...viaProxy, Host: 'logs.example.test:80', 'X-Forwarded-Host': '' })).status, 200);
        assert.equal((await call('POST', '/users/ws-ticket', { ...viaProxy, 'X-Forwarded-Host': '' })).code, 'CROSS_ORIGIN');
    });

    it('keeps the tokens of the scripts as they were', async () => {
        const answer = await signIn({}, false);
        assert.equal(answer.setCookie, '');
        const Authorization = `Bearer ${answer.result.token}`;
        assert.equal((await call('GET', '/users/me', { Authorization, Origin: 'http://evil.test' })).status, 200);
        assert.equal((await call('POST', '/users/logout', { Authorization })).status, 200);
        assert.equal((await call('GET', '/users/me', { Authorization })).code, 'AUTH_FAILED');
    });

    it('reads the cookie next to the password a proxy asks, and keeps it when a script token is wrong', async () => {
        const Cookie = cookieIn(await signIn());
        assert.equal((await call('GET', '/users/me', { Cookie, Authorization: 'Basic eDp5' })).status, 200);
        const wrong = await call('GET', '/users/me', { Cookie, Authorization: 'Bearer wrong' });
        assert.deepEqual([wrong.status, wrong.setCookie], [401, '']);
    });

    it('signs out for good: cookie removed, and a copy of it refused', async () => {
        const Cookie = cookieIn(await signIn());
        const out = await call('POST', '/users/logout', { Cookie, Origin: own });
        assert.match(out.setCookie, /^logviewr_session=; .*Expires=Thu, 01 Jan 1970/);
        const copy = await call('GET', '/users/me', { Cookie });
        assert.equal(copy.status, 401);
        assert.match(copy.setCookie, /^logviewr_session=;/);
    });

    it('opens the live view with a ticket of this session', async () => {
        const Cookie = cookieIn(await signIn());
        const { result } = await call('POST', '/users/ws-ticket', { Cookie, Origin: own });
        assert.equal(redeemWsTicket(result.ticket), Cookie.split('=')[1]);
    });

    it('goes on with a new cookie after a new password, the old one ends', async () => {
        const Cookie = cookieIn(await signIn());
        const changed = await call('PUT', '/users/1', { Cookie, Origin: own }, { oldPassword: PW, password: NEW_PW });
        assert.equal(changed.result.token, undefined);
        assert.equal((await call('GET', '/users/me', { Cookie })).status, 401);
        assert.equal((await call('GET', '/users/me', { Cookie: cookieIn(changed) })).status, 200);
    });

    it('works with two-factor, from the setup to the code', async () => {
        const first = { Cookie: cookieIn(await signIn()), Origin: own };
        const { secret } = (await call('POST', '/two-factor/setup', first, { password: PW })).result;
        const codeAt = (offset: number) => totpCode(secret, stepAt(Date.now()) + offset);
        const on = await call('POST', '/two-factor/enable', first, { code: codeAt(-1) });
        assert.deepEqual(Object.keys(on.result), ['recoveryCodes']);
        assert.equal((await call('GET', '/users/me', { Cookie: cookieIn(on) })).result.totp, true);

        const step = await signIn();
        assert.deepEqual([Object.keys(step.result), step.setCookie], [['challenge'], '']);
        const done = await call('POST', '/users/login/code', { Origin: own }, { challenge: step.result.challenge, code: on.result.recoveryCodes[0], session: 'cookie' });
        assert.equal(done.result.token, undefined);
        const off = await call('POST', '/two-factor/disable', { Cookie: cookieIn(done), Origin: own }, { password: PW, code: on.result.recoveryCodes[1] });
        assert.deepEqual(off.result, {});
        assert.equal((await call('GET', '/users/me', { Cookie: cookieIn(off) })).result.totp, false);
    });
});
