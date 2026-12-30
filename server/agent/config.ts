/**
 * Settings of the agent, written by root on its machine. Nothing in them can be changed by the
 * agent or by LogviewR.
 */

import { X509Certificate } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';

/** Binary or compressed: not logs one can read line by line */
const REFUSED_NAME_RE = /^(?:wtmp|btmp|lastlog|faillog)\b|\.(?:gz|xz|bz2|zst|zip|journal)$/i;

const pluginSchema = z.enum(['host-system', 'apache', 'npm', 'nginx']);
const pathSchema = z.string().regex(/^(?:\/[\w.@+-]+)+$/).refine((file) => path.normalize(file) === file, 'not a plain path');

const configSchema = z.strictObject({
    server: z.url({ protocol: /^https$/ }).transform((text) => new URL(text)),
    /** Of the receiver, base64: the only one trusted */
    certificate: z.base64().transform((text, context) => {
        try {
            return new X509Certificate(Buffer.from(text, 'base64'));
        } catch {
            context.addIssue('not a certificate');
            return z.NEVER;
        }
    }),
    journald: z.boolean().default(false),
    /** The usual logs of /var/log, see folders.ts. On when absent: settings made before 0.25.3 had none with a chosen folder */
    systemLogs: z.boolean().default(true),
    logs: z.array(z.strictObject({
        plugin: pluginSchema,
        type: z.string().regex(/^[a-z0-9_-]{1,32}$/),
        path: pathSchema.refine((file) => !REFUSED_NAME_RE.test(path.basename(file)), 'not a text log')
    })).max(199).default([]),
    /** Every log directly inside is sent, see folders.ts */
    folders: z.array(z.strictObject({ plugin: pluginSchema, path: pathSchema })).max(20).default([])
});

export type AgentConfig = z.infer<typeof configSchema>;

export function parseConfig(text: string): AgentConfig {
    return configSchema.parse(JSON.parse(text));
}

export function loadConfig(file: string): AgentConfig {
    const { uid, mode } = fs.statSync(file);
    if (uid !== 0 || (mode & 0o022) !== 0) throw new Error(`${file} must belong to root and be writable by root only`);
    return parseConfig(fs.readFileSync(file, 'utf8'));
}
