/**
 * Favorite log files (v0.18.0): per-user storage, limit, cascade on user
 * delete, and input validation of the /api/favorites routes.
 *
 * In-memory SQLite, dynamic imports so DATABASE_PATH is set before
 * connection.ts reads it.
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_PATH = ':memory:';
process.env.NODE_ENV = 'test';

const { initializeDatabase, closeDatabase, getDatabase } = await import('../connection.js');
const { LogFavoriteRepository, MAX_FAVORITES_PER_USER } = await import('../models/LogFavorite.js');
const { parseFavoriteInput } = await import('../../routes/favorites.js');

function addUser(username: string): number {
    const res = getDatabase()
        .prepare("INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, 'x', 'user')")
        .run(username, `${username}@example.test`);
    return Number(res.lastInsertRowid);
}

describe('LogFavoriteRepository', () => {
    beforeEach(() => {
        closeDatabase();
        initializeDatabase();
    });
    afterEach(() => closeDatabase());

    it('adds, lists and removes favorites per user', () => {
        const alice = addUser('alice');
        const bob = addUser('bob');
        assert.equal(LogFavoriteRepository.add(alice, 'npm', '/var/log/npm/proxy-host-1_access.log', 'access'), true);
        assert.equal(LogFavoriteRepository.add(alice, 'host-system', '/var/log/syslog', 'syslog'), true);
        assert.equal(LogFavoriteRepository.listForUser(alice).length, 2);
        assert.equal(LogFavoriteRepository.listForUser(bob).length, 0);

        assert.equal(LogFavoriteRepository.remove(bob, 'host-system', '/var/log/syslog'), false);
        assert.equal(LogFavoriteRepository.remove(alice, 'host-system', '/var/log/syslog'), true);
        assert.deepEqual(LogFavoriteRepository.listForUser(alice).map(f => f.pluginId), ['npm']);
    });

    it('adding twice keeps one row', () => {
        const alice = addUser('alice');
        LogFavoriteRepository.add(alice, 'apache', '/var/log/apache2/error.log', 'error');
        assert.equal(LogFavoriteRepository.add(alice, 'apache', '/var/log/apache2/error.log', 'error'), true);
        assert.equal(LogFavoriteRepository.listForUser(alice).length, 1);
    });

    it('refuses past the per-user limit', () => {
        const alice = addUser('alice');
        for (let i = 0; i < MAX_FAVORITES_PER_USER; i++) {
            assert.equal(LogFavoriteRepository.add(alice, 'host-system', `/var/log/f${i}.log`, 'syslog'), true);
        }
        assert.equal(LogFavoriteRepository.add(alice, 'host-system', '/var/log/one-more.log', 'syslog'), false);
    });

    it('drops the favorites of a deleted user', () => {
        const alice = addUser('alice');
        LogFavoriteRepository.add(alice, 'nginx', '/var/log/nginx/access.log', 'access');
        getDatabase().prepare('DELETE FROM users WHERE id = ?').run(alice);
        assert.equal(LogFavoriteRepository.listForUser(alice).length, 0);
    });
});

describe('parseFavoriteInput', () => {
    it('accepts a valid favorite', () => {
        assert.deepEqual(
            parseFavoriteInput({ pluginId: 'npm', filePath: '/var/log/npm/a.log', logType: 'access' }, true),
            { pluginId: 'npm', filePath: '/var/log/npm/a.log', logType: 'access' }
        );
    });

    it('rejects bad input', () => {
        const bad: unknown[] = [
            undefined,
            { pluginId: 'NPM;drop', filePath: '/a', logType: 'x' },
            { pluginId: 'npm', filePath: 'relative/a.log', logType: 'x' },
            { pluginId: 'npm', filePath: '/a\0b', logType: 'x' },
            { pluginId: 'npm', filePath: '/' + 'a'.repeat(1100), logType: 'x' },
            { pluginId: 'npm', filePath: '/a', logType: '<script>' },
            { pluginId: ['npm'], filePath: '/a', logType: 'x' },
        ];
        for (const b of bad) assert.ok('error' in parseFavoriteInput(b, true), JSON.stringify(b));
    });

    it('does not need logType for a removal', () => {
        assert.ok(!('error' in parseFavoriteInput({ pluginId: 'npm', filePath: '/a' }, false)));
    });
});
