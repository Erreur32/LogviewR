/**
 * Tells whether `docker compose pull` would bring a given version: the compose files follow
 * the `latest` image, which moves shortly after the release is published.
 */

import { logger } from './logger.js';

const IMAGE = 'erreur32/logviewr';
const USER_AGENT = 'LogviewR-UpdateChecker/1.0';
const MANIFEST_TYPES = [
    'application/vnd.oci.image.index.v1+json',
    'application/vnd.oci.image.manifest.v1+json',
    'application/vnd.docker.distribution.manifest.v2+json',
    'application/vnd.docker.distribution.manifest.list.v2+json',
].join(',');

/** True when `latest` on GHCR has the digest of this version (false too when GHCR does not answer) */
export async function isLatestImage(version: string, fetchFn: typeof fetch = fetch): Promise<boolean> {
    try {
        // GHCR wants an anonymous token even for public images
        const tokenRes = await fetchFn(`https://ghcr.io/token?scope=repository:${IMAGE}:pull&service=ghcr.io`, {
            headers: { 'User-Agent': USER_AGENT },
        });
        if (!tokenRes.ok) return false;
        const { token } = await tokenRes.json() as { token?: string };
        if (!token) return false;

        const digest = async (tag: string): Promise<string | null> => {
            const res = await fetchFn(`https://ghcr.io/v2/${IMAGE}/manifests/${tag}`, {
                method: 'HEAD',
                headers: { 'Authorization': `Bearer ${token}`, 'Accept': MANIFEST_TYPES, 'User-Agent': USER_AGENT },
            });
            return res.ok ? res.headers.get('docker-content-digest') : null;
        };
        const [released, latest] = await Promise.all([digest(version), digest('latest')]);
        logger.debug('Updates', `GHCR: ${version} is ${released}, latest is ${latest}`);
        return released !== null && released === latest;
    } catch (err) {
        logger.debug('Updates', `GHCR check error: ${err instanceof Error ? err.message : String(err)}`);
        return false;
    }
}
