// Builds the log agent as one executable file: node scripts/build-agent.mjs (result: dist-agent/)
// Node's "single executable application": the script is put into a copy of the Node that runs this
// build, so build on the platform you target. Same method as BanviewR.
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { inject } from 'postject';

const root = resolve(import.meta.dirname, '..');
const work = join(root, 'dist-agent', '.build');
const arch = { x64: 'amd64', arm64: 'arm64' }[process.arch];
if (process.platform !== 'linux' || !arch) throw new Error(`No agent for ${process.platform} ${process.arch}`);
const out = join(root, 'dist-agent', `logviewr-agent-linux-${arch}`);
mkdirSync(work, { recursive: true });

const script = join(work, 'agent.cjs');
const { metafile } = await build({
    entryPoints: [join(root, 'server', 'agent', 'main.ts')],
    outfile: script,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    metafile: true,
    logLevel: 'warning'
});

// The agent needs zod and nothing else: any other dependency is a mistake
const packages = new Set(Object.keys(metafile.inputs).flatMap((file) => /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(file)?.[1] ?? []));
packages.delete('zod');
if (packages.size > 0) throw new Error(`Unexpected dependencies in the agent: ${[...packages].join(', ')}`);

const blob = join(work, 'agent.blob');
const seaConfig = join(work, 'sea-config.json');
writeFileSync(seaConfig, JSON.stringify({ main: script, output: blob, disableExperimentalSEAWarning: true }));
execFileSync(process.execPath, ['--experimental-sea-config', seaConfig], { stdio: ['ignore', 'ignore', 'inherit'] });
copyFileSync(process.execPath, out);
chmodSync(out, 0o755);
await inject(out, 'NODE_SEA_BLOB', readFileSync(blob), { sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2' });
console.log(`${out} (${Math.round(statSync(out).size / 1024 / 1024)} MB)`);
