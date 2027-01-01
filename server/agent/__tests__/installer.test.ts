/**
 * The installer: modes of the files it writes for systemd. Its own lines are run in a temporary
 * folder, under a strict umask, without root.
 *
 * Uses Node.js built-in test runner (node:test + node:assert).
 */

import { after, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logviewr-installer-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

it('writes unit files readable by all, whatever the umask', () => {
    const installer = fs.readFileSync(new URL('../install-agent.sh', import.meta.url), 'utf8');
    const beforeReload = installer.split(/^systemctl daemon-reload$/m)[0];
    // Every unit file written, and the chmod of these files, in the order of the script
    const lines = beforeReload.match(/^cat >"\$(?:UPDATE_)?UNIT[^"]*" <<EOF\n[\s\S]*?^EOF$|^chmod .*UNIT.*$/gm) ?? [];
    const script = [
        'set -eu', 'umask 077',
        'NAME=logviewr-agent REPO= BIN= NETWORK= UPDATER= UPDATE_ASKED=',
        'UNIT="$1/$NAME.service" UPDATE_UNIT="$1/$NAME-update"',
        ...lines,
    ].join('\n');
    execFileSync('sh', ['-c', script, 'sh', dir]);

    const modes = Object.fromEntries(fs.readdirSync(dir).sort((a, b) => a.localeCompare(b))
        .map((file) => [file, (fs.statSync(path.join(dir, file)).mode & 0o777).toString(8)]));
    assert.deepEqual(modes, {
        'logviewr-agent-update.path': '644',
        'logviewr-agent-update.service': '644',
        'logviewr-agent-update.timer': '644',
        'logviewr-agent.service': '644',
    });
});
