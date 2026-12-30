/**
 * Folders given in the settings: every log directly inside is sent, those created later too.
 * Rotated and compressed files are left out, their lines were sent while they were the current log.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AgentConfig } from './config.js';
import { FileSource } from './fileSource.js';

type PluginId = AgentConfig['folders'][number]['plugin'];

/** Made of the characters LogviewR accepts */
const LOG_NAME_RE = /^(?:[\w@+-][\w.@+-]*\.log|syslog|messages|secure|maillog)$/i;
/** access-20261219.log, error.2026-12-19.log, access.1.log: one more file each day, not a log to follow */
const ROTATED_NAME_RE = /(?:[._-]\d{4}-?\d{2}-?\d{2}(?:[._-]\d+)?|\.\d{1,3})\.log$/i;
/** Not written for this long: nothing to follow */
const FORGOTTEN_MS = 30 * 24 * 60 * 60_000;
/** Absent for longer: deleted for good, not between the two steps of a rotation */
const DELETED_MS = 2 * 60_000;
/** The receiver takes 200 logs per machine, the journal is one */
export const MAX_LOGS = 199;

/** System logs sent without being listed, when the machine has them: name, line format */
const SYSTEM_LOGS: [string, string][] = [
    ['syslog', 'syslog'], ['messages', 'syslog'], ['user.log', 'syslog'], ['cron.log', 'syslog'],
    ['auth.log', 'auth'], ['secure', 'auth'], ['kern.log', 'kern'], ['daemon.log', 'daemon'],
    ['mail.log', 'mail'], ['maillog', 'mail'], ['fail2ban.log', 'fail2ban'], ['dpkg.log', 'packages']
];

const SYSTEM_TYPES: [RegExp, string][] = [[/auth|secure/, 'auth'], [/kern/, 'kern'], [/daemon/, 'daemon'], [/mail/, 'mail'], [/syslog|messages/, 'syslog']];

/**
 * Line format, told by the name with the rules of the LogviewR plugins. Null: not a log to send. In
 * a web folder, anything else may hold whole requests, passwords included (modsec_audit.log).
 */
export function typeOfLog(plugin: PluginId, fileName: string): string | null {
    const name = fileName.toLowerCase();
    if (plugin === 'host-system') return SYSTEM_TYPES.find(([pattern]) => pattern.test(name))?.[1] ?? 'custom';
    if (plugin === 'npm' && (name.includes('error') || name.startsWith('letsencrypt'))) return 'error';
    if (name.includes('access')) return 'access';
    return name.includes('error') ? 'error' : null;
}

const keyOf = (plugin: string, file: string): string => `${plugin} ${file}`;

export class FolderWatcher {
    private readonly found = new Map<string, { source: FileSource; missingSince: number | null }>();
    private readonly told = new Set<string>();

    /**
     * `fixed`: logs already listed one by one, left as they are.
     * `systemFolder`: where the usual system logs are, null not to send them.
     */
    constructor(
        private readonly folders: AgentConfig['folders'],
        private readonly fixed: AgentConfig['logs'],
        private readonly systemFolder: string | null,
        private readonly warn: (message: string) => void = console.error
    ) {}

    /** Logs to follow now */
    refresh(now = Date.now()): FileSource[] {
        const present = new Set<string>();
        // First, so that a machine with many sites still has room for them
        if (this.systemFolder !== null) {
            for (const [name, type] of SYSTEM_LOGS) this.follow('host-system', type, path.join(this.systemFolder, name), present, now);
        }
        for (const { plugin, path: folder } of this.folders) {
            for (const name of this.namesIn(folder)) {
                const type = typeOfLog(plugin, name);
                if (type !== null) this.follow(plugin, type, path.join(folder, name), present, now);
            }
        }
        this.forget(present, now);
        return [...this.found.values()].map(({ source }) => source);
    }

    private follow(plugin: PluginId, type: string, file: string, present: Set<string>, now: number): void {
        const key = keyOf(plugin, file);
        if (this.fixed.some((log) => keyOf(log.plugin, log.path) === key)) return;
        const known = this.found.has(key);
        // A log followed and now gone: `forget` waits for the end of its rotation
        if (known ? !fs.existsSync(file) : !this.isWanted(file, now)) return;
        present.add(key);
        if (!known) this.add(key, new FileSource(plugin, type, file));
    }

    private add(key: string, source: FileSource): void {
        if (this.found.size + this.fixed.length >= MAX_LOGS) this.tellOnce('limit', `More than ${MAX_LOGS} logs: the others are not sent`);
        else this.found.set(key, { source, missingSince: null });
    }

    private forget(present: Set<string>, now: number): void {
        for (const [key, log] of this.found) {
            if (present.has(key)) {
                log.missingSince = null;
            } else if (now - (log.missingSince ??= now) > DELETED_MS) {
                log.source.close();
                this.found.delete(key);
            }
        }
    }

    private namesIn(folder: string): string[] {
        try {
            const names = fs.readdirSync(folder).filter((name) => LOG_NAME_RE.test(name) && !ROTATED_NAME_RE.test(name)).sort();
            this.told.delete(folder);
            return names;
        } catch (error) {
            this.tellOnce(folder, `${folder}: ${error instanceof Error ? error.message : String(error)}`);
            return [];
        }
    }

    private isWanted(file: string, now: number): boolean {
        try {
            const stat = fs.lstatSync(file, { throwIfNoEntry: false });
            if (!stat?.isFile() || now - stat.mtimeMs > FORGOTTEN_MS) return false;
            fs.accessSync(file, fs.constants.R_OK);
            return true;
        } catch {
            this.tellOnce(file, `${file}: not readable by the agent, not sent`);
            return false;
        }
    }

    private tellOnce(key: string, message: string): void {
        if (this.told.has(key)) return;
        this.told.add(key);
        this.warn(message);
    }
}
