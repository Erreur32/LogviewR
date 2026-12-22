import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, pickLatestRelease } from '../latestRelease.js';

const release = (tag_name: string, extra: { draft?: boolean; prerelease?: boolean } = {}) =>
    ({ tag_name, draft: false, prerelease: false, body: `notes of ${tag_name}`, ...extra });

test('the highest version wins, whatever the order of the list', () => {
    const latest = pickLatestRelease([release('v0.9.1'), release('v0.25.2'), release('v0.25.10')]);
    assert.deepEqual(latest, { version: '0.25.10', notes: 'notes of v0.25.10' });
});

test('drafts and pre-releases are never announced', () => {
    const latest = pickLatestRelease([
        release('v0.27.0', { draft: true }),
        release('v0.26.1', { prerelease: true }),
        release('v0.26.0-rc1'),
        release('v0.25.2'),
    ]);
    assert.equal(latest?.version, '0.25.2');
});

test('no published release: nothing to announce', () => {
    assert.equal(pickLatestRelease([]), null);
    assert.equal(pickLatestRelease([release('nightly')]), null);
});

test('a release without notes', () => {
    assert.deepEqual(pickLatestRelease([{ ...release('v1.0.0'), body: null }]), { version: '1.0.0', notes: undefined });
});

test('versions are compared as numbers', () => {
    assert.equal(compareVersions('0.10.0', '0.9.9'), 1);
    assert.equal(compareVersions('0.9.9', '0.10.0'), -1);
    assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
});
