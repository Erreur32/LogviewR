/**
 * Certificate of the receiver, made by LogviewR itself: agents reach it by IP and trust this one
 * only, by its SHA-256 fingerprint (pinning). Same method as BanviewR (agentTls.ts).
 */

import { generateKeyPairSync, randomBytes, sign, X509Certificate } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { remoteLogsDirectory } from '../database/remoteDatabase.js';

const YEARS = 10;
/** An agent whose clock is late still accepts a new certificate */
const CLOCK_MARGIN_MS = 2 * 24 * 60 * 60_000;

// A few DER pieces, enough for one self-signed certificate
function derLength(n: number): Buffer {
    if (n < 0x80) return Buffer.from([n]);
    const bytes: number[] = [];
    for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v & 0xff);
    return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function tlv(tag: number, ...parts: Buffer[]): Buffer {
    const body = Buffer.concat(parts);
    return Buffer.concat([Buffer.from([tag]), derLength(body.length), body]);
}

const seq = (...parts: Buffer[]): Buffer => tlv(0x30, ...parts);
const hex = (text: string): Buffer => Buffer.from(text, 'hex');
/** UTCTime, YYMMDDHHMMSSZ: enough until 2049 */
const utcTime = (date: Date): Buffer => tlv(0x17, Buffer.from(`${date.toISOString().slice(2, 19).replace(/[-:T]/g, '')}Z`));

const ECDSA_SHA256 = seq(hex('06082a8648ce3d040302')); // 1.2.840.10045.4.3.2
const COMMON_NAME = hex('0603550403'); // 2.5.4.3
const BASIC_CONSTRAINTS = hex('0603551d13'); // 2.5.29.19
const TRUE = hex('0101ff');

const toPem = (der: Buffer): string =>
    `-----BEGIN CERTIFICATE-----\n${(der.toString('base64').match(/.{1,64}/g) ?? []).join('\n')}\n-----END CERTIFICATE-----\n`;

/** Self-signed, ECDSA P-256, CA:true so that an agent can hold it as its only trust anchor. */
export function makeCertificate(): { cert: string; key: string } {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const name = seq(tlv(0x31, seq(COMMON_NAME, tlv(0x0c, Buffer.from('LogviewR receiver')))));
    const now = new Date();
    const until = new Date(now);
    until.setUTCFullYear(now.getUTCFullYear() + YEARS);
    const serial = randomBytes(16);
    // DER wants the shortest positive integer: a first byte of 0x40 to 0x7f is neither a sign nor a useless zero
    serial[0] = (serial[0] & 0x3f) | 0x40;
    const tbs = seq(
        tlv(0xa0, tlv(0x02, Buffer.from([2]))),
        tlv(0x02, serial),
        ECDSA_SHA256,
        name,
        seq(utcTime(new Date(now.getTime() - CLOCK_MARGIN_MS)), utcTime(until)),
        name,
        publicKey.export({ type: 'spki', format: 'der' }),
        tlv(0xa3, seq(seq(BASIC_CONSTRAINTS, TRUE, tlv(0x04, seq(TRUE)))))
    );
    const der = seq(tbs, ECDSA_SHA256, tlv(0x03, Buffer.from([0]), sign('sha256', tbs, privateKey)));
    return { cert: toPem(der), key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
}

export interface ReceiverTls {
    key: string;
    cert: string;
    fingerprint: string;
}

const pemFile = (): string => path.join(remoteLogsDirectory(), 'tls', 'receiver.pem');
const certOf = (pem: string): string => pem.slice(pem.indexOf('-----BEGIN CERTIFICATE-----'));
const fingerprintOf = (cert: string): string => new X509Certificate(cert).fingerprint256;

/** For the pages of LogviewR: null while the receiver, the only one to make the certificate, has never started. */
export function readReceiverFingerprint(): string | null {
    return fs.existsSync(pemFile()) ? fingerprintOf(certOf(fs.readFileSync(pemFile(), 'utf8'))) : null;
}

/** Made on the first start, then kept with the received logs: a new one cuts every agent off. */
export function loadReceiverTls(): ReceiverTls {
    const file = pemFile(); // key and certificate in one file: never one without the other
    if (!fs.existsSync(file)) {
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        const made = makeCertificate();
        fs.writeFileSync(`${file}.new`, made.key + made.cert, { mode: 0o600 });
        fs.renameSync(`${file}.new`, file);
    }
    const pem = fs.readFileSync(file, 'utf8');
    const cert = certOf(pem);
    return { key: pem.slice(0, -cert.length), cert, fingerprint: fingerprintOf(cert) };
}
