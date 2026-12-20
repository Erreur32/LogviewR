import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { renderSVG } from 'uqr';

// Time-based one-time passwords (RFC 6238): HMAC-SHA1, 30 s steps, 6 digits. What every authenticator
// app (Aegis, Google Authenticator, Bitwarden...) uses by default. Written here rather than pulled in:
// it is a few lines on top of node:crypto.
const STEP_S = 30;
const DIGITS = 6;
// One step either way: a phone clock a little off, or a code typed as it changes
const DRIFT_STEPS = 1;
const ISSUER = 'LogviewR';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Buffer) {
    let bits = 0;
    let value = 0;
    let out = '';
    for (const byte of bytes) {
        value = (value << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            out += BASE32[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
    return out;
}

export function base32Decode(text: string) {
    let bits = 0;
    let value = 0;
    const out: number[] = [];
    for (const char of text.replaceAll('=', '').toUpperCase()) {
        const index = BASE32.indexOf(char);
        if (index === -1) throw new Error('Invalid base32');
        value = (value << 5) | index;
        bits += 5;
        if (bits >= 8) {
            out.push((value >>> (bits - 8)) & 255);
            bits -= 8;
        }
    }
    return Buffer.from(out);
}

// 160 bits, the size RFC 4226 recommends for HMAC-SHA1
export const newTotpSecret = () => base32Encode(randomBytes(20));

export const stepAt = (ms: number) => Math.floor(ms / 1000 / STEP_S);

export function totpCode(secret: string, step: number) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const hmac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
    const offset = (hmac[hmac.length - 1] ?? 0) & 15;
    const binary = hmac.readUInt32BE(offset) & 0x7fffffff;
    return String(binary % 10 ** DIGITS).padStart(DIGITS, '0');
}

const sameCode = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// The step the code belongs to, or null. A step at or before lastStep is refused: each code works once.
export function verifyTotp(secret: string, code: string, lastStep: number | null, now = Date.now()) {
    const typed = code.replace(/\s/g, '');
    if (!/^\d{6}$/.test(typed)) return null;
    const current = stepAt(now);
    for (let step = current - DRIFT_STEPS; step <= current + DRIFT_STEPS; step++) {
        if (lastStep !== null && step <= lastStep) continue;
        if (sameCode(totpCode(secret, step), typed)) return step;
    }
    return null;
}

// What the QR code holds: authenticator apps read the account, the issuer and the secret from it
export function otpauthUri(account: string, secret: string) {
    const label = encodeURIComponent(`${ISSUER}:${account}`);
    return `otpauth://totp/${label}?secret=${secret}&issuer=${ISSUER}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_S}`;
}

// Drawn here, so the secret never leaves LogviewR for a QR code service
export const qrSvg = (text: string) => renderSVG(text, { border: 2 });

// Ten codes like "k7m2-x3qd-4fzp-9rtw": 80 bits each, out of reach of someone who would try them all
// against a copy of the database. Those made before v0.24.1 had 10 characters.
export const RECOVERY_CODE_CHARS = 16;
export const OLD_RECOVERY_CODE_CHARS = 10;
export const RECOVERY_CODES = 10;
export function newRecoveryCodes() {
    return Array.from({ length: RECOVERY_CODES }, () => {
        const raw = base32Encode(randomBytes((RECOVERY_CODE_CHARS * 5) / 8)).toLowerCase();
        return raw.match(/.{4}/g)!.join('-');
    });
}

// Typed by hand: case, spaces and dashes do not matter
export const normalizeRecoveryCode = (code: string) => code.toLowerCase().replace(/[\s-]/g, '');
