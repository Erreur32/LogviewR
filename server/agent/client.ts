/**
 * The agent's side of the connection: it trusts one certificate, the one in its settings, and
 * nothing else: no public authority, and no name to check.
 */

import type { X509Certificate } from 'node:crypto';
import { request } from 'node:https';
import type { PeerCertificate } from 'node:tls';

const TIMEOUT_MS = 60_000;
const MAX_ANSWER_BYTES = 4096;

export interface Answer {
    status: number;
    body: Record<string, unknown>;
}

/** The receiver cannot be reached, or cannot take anything now, whatever the log */
export class ReceiverUnavailableError extends Error {}

export class ReceiverClient {
    constructor(private readonly server: URL, private readonly certificate: X509Certificate) {}

    async post(route: string, headers: Record<string, string>, body: Buffer): Promise<Answer> {
        try {
            return await this.send(route, headers, body);
        } catch (error) {
            const { code = '', message } = error as NodeJS.ErrnoException;
            throw new ReceiverUnavailableError(/CERT|SIGNATURE/.test(code) ? `This is not the expected server (${code})` : message);
        }
    }

    private send(route: string, headers: Record<string, string>, body: Buffer): Promise<Answer> {
        return new Promise((resolve, reject) => {
            const req = request(new URL(route, this.server), {
                method: 'POST',
                headers: { ...headers, 'content-length': String(body.length) },
                timeout: TIMEOUT_MS,
                signal: AbortSignal.timeout(2 * TIMEOUT_MS),
                agent: false,
                minVersion: 'TLSv1.3',
                rejectUnauthorized: true, // whatever NODE_TLS_REJECT_UNAUTHORIZED says
                ca: this.certificate.toString(),
                checkServerIdentity: (_host: string, cert: PeerCertificate) =>
                    cert.fingerprint256 === this.certificate.fingerprint256 ? undefined : new Error('This is not the expected server')
            }, (res) => {
                let text = '';
                res.setEncoding('utf8');
                res.on('data', (part: string) => {
                    text += part;
                    if (text.length > MAX_ANSWER_BYTES) req.destroy(new Error('Answer too long'));
                });
                res.on('error', reject);
                res.on('end', () => {
                    try {
                        const parsed: unknown = JSON.parse(text);
                        resolve({ status: res.statusCode ?? 0, body: typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : {} });
                    } catch {
                        reject(new Error(`Unreadable answer (HTTP ${res.statusCode})`));
                    }
                });
            });
            req.on('timeout', () => req.destroy(new Error('Timeout')));
            req.on('error', reject);
            req.end(body);
        });
    }
}
