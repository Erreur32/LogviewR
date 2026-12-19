// Checks that a file was built by the agent workflow, on a given tag:
//   node scripts/verify-attestation.mjs <file> v1.2.3
// Same check as `gh attestation verify`, missing from the gh of Debian. The signature, its
// certificate and its transparency log entry are verified by sigstore, which comes with npm.
import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const REPO = 'Erreur32/LogviewR';
const [file, tag] = process.argv.slice(2);
if (!file || !/^v\d+\.\d+\.\d+$/.test(tag ?? '')) throw new Error('usage: verify-attestation.mjs <file> vX.Y.Z');

const npmRoot = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim();
const { verify } = createRequire(join(npmRoot, 'npm', 'package.json'))('sigstore');

const digest = createHash('sha256').update(readFileSync(file)).digest('hex');
const { attestations } = JSON.parse(execFileSync('gh', ['api', `repos/${REPO}/attestations/sha256:${digest}`], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
const ISSUER = 'https://token.actions.githubusercontent.com';
const identity = `https://github.com/${REPO}/.github/workflows/agent.yml@refs/tags/${tag}`;

let reason = 'no attestation';
for (const { bundle } of attestations) {
    try {
        await verify(bundle, { certificateIssuer: ISSUER, certificateIdentityURI: identity });
        // Compared here too, in the certificate just verified: sigstore may read the identity as a pattern
        const { certificate, x509CertificateChain } = bundle.verificationMaterial;
        const { rawBytes } = certificate ?? x509CertificateChain.certificates[0];
        const builder = new X509Certificate(Buffer.from(rawBytes, 'base64')).subjectAltName;
        if (builder !== `URI:${identity}`) throw new Error(`built by ${builder}`);
        const { subject } = JSON.parse(Buffer.from(bundle.dsseEnvelope.payload, 'base64').toString('utf8'));
        if (!subject.some((item) => item.digest?.sha256 === digest)) throw new Error('attestation of another file');
        console.log(`${file}: built by ${identity}`);
        process.exit(0);
    } catch (error) {
        reason = error.message;
    }
}
console.error(`${file}: origin not verified (${reason})`);
process.exit(1);
