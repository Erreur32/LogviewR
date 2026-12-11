/**
 * Favorite log files, per user
 *
 * A favorite is a (plugin, file path) pair the user starred in the log viewer
 * or from the dashboard history. Shown in the dashboard quick access card.
 */

import { getDatabase } from '../connection.js';

export interface LogFavorite {
    id: number;
    pluginId: string;
    filePath: string;
    logType: string;
    createdAt: number;
}

/** Keeps the dashboard card readable and bounds what one account can store. */
export const MAX_FAVORITES_PER_USER = 50;

function mapRow(row: any): LogFavorite {
    return {
        id: row.id,
        pluginId: row.plugin_id,
        filePath: row.file_path,
        logType: row.log_type,
        createdAt: row.created_at * 1000,
    };
}

export class LogFavoriteRepository {
    static listForUser(userId: number): LogFavorite[] {
        const rows = getDatabase()
            .prepare('SELECT * FROM log_favorites WHERE user_id = ? ORDER BY created_at DESC, id DESC')
            .all(userId);
        return rows.map(mapRow);
    }

    /**
     * Adds a favorite (no-op when it already exists).
     * Returns false when the user already has MAX_FAVORITES_PER_USER favorites.
     */
    static add(userId: number, pluginId: string, filePath: string, logType: string): boolean {
        const db = getDatabase();
        const exists = db
            .prepare('SELECT 1 FROM log_favorites WHERE user_id = ? AND plugin_id = ? AND file_path = ?')
            .get(userId, pluginId, filePath);
        if (exists) return true;
        const { n } = db.prepare('SELECT COUNT(*) AS n FROM log_favorites WHERE user_id = ?').get(userId) as { n: number };
        if (n >= MAX_FAVORITES_PER_USER) return false;
        db.prepare('INSERT INTO log_favorites (user_id, plugin_id, file_path, log_type) VALUES (?, ?, ?, ?)')
            .run(userId, pluginId, filePath, logType);
        return true;
    }

    static remove(userId: number, pluginId: string, filePath: string): boolean {
        const res = getDatabase()
            .prepare('DELETE FROM log_favorites WHERE user_id = ? AND plugin_id = ? AND file_path = ?')
            .run(userId, pluginId, filePath);
        return res.changes > 0;
    }
}
