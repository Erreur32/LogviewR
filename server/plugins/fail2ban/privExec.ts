/**
 * How LogviewR runs a firewall command that needs root (iptables, ipset, nft...).
 *
 * - Running as root (bare-metal install): the command itself.
 * - Docker image: through `sudo -n /usr/local/sbin/logviewr-net`, a root-owned wrapper that only
 *   lets through the commands and options LogviewR uses (the sudoers rule allows nothing else).
 * - Anywhere else (dev machine): `sudo -n <command>`, as before.
 */

import * as fs from 'node:fs';

export const NET_HELPER = '/usr/local/sbin/logviewr-net';

function isRoot(): boolean {
    return typeof process.getuid === 'function' && process.getuid() === 0;
}

let helperPresent: boolean | null = null;
function hasHelper(): boolean {
    if (helperPresent === null) {
        try { fs.accessSync(NET_HELPER, fs.constants.X_OK); helperPresent = true; } catch { helperPresent = false; }
    }
    return helperPresent;
}

/** Returns [command, args] ready for execFile/spawn. */
export function priv(cmd: string, args: string[]): [string, string[]] {
    if (isRoot()) return [cmd, args];
    return hasHelper() ? ['sudo', ['-n', NET_HELPER, cmd, ...args]] : ['sudo', ['-n', cmd, ...args]];
}
