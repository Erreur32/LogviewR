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
import { getRemoteDatabase, remoteLogsDirectory } from '../database/remoteDatabase.js';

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
const ID_RE = /^[0-9a-f]{16}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const MAX_STREAMS_PER_MACHINE = 200;
/** A machine silent for longer may send lines of days already counted when it is back */
const GAP_SECONDS = 20 * 60;

/** What a machine declared about a log is refused */
export class InvalidRemoteLogError extends Error {}

const newId = (): string => randomBytes(8).toString('hex');

/** Ends like a rotated log, so the code that reads file names handles it as is */
function buildRef(machineId: string, streamId: string, originPath: string, day: string): string {
    return `${REF_PREFIX}${machineId}/${streamId}/${path.basename(originPath)}.${day.replaceAll('-', '')}`;
}

/** Names a log of another machine whatever the day: the key of its settings */
export const machineLogKey = (machineId: string, originPath: string): string => `${REF_PREFIX}${machineId}${originPath}`;

/** Machine of a log received from another one, undefined for a log of this machine */
export const senderOf = (ref: string): string | undefined => REF_RE.exec(ref)?.[1];

export function isRemoteRef(filePath: string): boolean {
    return filePath.startsWith(REF_PREFIX);
}

/**
 * Directory of a machine, or of one of its logs. The ids come from a database that the receiver can
 * write: any other text could lead outside the received logs.
 */
function directoryOf(...ids: string[]): string {
    if (!ids.every((id) => ID_RE.test(id))) throw new Error('Invalid id of a remote log');
    return path.join(remoteLogsDirectory(), ...ids);
}

class RemoteLogStore {
    createMachine(name: string): Machine {
        const id = newId();
        getRemoteDatabase().prepare('INSERT INTO machines (id, name) VALUES (?, ?)').run(id, name);
        return { id, name };
    }

    /** False when another machine has this name */
    renameMachine(id: string, name: string): boolean {
        return getRemoteDatabase().prepare('UPDATE OR IGNORE machines SET name = ? WHERE id = ?').run(name, id).changes === 1;
    }

    createStream(input: RemoteStreamInput): RemoteStream {
        const { originPath } = input;
        if (originPath.length > ORIGIN_PATH_MAX_CHARS || !ORIGIN_PATH_RE.test(originPath) || originPath.split('/').includes('..')) {
            throw new InvalidRemoteLogError('Invalid path of a remote log');
        }
        const id = newId();
        getRemoteDatabase()
            .prepare('INSERT INTO remote_streams (id, machine_id, plugin_id, log_type, origin_path) VALUES (?, ?, ?, ?, ?)')
            .run(id, input.machineId, input.pluginId, input.logType, input.originPath);
        return { id, ...input };
    }

    /**
     * Adds a block of lines sent by a machine, when it starts where the log received so far ends:
     * a block sent twice or after a gap changes nothing. No wait inside: blocks cannot interleave.
     */
    receive(log: RemoteStreamInput, position: number, lines: Buffer, dayLimits: { log: number; machine: number }, now = new Date()): { position: number; refused?: 'POSITION' | 'DAY_LIMIT' } {
        const db = getRemoteDatabase();
        return db.transaction(() => {
            const state = this.streamState(log);
            if (position !== state.position) return { position: state.position, refused: 'POSITION' as const };
            const day = now.toISOString().slice(0, 10);
            const written = state.day === day ? state.dayBytes : 0;
            const { total } = db.prepare('SELECT COALESCE(SUM(day_bytes), 0) AS total FROM remote_streams WHERE machine_id = ? AND day = ?').get(log.machineId, day) as { total: number };
            if (written + lines.length > dayLimits.log || total + lines.length > dayLimits.machine) return { position: state.position, refused: 'DAY_LIMIT' as const };
            this.append(state.id, day, lines, written);
            const next = position + lines.length;
            db.prepare('UPDATE remote_streams SET position = ?, day = ?, day_bytes = ? WHERE id = ?').run(next, day, written + lines.length, state.id);
            const seconds = Math.floor(now.getTime() / 1000);
            db.prepare('UPDATE machines SET gap_from = last_seen_at, gap_to = ? WHERE id = ? AND last_seen_at < ?').run(seconds, log.machineId, seconds - GAP_SECONDS);
            db.prepare('UPDATE machines SET last_seen_at = ? WHERE id = ?').run(seconds, log.machineId);
            return { position: next };
        }).immediate();
    }

    private streamState(log: RemoteStreamInput): { id: string; position: number; day: string; dayBytes: number } {
        const db = getRemoteDatabase();
        const known = db
            .prepare('SELECT id, position, day, day_bytes AS dayBytes FROM remote_streams WHERE machine_id = ? AND plugin_id = ? AND origin_path = ?')
            .get(log.machineId, log.pluginId, log.originPath) as { id: string; position: number; day: string; dayBytes: number } | undefined;
        if (known) return known;
        const { n } = db.prepare('SELECT COUNT(*) AS n FROM remote_streams WHERE machine_id = ?').get(log.machineId) as { n: number };
        if (n >= MAX_STREAMS_PER_MACHINE) throw new InvalidRemoteLogError('Too many logs for this machine');
        return { id: this.createStream(log).id, position: 0, day: '', dayBytes: 0 };
    }

    findMachine(id: string): Machine | undefined {
        return getRemoteDatabase().prepare('SELECT id, name FROM machines WHERE id = ?').get(id) as Machine | undefined;
    }

    /** Last time a machine stopped sending for a while, and when it was back (ms). */
    lastGapOf(id: string): { from: number; to: number } | null {
        const row = getRemoteDatabase().prepare('SELECT gap_from AS start, gap_to AS back FROM machines WHERE id = ?').get(id) as { start: number | null; back: number | null } | undefined;
        return row?.start && row.back ? { from: row.start * 1000, to: row.back * 1000 } : null;
    }

    /** Reference of the same log on the first day received after this one, or null. */
    nextDayOf(ref: string): string | null {
        const match = REF_RE.exec(ref);
        const stream = match && this.findStream(match[2]);
        if (!stream) return null;
        const day = `${match[4]}-${match[5]}-${match[6]}`;
        const next = this.daysOf(stream.machineId, stream.id).filter((stored) => stored > day).at(-1);
        return next ? buildRef(stream.machineId, stream.id, stream.originPath, next) : null;
    }

    /** Machine that sent the log of a reference; undefined for a log of this machine. */
    machineOf(filePath: string): Machine | undefined {
        const match = REF_RE.exec(filePath);
        return match ? this.findMachine(match[1]) : undefined;
    }

    listMachines(): Machine[] {
        return getRemoteDatabase().prepare('SELECT id, name FROM machines ORDER BY name').all() as Machine[];
    }

    /** Logs received from a machine for a plugin, one per day, newest day first. */
    listFiles(sender: string, pluginId: string): RemoteLogFile[] {
        const streams = getRemoteDatabase()
            .prepare('SELECT id, machine_id AS machineId, plugin_id AS pluginId, log_type AS logType, origin_path AS originPath FROM remote_streams WHERE machine_id = ? AND plugin_id = ? ORDER BY origin_path')
            .all(sender, pluginId) as RemoteStream[];
        return streams.flatMap(({ id, machineId, logType, originPath }) => this.daysOf(machineId, id).map((day) => {
            const { size = 0, mtime = new Date(0) } = fs.lstatSync(this.fileOf(machineId, id, day), { throwIfNoEntry: false }) ?? {}; // the receiver may be removing it
            return { path: buildRef(machineId, id, originPath, day), originPath, type: logType, size, modified: mtime };
        }));
    }

    /** The newest day received of each log of a machine: what the current log is on this machine. */
    listCurrentFiles(sender: string, pluginId: string): RemoteLogFile[] {
        const newest = new Map<string, RemoteLogFile>();
        for (const file of this.listFiles(sender, pluginId)) {
            if (!newest.has(file.originPath)) newest.set(file.originPath, file);
        }
        return [...newest.values()];
    }

    /** Number of logs of a machine, and the room they take. */
    /** Paths, on the machine, of the logs it sends for a plugin */
    originPathsOf(machineId: string, pluginId: string): string[] {
        return (getRemoteDatabase()
            .prepare('SELECT origin_path AS originPath FROM remote_streams WHERE machine_id = ? AND plugin_id = ?')
            .all(machineId, pluginId) as { originPath: string }[]).map(({ originPath }) => originPath);
    }

    usageOf(machineId: string): { logs: number; bytes: number } {
        const files = this.dayFilesOf(machineId);
        return { logs: new Set(files.map((file) => file.streamId)).size, bytes: files.reduce((sum, file) => sum + file.size, 0) };
    }

    /** Removes a machine and all it sent. The row goes first: what is being sent is then refused. */
    deleteMachine(id: string): void {
        if (!this.findMachine(id)) throw new Error(`Unknown machine: ${id}`);
        const directory = directoryOf(id);
        getRemoteDatabase().prepare('DELETE FROM machines WHERE id = ?').run(id);
        fs.rmSync(directory, { recursive: true, force: true });
    }

    /** Removes the days that are too old, then the oldest ones of a machine that takes too much room. Today stays. */
    prune(limits: { days: number; bytesPerMachine: number }, now = new Date()): { files: number; bytes: number } {
        const dayOf = (date: Date): string => date.toISOString().slice(0, 10);
        const today = dayOf(now);
        const oldest = dayOf(new Date(now.getTime() - limits.days * 24 * 60 * 60_000));
        const removed = { files: 0, bytes: 0 };
        for (const { id } of this.listMachines()) {
            const files = this.dayFilesOf(id).sort((a, b) => a.day.localeCompare(b.day));
            let total = files.reduce((sum, file) => sum + file.size, 0);
            for (const { streamId, day, size } of files) {
                if (day >= today || (day >= oldest && total <= limits.bytesPerMachine)) break;
                fs.rmSync(this.fileOf(id, streamId, day), { force: true });
                total -= size;
                removed.files++;
                removed.bytes += size;
            }
            this.forgetSilentStreams(id, oldest);
        }
        return removed;
    }

    /** A log with nothing left here gives its place back. If it ever returns, its agent is told to go on from position 0. */
    private forgetSilentStreams(machineId: string, oldest: string): void {
        const db = getRemoteDatabase();
        const silent = db.prepare("SELECT id FROM remote_streams WHERE machine_id = ? AND day <> '' AND day < ?").all(machineId, oldest) as { id: string }[];
        for (const { id } of silent) {
            if (this.daysOf(machineId, id).length > 0) continue;
            db.prepare('DELETE FROM remote_streams WHERE id = ? AND day < ?').run(id, oldest);
        }
    }

    private dayFilesOf(machineId: string): { streamId: string; day: string; size: number }[] {
        const streams = getRemoteDatabase().prepare('SELECT id FROM remote_streams WHERE machine_id = ?').all(machineId) as { id: string }[];
        return streams.flatMap(({ id }) => this.daysOf(machineId, id).map((day) => ({ streamId: id, day, size: fs.lstatSync(this.fileOf(machineId, id, day), { throwIfNoEntry: false })?.size ?? 0 })));
    }

    refOf(streamId: string, day: string): string {
        const { machineId, originPath } = this.streamOrThrow(streamId);
        return buildRef(machineId, streamId, originPath, day);
    }

    /** Adds lines to the log of a day. `confirmedBytes`: its size known to be good, what follows is dropped. */
    append(streamId: string, day: string, data: Buffer, confirmedBytes?: number): void {
        if (!DAY_RE.test(day)) throw new Error(`Invalid day: ${day}`);
        const file = this.fileOf(this.streamOrThrow(streamId).machineId, streamId, day);
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        const { O_APPEND, O_CREAT, O_NOFOLLOW, O_WRONLY } = fs.constants;
        const fd = fs.openSync(file, O_WRONLY | O_APPEND | O_CREAT | O_NOFOLLOW, 0o600);
        try {
            // A stop between the write and its record in the database leaves bytes that will be sent again
            if (confirmedBytes !== undefined && fs.fstatSync(fd).size > confirmedBytes) fs.ftruncateSync(fd, confirmedBytes);
            fs.writeFileSync(fd, data);
        } finally {
            fs.closeSync(fd);
        }
    }

    /** Log behind a reference, or null when it is malformed, unknown, not received, or made for another plugin. */
    locate(pluginId: string, ref: string): { path: string; originPath: string; machineId: string } | null {
        const match = REF_RE.exec(ref);
        if (!match) return null;
        const [, machineId, streamId, name, year, month, dayOfMonth] = match;
        const stream = this.findStream(streamId);
        if (stream?.machineId !== machineId || stream.pluginId !== pluginId || path.basename(stream.originPath) !== name) return null;
        // Path built from what is stored only, never from the text of the reference
        const day = this.daysOf(stream.machineId, stream.id).find((stored) => stored === `${year}-${month}-${dayOfMonth}`);
        return day === undefined ? null : { path: this.fileOf(stream.machineId, stream.id, day), originPath: stream.originPath, machineId };
    }

    private daysOf(machineId: string, streamId: string): string[] {
        const dir = directoryOf(machineId, streamId);
        if (!fs.existsSync(dir)) return []; // announced, nothing received yet
        return fs.readdirSync(dir)
            .filter((name) => name.endsWith('.log') && DAY_RE.test(name.slice(0, -4)))
            .map((name) => name.slice(0, -4))
            .sort()
            .reverse();
    }

    private findStream(id: string): RemoteStream | undefined {
        return getRemoteDatabase()
            .prepare('SELECT id, machine_id AS machineId, plugin_id AS pluginId, log_type AS logType, origin_path AS originPath FROM remote_streams WHERE id = ?')
            .get(id) as RemoteStream | undefined;
    }

    private streamOrThrow(id: string): RemoteStream {
        const stream = this.findStream(id);
        if (!stream) throw new Error(`Unknown remote log: ${id}`);
        return stream;
    }

    private fileOf(machineId: string, streamId: string, day: string): string {
        return path.join(directoryOf(machineId, streamId), `${day}.log`);
    }
}

export const remoteLogStore = new RemoteLogStore();
