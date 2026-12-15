/**
 * Name of the machine LogviewR watches. In Docker, os.hostname() is the container id, so the
 * host's own name is read through the host filesystem mount (/host/proc/sys/kernel/hostname,
 * then /host/etc/hostname). Outside Docker, os.hostname() is already the right one.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import { join } from 'node:path';
import { existsSync } from 'node:fs';

/** Container ids are 12+ lowercase hex characters: not a real machine name. */
const looksLikeContainerId = (name: string): boolean => name.length <= 12 && /^[a-f0-9]+$/.test(name);

export async function readHostHostname(inDocker: boolean, hostRoot = process.env.HOST_ROOT_PATH || '/host'): Promise<string> {
    if (inDocker) {
        for (const file of [join(hostRoot, 'proc', 'sys', 'kernel', 'hostname'), join(hostRoot, 'etc', 'hostname')]) {
            try {
                const name = (await fs.readFile(file, 'utf8')).trim();
                if (name && !looksLikeContainerId(name)) return name;
            } catch { /* not mounted: next source */ }
        }
    }
    return os.hostname();
}

/** Cheap Docker check (the image always has /.dockerenv; DOCKER=true set by the compose files too). */
export function runningInDocker(): boolean {
    return existsSync('/.dockerenv') || process.env.DOCKER === 'true' || process.env.DOCKER_CONTAINER === 'true';
}
