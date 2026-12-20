import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base32Decode, base32Encode, newRecoveryCodes, newTotpSecret, normalizeRecoveryCode, otpauthUri, stepAt, totpCode, verifyTotp } from '../totp.js';

// RFC 6238 appendix B, SHA-1 key "12345678901234567890": the last 6 of its 8 digit codes
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

test('codes match the RFC 6238 test vectors', () => {
    const vectors: [number, string][] = [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037']];
    for (const [seconds, code] of vectors) assert.equal(totpCode(RFC_SECRET, stepAt(seconds * 1000)), code);
});

test('base32 goes both ways', () => {
    assert.equal(base32Encode(Buffer.from('foobar')), 'MZXW6YTBOI');
    assert.equal(base32Decode('MZXW6YTBOI').toString(), 'foobar');
    assert.equal(base32Decode(newTotpSecret()).length, 20);
    assert.throws(() => base32Decode('not base32!'));
});

test('one step of drift is accepted, each code only once', () => {
    const now = 1_800_000_000_000;
    const step = stepAt(now);
    for (const offset of [-1, 0, 1]) assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step + offset), null, now), step + offset);
    assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 2), null, now), null);
    assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step), step, now), null);
    assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step).replace(/^(\d{3})/, '$1 '), null, now), step);
    for (const junk of ['abcdef', '1234567', '']) assert.equal(verifyTotp(RFC_SECRET, junk, null, now), null);
});

test('the link of the QR code and the recovery codes', () => {
    assert.equal(otpauthUri('alice', 'ABC'), 'otpauth://totp/LogviewR%3Aalice?secret=ABC&issuer=LogviewR&algorithm=SHA1&digits=6&period=30');
    const codes = newRecoveryCodes();
    assert.equal(new Set(codes).size, 10);
    for (const code of codes) assert.match(code, /^[a-z2-7]{4}-[a-z2-7]{4}-[a-z2-7]{2}$/);
    assert.equal(normalizeRecoveryCode(' K7M2-x3qd 4F '), 'k7m2x3qd4f');
});
