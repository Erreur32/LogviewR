/**
 * Logs received from other machines, kept under the data directory:
 * <data>/remote/<machine>/<stream>/<day>.log
 *
 * The rest of LogviewR names such a log by a reference, /@remote/<machine>/<stream>/<name>.<day>,
 * used wherever a local log uses its path: it ends like a rotated log (access.log.20261219). Ids
 * are made here, never taken from a machine: the name a log has on its machine is compared, never
 * used to build a path. This file is the only one that turns a reference into a path on disk.
 */

import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { dataDirectory, getDatabase } from '../database/connection.js';

/** Stands for the machine LogviewR runs on, which has no row in `machines` */
export const LOCAL_MACHINE_ID = 'local';

export interface Machine {
    id: string;
    name: string;
}

export interface RemoteStreamInput {
    machineId: string;
    pluginId: string;
    logType: string;
    /** Where the log is on its machine */
    originPath: string;
}

export interface RemoteLogFile {
    /** Reference, used as the path of the log */
    path: string;
    originPath: string;
    type: string;
    size: number;
    modified: Date;
}

export interface RemoteStream extends RemoteStreamInput {
    id: string;
}

const REF_PREFIX = '/@remote/';
const REF_RE = /^\/@remote\/([0-9a-f]{16})\/([0-9a-f]{16})\/([^/]+)\.(\d{4})(\d{2})(\d{2})$/;
/** Absolute, names made of usual characters only (it is shown, and part of the references) */
const ORIGIN_PATH_RE = /^(?:\/[\w.@+-]+)+$/;
const ORIGIN_PATH_MAX_CHARS = 512;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const newId = (): string => randomBytes(8).toString('hex');

/** Ends like a rotated log, so the code that reads file names handles it as is */
function buildRef(machineId: string, streamId: string, originPath: string, day: string): string {
    return `${REF_PREFIX}${machineId}/${streamId}/${path.basename(originPath)}.${day.replaceAll('-', '')}`;
}

export function isRemoteRef(filePath: string): boolean {
    return filePath.startsWith(REF_PREFIX);
}

class RemoteLogStore {
    createMachine(name: string): Machine {
        const id = newId();
        getDatabase().prepare('INSERT INTO machines (id, name) VALUES (?, ?)').run(id, name);
        return { id, name };
    }

    createStream(input: RemoteStreamInput): RemoteStream {
        const { originPath } = input;
        if (originPath.length > ORIGIN_PATH_MAX_CHARS || !ORIGIN_PATH_RE.test(originPath) || originPath.split('/').includes('..')) {
            throw new Error('Invalid path of a remote log');
        }
        const id = newId();
        getDatabase()
            .prepare('INSERT INTO remote_streams (id, machine_id, plugin_id, log_type, origin_path) VALUES (?, ?, ?, ?, ?)')
            .run(id, input.machineId, input.pluginId, input.logType, input.originPath);
        return { id, ...input };
    }

    findMachine(id: string): Machine | undefined {
        return getDatabase().prepare('SELECT id, name FROM machines WHERE id = ?').get(id) as Machine | undefined;
    }

    /** Machine that sent the log of a reference; undefined for a log of this machine. */
    machineOf(filePath: string): Machine | undefined {
        const match = REF_RE.exec(filePath);
        return match ? this.findMachine(match[1]) : undefined;
    }

    listMachines(): Machine[] {
        return getDatabase().prepare('SELECT id, name FROM machines ORDER BY name').all() as Machine[];
    }

    /** Logs received from a machine for a plugin, one per day, newest day first. */
    listFiles(sender: string, pluginId: string): RemoteLogFile[] {
        const streams = getDatabase()
            .prepare('SELECT id, machine_id AS machineId, plugin_id AS pluginId, log_type AS logType, origin_path AS originPath FROM remote_streams WHERE machine_id = ? AND plugin_id = ? ORDER BY origin_path')
            .all(sender, pluginId) as RemoteStream[];
        return streams.flatMap(({ id, machineId, logType, originPath }) => this.daysOf(machineId, id).map((day) => {
            const { size, mtime } = fs.lstatSync(this.fileOf(machineId, id, day));
            return { path: buildRef(machineId, id, originPath, day), originPath, type: logType, size, modified: mtime };
        }));
    }

    refOf(streamId: string, day: string): string {
        const { machineId, originPath } = this.streamOrThrow(streamId);
        return buildRef(machineId, streamId, originPath, day);
    }

    /** Adds lines to the log of a day. */
    append(streamId: string, day: string, data: Buffer): void {
        if (!DAY_RE.test(day)) throw new Error(`Invalid day: ${day}`);
        const file = this.fileOf(this.streamOrThrow(streamId).machineId, streamId, day);
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        const { O_APPEND, O_CREAT, O_NOFOLLOW, O_WRONLY } = fs.constants;
        const fd = fs.openSync(file, O_WRONLY | O_APPEND | O_CREAT | O_NOFOLLOW, 0o600);
        try {
            fs.writeFileSync(fd, data);
        } finally {
            fs.closeSync(fd);
        }
    }

    /** Log behind a reference, or null when it is malformed, unknown, not received, or made for another plugin. */
    locate(pluginId: string, ref: string): { path: string; originPath: string } | null {
        const match = REF_RE.exec(ref);
        if (!match) return null;
        const [, machineId, streamId, name, year, month, dayOfMonth] = match;
        const stream = this.findStream(streamId);
        if (stream?.machineId !== machineId || stream.pluginId !== pluginId || path.basename(stream.originPath) !== name) return null;
        // Path built from what is stored only, never from the text of the reference
        const day = this.daysOf(stream.machineId, stream.id).find((stored) => stored === `${year}-${month}-${dayOfMonth}`);
        return day === undefined ? null : { path: this.fileOf(stream.machineId, stream.id, day), originPath: stream.originPath };
    }

    private daysOf(machineId: string, streamId: string): string[] {
        const dir = path.join(remoteLogsDirectory(), machineId, streamId);
        if (!fs.existsSync(dir)) return []; // announced, nothing received yet
        return fs.readdirSync(dir)
            .filter((name) => name.endsWith('.log') && DAY_RE.test(name.slice(0, -4)))
            .map((name) => name.slice(0, -4))
            .sort()
            .reverse();
    }

    private findStream(id: string): RemoteStream | undefined {
        return getDatabase()
            .prepare('SELECT id, machine_id AS machineId, plugin_id AS pluginId, log_type AS logType, origin_path AS originPath FROM remote_streams WHERE id = ?')
            .get(id) as RemoteStream | undefined;
    }

    private streamOrThrow(id: string): RemoteStream {
        const stream = this.findStream(id);
        if (!stream) throw new Error(`Unknown remote log: ${id}`);
        return stream;
    }

    private fileOf(machineId: string, streamId: string, day: string): string {
        return path.join(remoteLogsDirectory(), machineId, streamId, `${day}.log`);
    }
}

/** Real path, as compared with the file opened (the data directory itself may be reached by a link) */
function remoteLogsDirectory(): string {
    const dir = process.env.REMOTE_LOGS_DIR || path.join(dataDirectory(), 'remote');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    return fs.realpathSync(dir);
}

export const remoteLogStore = new RemoteLogStore();
