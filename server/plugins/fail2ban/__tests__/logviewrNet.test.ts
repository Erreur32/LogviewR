/**
 * docker/logviewr-net: the root wrapper behind the image's only sudoers rule.
 * Runs the real script with its BIN_DIR pointed at fake binaries that print their
 * arguments, so nothing touches the firewall.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../docker/logviewr-net');
let dir = '';
let wrapper = '';

function run(args: string[], input?: string): { status: number | null; stdout: string } {
    const r = spawnSync('sh', [wrapper, ...args], { input, encoding: 'utf8' });
    return { status: r.status, stdout: r.stdout };
}

describe('logviewr-net wrapper', () => {
    before(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvr-net-'));
        const bin = path.join(dir, 'bin');
        fs.mkdirSync(bin);
        for (const name of ['iptables', 'ipset', 'iptables-save', 'iptables-restore', 'nft']) {
            fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $*"\n`, { mode: 0o755 });
        }
        wrapper = path.join(dir, 'logviewr-net');
        const src = fs.readFileSync(SCRIPT, 'utf8').replace('BIN_DIR=/usr/sbin', `BIN_DIR=${bin}`);
        assert.ok(src.includes(`BIN_DIR=${bin}`), 'BIN_DIR line not found in the wrapper');
        fs.writeFileSync(wrapper, src, { mode: 0o755 });
    });

    after(() => fs.rmSync(dir, { recursive: true, force: true }));

    it('lets through the commands LogviewR uses', () => {
        const ok: string[][] = [
            ['iptables', '-t', 'filter', '-I', 'INPUT', '1', '-m', 'set', '--match-set', 'bl', 'src', '-j', 'DROP'],
            ['iptables', '-m', 'statistic', '--mode', 'random', '-j', 'ACCEPT'],
            ['iptables-save'],
            ['nft', 'list', 'ruleset'],
            ['ipset', 'list', '-t'],
            ['ipset', 'create', 'bl-new', 'hash:net', 'family', 'inet', 'hashsize', '1024', 'maxelem', '65536'],
            ['ipset', 'test', 'bl', '1.2.3.4'],
            ['ipset', 'swap', 'bl-new', 'bl'],
            ['ipset', 'save'],
        ];
        for (const args of ok) {
            const r = run(args);
            assert.equal(r.status, 0, args.join(' '));
            assert.equal(r.stdout.trim(), args.join(' '));
        }
    });

    it('passes stdin to ipset restore and iptables-restore', () => {
        assert.equal(run(['ipset', 'restore'], 'add bl 1.2.3.4\n').status, 0);
        assert.equal(run(['iptables-restore'], '*filter\nCOMMIT\n').status, 0);
    });

    it('refuses what would give root code execution or root file access', () => {
        const refused: string[][] = [
            ['iptables', '--modprobe=/tmp/x', '-L'],
            ['iptables', '--modprobe', '/tmp/x', '-L'],
            ['iptables', '--mod=/tmp/x', '-L'],
            ['iptables', '--mo', '/tmp/x'],
            ['iptables', '-M', '/tmp/x', '-L'],
            ['iptables-save', '-M', '/tmp/x'],
            ['iptables-restore', '--modprobe=/tmp/x'],
            ['iptables-restore', '/etc/shadow'],
            ['ipset', 'save', '-file', '/etc/sudoers'],
            ['ipset', 'restore', '-f', '/etc/shadow'],
            ['ipset', 'list', '-file', '/etc/shadow'],
            ['ipset', 'list', '-output', 'save', '-f', '/x'],
            ['ipset', 'rename', 'a', 'b'],
            ['nft', '-f', '/etc/shadow'],
            ['nft', 'flush', 'ruleset'],
            ['sh', '-c', 'id'],
            [],
        ];
        for (const args of refused) {
            const r = run(args);
            assert.equal(r.status, 126, `should refuse: ${args.join(' ')}`);
            assert.equal(r.stdout, '', `must not run anything: ${args.join(' ')}`);
        }
    });
});
