/**
 * The agent's side of the connection: it trusts one certificate, the one whose SHA-256 fingerprint
 * is in its settings, and sends nothing before checking it. Same method as BanviewR (agentPin.ts).
 */

import { X509Certificate } from 'node:crypto';
import { request } from 'node:https';
import { isIP } from 'node:net';
import { connect, type PeerCertificate } from 'node:tls';

const TIMEOUT_MS = 60_000;
const MAX_ANSWER_BYTES = 4096;

export interface Answer {
    status: number;
    body: Record<string, unknown>;
}

/** The receiver cannot be reached, or cannot take anything now, whatever the log */
export class ReceiverUnavailableError extends Error {}

export class ReceiverClient {
    private cert: string | null = null;

    constructor(private readonly server: URL, private readonly fingerprint: string) {}

    async post(route: string, headers: Record<string, string>, body: Buffer): Promise<Answer> {
        try {
            this.cert ??= await this.fetchCertificate();
            return await this.send(route, headers, body, this.cert);
        } catch (error) {
            throw new ReceiverUnavailableError(error instanceof Error ? error.message : String(error));
        }
    }

    private send(route: string, headers: Record<string, string>, body: Buffer, ca: string): Promise<Answer> {
        return new Promise((resolve, reject) => {
            const req = request(new URL(route, this.server), {
                method: 'POST',
                headers: { ...headers, 'content-length': String(body.length) },
                timeout: TIMEOUT_MS,
                signal: AbortSignal.timeout(2 * TIMEOUT_MS),
                agent: false,
                minVersion: 'TLSv1.3',
                ca,
                checkServerIdentity: (_host: string, cert: PeerCertificate) =>
                    cert.fingerprint256 === this.fingerprint ? undefined : new Error('The certificate of the server changed')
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

    /** Reads the certificate the server shows, kept only if it is the expected one. */
    private fetchCertificate(): Promise<string> {
        const host = this.server.hostname.replace(/^\[(.*)\]$/, '$1');
        return new Promise((resolve, reject) => {
            const socket = connect({
                host,
                port: Number(this.server.port) || 443,
                servername: isIP(host) ? undefined : host,
                minVersion: 'TLSv1.3',
                rejectUnauthorized: false // nothing is sent here, and the fingerprint is checked just below
            });
            socket.setTimeout(TIMEOUT_MS, () => socket.destroy(new Error('Timeout')));
            socket.once('error', reject);
            socket.once('secureConnect', () => {
                const cert = socket.getPeerCertificate();
                socket.destroy();
                if (cert.fingerprint256 === this.fingerprint) resolve(new X509Certificate(cert.raw).toString());
                else reject(new Error(`This is not the expected server: its certificate is ${cert.fingerprint256}`));
            });
        });
    }
}
