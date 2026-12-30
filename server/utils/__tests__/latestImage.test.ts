import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLatestImage } from '../latestImage.js';
import { updateCacheMaxAge } from '../latestRelease.js';

/** Registry holding these tags: tag -> digest */
const registry = (tags: Record<string, string>) => (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('/token?')) return Response.json({ token: 't' });
    const digest = tags[url.split('/manifests/')[1]];
    return new Response(null, digest
        ? { status: 200, headers: { 'docker-content-digest': digest } }
        : { status: 404 });
}) as typeof fetch;

test('ready once latest is the image of the version', async () => {
    assert.equal(await isLatestImage('0.26.0', registry({ '0.26.0': 'sha256:b', latest: 'sha256:b' })), true);
});

test('not ready while latest is still the previous image', async () => {
    assert.equal(await isLatestImage('0.26.0', registry({ '0.26.0': 'sha256:b', latest: 'sha256:a' })), false);
});

test('not ready when an image is missing or the registry is unreachable', async () => {
    assert.equal(await isLatestImage('0.26.0', registry({ latest: 'sha256:a' })), false);
    assert.equal(await isLatestImage('0.26.0', registry({})), false);
    assert.equal(await isLatestImage('0.26.0', async () => { throw new Error('offline'); }), false);
});

test('an update whose image is not ready is checked again within 10 minutes', () => {
    const day = 24 * 3_600_000;
    assert.equal(updateCacheMaxAge({ updateAvailable: true, dockerReady: false }, 24), 10 * 60_000);
    assert.equal(updateCacheMaxAge({ updateAvailable: true, dockerReady: true }, 24), day);
    assert.equal(updateCacheMaxAge({ updateAvailable: false, dockerReady: false }, 24), day);
});
