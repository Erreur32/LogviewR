import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_FILE_SORT, nextSort, sortFiles } from '../fileSort.js';

const file = (path: string, size: number, extra: { domain?: string; machine?: string; type?: string; pluginName?: string } = {}) =>
    ({ path, size, pluginName: extra.pluginName ?? 'Nginx', type: extra.type ?? 'access', domain: extra.domain, machine: extra.machine });

describe('largest files table', () => {
    const remote = file('/@remote/4a32061670c4edb7/19094f655541550a/access.log.20261219', 300, { domain: 'b.example' });
    const local = file('/var/log/nginx/access.log', 500, { domain: 'a.example' });
    const syslog = file('/var/log/syslog', 100, { machine: 'Monitor', type: 'syslog', pluginName: 'Host System' });
    const noDomain = file('/var/log/nginx/error.log', 200, { type: 'error' });
    const files = [remote, local, syslog, noDomain];

    it('mixes the machines by real size, largest first', () => {
        assert.deepEqual(sortFiles(files, DEFAULT_FILE_SORT), [local, remote, noDomain, syslog]);
        assert.deepEqual(sortFiles(files, { key: 'size', dir: 'asc' }), [syslog, noDomain, remote, local]);
    });

    it('sorts text columns, empty values last, ties by size', () => {
        assert.deepEqual(sortFiles(files, { key: 'domain', dir: 'asc' }), [local, remote, syslog, noDomain]);
        assert.deepEqual(sortFiles(files, { key: 'domain', dir: 'desc' }), [syslog, remote, local, noDomain]);
        assert.deepEqual(sortFiles(files, { key: 'plugin', dir: 'asc' }), [syslog, local, remote, noDomain]);
    });

    it('flips the same column, starts a new one in its natural order', () => {
        assert.deepEqual(nextSort(DEFAULT_FILE_SORT, 'size'), { key: 'size', dir: 'asc' });
        assert.deepEqual(nextSort(DEFAULT_FILE_SORT, 'path'), { key: 'path', dir: 'asc' });
        assert.deepEqual(nextSort({ key: 'path', dir: 'asc' }, 'size'), { key: 'size', dir: 'desc' });
    });

    it('leaves the list given untouched', () => {
        const copy = [...files];
        sortFiles(files, { key: 'type', dir: 'desc' });
        assert.deepEqual(files, copy);
    });
});
