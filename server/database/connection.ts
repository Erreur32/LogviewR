/**
 * Database connection module using SQLite (better-sqlite3)
 * 
 * SQLite is chosen for simplicity - no separate database server needed.
 * Can be easily migrated to PostgreSQL later if needed.
 */

import Database from 'better-sqlite3';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { logger } from '../utils/logger.js';
import { initializeDatabaseConfig } from './dbConfig.js';
import { encryptClearSecrets } from './fieldEncryption.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Database file path
// Use DATABASE_PATH env var if set, otherwise find project root and use data/dashboard.db
function getDatabasePath(): string {
    if (process.env.DATABASE_PATH) {
        return process.env.DATABASE_PATH;
    }
    
    // Find project root by looking for package.json (more reliable than __dirname)
    // This ensures the path is correct even when running with tsx watch
    let projectRoot = process.cwd();
    let currentDir = process.cwd();
    const maxDepth = 10;
    let depth = 0;
    
    // Find project root by looking for package.json
    while (depth < maxDepth && currentDir !== path.dirname(currentDir)) {
        if (fs.existsSync(path.join(currentDir, 'package.json'))) {
            projectRoot = currentDir;
            break;
        }
        currentDir = path.dirname(currentDir);
        depth++;
    }
    
    // Force absolute path from project root
    const dbPath = path.resolve(projectRoot, 'data', 'dashboard.db');
    return dbPath;
}

const dbPath = getDatabasePath();

/** Where the database is, the key file of its secrets is next to it */
export const databasePath = (): string => dbPath;

// Create database instance
let db: Database.Database | null = null;

/**
 * Get or create database connection
 * Creates the database file if it doesn't exist
 */
export function getDatabase(): Database.Database {
    if (!db) {
        // For in-memory database, skip directory creation
        if (dbPath !== ':memory:') {
            // Ensure data directory exists
            const dbDir = path.dirname(dbPath);
            if (!fs.existsSync(dbDir)) {
                fs.mkdirSync(dbDir, { recursive: true });
            }
        }

        db = new Database(dbPath);
        
        // Enable foreign keys
        db.pragma('foreign_keys = ON');
        
        // Apply basic WAL mode first (required before other configs)
        db.pragma('journal_mode = WAL');
        
        // Apply performance configuration (stored in app_config). On a fresh database the table
        // does not exist yet: initializeDatabase() applies it once the schema is created.
        const hasAppConfig = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'app_config'").get();
        if (hasAppConfig) {
            try {
                initializeDatabaseConfig();
            } catch (error) {
                logger.warn('Database', 'Failed to initialize database config:', error);
            }
        }
        
        if (dbPath !== ':memory:') {
            logger.success('Database', `Connected to SQLite database: ${dbPath}`);
            if (process.env.NODE_ENV === 'development') {
                logger.info('Database', `Database path: ${dbPath} (project root: ${process.cwd()})`);
            }
        }
    }
    
    return db;
}

/**
 * Close database connection
 */
export function closeDatabase(): void {
    if (db) {
        db.close();
        db = null;
        logger.debug('Database', 'Connection closed');
    }
}

/**
 * Force a WAL checkpoint to ensure all changes are written to the main database file
 * This is important in Docker environments where WAL files might not be properly synchronized
 */
export function checkpointWAL(): void {
    try {
        if (db) {
            // Checkpoint the WAL file to ensure all changes are written to the main database
            db.pragma('wal_checkpoint(TRUNCATE)');
            logger.debug('Database', 'WAL checkpoint completed');
        }
    } catch (error) {
        logger.error('Database', 'Failed to checkpoint WAL:', error);
    }
}

/**
 * Copy of the database next to it, made before a migration that rebuilds a table. It holds the
 * same secrets as the database: readable by its owner only.
 */
function copyBeforeMigration(database: Database.Database, version: string): void {
    if (dbPath === ':memory:') return;
    const copy = `${dbPath}.before-${version}`;
    const unfinished = `${copy}.tmp`;
    fs.rmSync(unfinished, { force: true });
    fs.writeFileSync(unfinished, '', { mode: 0o600 });
    database.prepare('VACUUM INTO ?').run(unfinished);
    fs.renameSync(unfinished, copy);
    logger.info('Database', `Database copied to ${copy} before its migration`);
}

/** Migration (v0.19.0): one row per day, plugin and machine. Rows written before are this machine's. */
function addMachineToDailyStats(database: Database.Database): void {
    const columns = (database.prepare("SELECT name FROM pragma_table_info('log_daily_stats')").all() as { name: string }[]).map((c) => c.name);
    if (columns.includes('machine_id')) return;
    copyBeforeMigration(database, 'v0.19.0');
    const kept = columns.join(', ');
    database.transaction(() => {
        database.exec('ALTER TABLE log_daily_stats RENAME TO log_daily_stats_old');
        createLogDailyStatsTable(database);
        database.exec(`INSERT INTO log_daily_stats (${kept}) SELECT ${kept} FROM log_daily_stats_old`);
        database.exec('DROP TABLE log_daily_stats_old');
    })();
}

/**
 * Daily rollup of log-analytics stats (count/unique IPs/bytes/status groups per plugin and machine).
 * Populated going forward by logAnalyticsRollupService; no retroactive backfill since
 * raw log rotation already destroyed that history: this table exists to stop that from
 * happening again for future days.
 */
function createLogDailyStatsTable(database: Database.Database): void {
    database.exec(`CREATE TABLE IF NOT EXISTS log_daily_stats (
        date         TEXT    NOT NULL,
        plugin_id    TEXT    NOT NULL,
        count        INTEGER NOT NULL DEFAULT 0,
        unique_ips   INTEGER NOT NULL DEFAULT 0,
        total_bytes  INTEGER NOT NULL DEFAULT 0,
        status_2xx   INTEGER NOT NULL DEFAULT 0,
        status_3xx   INTEGER NOT NULL DEFAULT 0,
        status_4xx   INTEGER NOT NULL DEFAULT 0,
        status_5xx   INTEGER NOT NULL DEFAULT 0,
        status_other INTEGER NOT NULL DEFAULT 0,
        updated_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')),
        top_urls        TEXT NOT NULL DEFAULT '[]',
        top_ips         TEXT NOT NULL DEFAULT '[]',
        top_referers    TEXT NOT NULL DEFAULT '[]',
        top_user_agents TEXT NOT NULL DEFAULT '[]',
        status_404   INTEGER NOT NULL DEFAULT 0,
        static_files INTEGER NOT NULL DEFAULT 0,
        hour_counts  TEXT,
        machine_id   TEXT NOT NULL DEFAULT 'local',
        partial      INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (date, plugin_id, machine_id)
    )`);
}

function initializeLogDailyStatsTable(database: Database.Database): void {
    createLogDailyStatsTable(database);
    // Migration: top-20-per-category JSON columns ({key,count,percent}[]), added after the
    // initial table so the Tops tab can be DB-first too, not just the KPI/graph widgets.
    for (const col of ['top_urls', 'top_ips', 'top_referers', 'top_user_agents']) {
        try { database.exec(`ALTER TABLE log_daily_stats ADD COLUMN ${col} TEXT NOT NULL DEFAULT '[]'`); } catch { /* already exists */ }
    }
    // Migration: status_404 (subset of status_4xx) and static_files, so the Overview KPI bar's
    // "notFound"/"staticFiles" tiles can be served from the rollup too, matching computeOverview().
    for (const col of ['status_404', 'static_files']) {
        try { database.exec(`ALTER TABLE log_daily_stats ADD COLUMN ${col} INTEGER NOT NULL DEFAULT 0`); } catch { /* already exists */ }
    }
    // Migration (v0.18.8): requests per UTC hour, JSON of 24 numbers, so the calendar's
    // hour x day grids can be read from the rollup. NULL = not filled yet (rows written
    // before v0.18.8), '[]' = checked but the raw logs of that day are gone.
    try { database.exec('ALTER TABLE log_daily_stats ADD COLUMN hour_counts TEXT'); } catch { /* already exists */ }
    addMachineToDailyStats(database);
    // Migration (v0.24.1): 1 = the logs of that day were too large to be counted entirely
    try { database.exec('ALTER TABLE log_daily_stats ADD COLUMN partial INTEGER NOT NULL DEFAULT 0'); } catch { /* already exists */ }
}

/** Sign-in protection (v0.24.0): two-factor and failed attempts, also added to older databases */
function addSignInSchema(database: Database.Database): void {
    // totp_secret: NULL = never set up, else encrypted (fieldEncryption.ts). It only counts once
    // totp_enabled_at is set, after a first code. session_salt: see twoFactorService.ts.
    const userColumns = new Set((database.pragma('table_info(users)') as { name: string }[]).map((c) => c.name));
    const twoFactorColumns = { totp_secret: 'TEXT', totp_enabled_at: 'INTEGER', totp_last_step: 'INTEGER', session_salt: 'TEXT' };
    for (const [name, type] of Object.entries(twoFactorColumns)) {
        if (!userColumns.has(name)) database.exec(`ALTER TABLE users ADD COLUMN ${name} ${type}`);
    }
    database.exec(`
        CREATE TABLE IF NOT EXISTS recovery_codes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            code_hash TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_recovery_codes_user_id ON recovery_codes(user_id);
        CREATE TABLE IF NOT EXISTS login_failures (
            key TEXT PRIMARY KEY,
            count INTEGER NOT NULL,
            first_at INTEGER NOT NULL,
            blocked_until INTEGER
        );
    `);
    encryptClearSecrets(database, dbPath);
}

/**
 * Initialize database schema (create tables if they don't exist)
 */
export function initializeDatabase(): void {
    const database = getDatabase();
    
    // Users table
    database.exec(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin', 'user', 'viewer')),
            enabled INTEGER NOT NULL DEFAULT 1,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            last_login DATETIME,
            last_login_ip TEXT,
            avatar TEXT
        )
    `);

    // Add new columns if they don't exist (migration for existing databases)
    try {
        database.exec(`
            ALTER TABLE users ADD COLUMN last_login_ip TEXT;
        `);
    } catch (e: any) {
        // Column already exists, ignore error
        if (!e.message?.includes('duplicate column name')) {
            logger.debug('Database', 'Migration: last_login_ip column may already exist');
        }
    }

    try {
        database.exec(`
            ALTER TABLE users ADD COLUMN avatar TEXT;
        `);
    } catch (e: any) {
        // Column already exists, ignore error
        if (!e.message?.includes('duplicate column name')) {
            logger.debug('Database', 'Migration: avatar column may already exist');
        }
    }

    addSignInSchema(database);

    // Plugin configurations table
    database.exec(`
        CREATE TABLE IF NOT EXISTS plugin_configs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            plugin_id TEXT NOT NULL,
            enabled INTEGER NOT NULL DEFAULT 0,
            settings TEXT NOT NULL DEFAULT '{}',
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(plugin_id)
        )
    `);

    // Logs table
    database.exec(`
        CREATE TABLE IF NOT EXISTS logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            username TEXT,
            plugin_id TEXT,
            action TEXT NOT NULL,
            resource TEXT NOT NULL,
            resource_id TEXT,
            details TEXT,
            ip_address TEXT,
            user_agent TEXT,
            level TEXT NOT NULL DEFAULT 'info' CHECK(level IN ('info', 'warning', 'error')),
            timestamp DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
        )
    `);

    // User plugin permissions table
    database.exec(`
        CREATE TABLE IF NOT EXISTS user_plugin_permissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            plugin_id TEXT NOT NULL,
            can_view INTEGER NOT NULL DEFAULT 1,
            can_edit INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            UNIQUE(user_id, plugin_id)
        )
    `);

    // App configuration table (for metrics, etc.)
    database.exec(`
        CREATE TABLE IF NOT EXISTS app_config (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);

    // Revoked JWT tokens (persisted blacklist surviving container restarts)
    database.exec(`
        CREATE TABLE IF NOT EXISTS revoked_tokens (
            token TEXT PRIMARY KEY,
            expires_at INTEGER NOT NULL
        )
    `);

    // Network scans table (for network scan plugin)
    database.exec(`
        CREATE TABLE IF NOT EXISTS network_scans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ip TEXT NOT NULL UNIQUE,
            mac TEXT,
            hostname TEXT,
            vendor TEXT,
            hostname_source TEXT,
            vendor_source TEXT,
            status TEXT NOT NULL DEFAULT 'unknown' CHECK(status IN ('online', 'offline', 'unknown')),
            ping_latency INTEGER,
            first_seen DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            last_seen DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            scan_count INTEGER NOT NULL DEFAULT 1,
            additional_info TEXT
        )
    `);
    
    // Migration: Add hostname_source and vendor_source columns if they don't exist
    try {
        database.exec(`
            ALTER TABLE network_scans ADD COLUMN hostname_source TEXT;
        `);
    } catch (error: any) {
        // Column already exists, ignore
        if (!error.message?.includes('duplicate column')) {
            logger.debug('Database', 'Migration: hostname_source column may already exist');
        }
    }
    
    try {
        database.exec(`
            ALTER TABLE network_scans ADD COLUMN vendor_source TEXT;
        `);
    } catch (error: any) {
        // Column already exists, ignore
        if (!error.message?.includes('duplicate column')) {
            logger.debug('Database', 'Migration: vendor_source column may already exist');
        }
    }

    // Network scan history table (tracks each time an IP is seen)
    database.exec(`
        CREATE TABLE IF NOT EXISTS network_scan_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ip TEXT NOT NULL,
            status TEXT NOT NULL CHECK(status IN ('online', 'offline', 'unknown')),
            ping_latency INTEGER,
            seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (ip) REFERENCES network_scans(ip) ON DELETE CASCADE
        )
    `);

    // Latency monitoring tables removed - Latency monitoring system removed

    // Fail2ban plugin tables (f2b_events, f2b_sync_state, f2b_jail_domain, f2b_ipset_snapshots,
    // f2b_ip_geo, f2b_whois_cache) are no longer created: the plugin was removed in v0.18.17.
    // Tables left in older databases are kept as they are (never dropped).

    // Audit trail for MCP server actions (confirm-gated writes + rejected/unconfirmed attempts)
    database.exec(`
        CREATE TABLE IF NOT EXISTS mcp_action_audit (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            actor         TEXT    NOT NULL DEFAULT 'unknown-mcp-agent',
            tool_name     TEXT    NOT NULL,
            params_json   TEXT    NOT NULL,
            confirmed     INTEGER NOT NULL DEFAULT 0,
            result        TEXT    NOT NULL,
            error_message TEXT,
            created_at    INTEGER NOT NULL DEFAULT (strftime('%s','now'))
        )
    `);
    database.exec(`
        CREATE INDEX IF NOT EXISTS idx_mcp_audit_tool  ON mcp_action_audit(tool_name, created_at);
        CREATE INDEX IF NOT EXISTS idx_mcp_audit_actor ON mcp_action_audit(actor, created_at)
    `);

    // Dedicated MCP HTTP API tokens (headless remote clients, never the browser session JWT)
    database.exec(`
        CREATE TABLE IF NOT EXISTS mcp_api_tokens (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            name          TEXT    NOT NULL,
            token_hash    TEXT    NOT NULL,
            token_prefix  TEXT    NOT NULL,
            scope         TEXT    NOT NULL DEFAULT 'read',
            created_by    TEXT    NOT NULL,
            created_at    INTEGER NOT NULL DEFAULT (strftime('%s','now')),
            expires_at    INTEGER NOT NULL,
            last_used_at  INTEGER,
            revoked_at    INTEGER
        )
    `);
    database.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_mcp_tokens_hash ON mcp_api_tokens(token_hash)
    `);

    // mcp_pending_actions (MCP write approval queue) is no longer created: the MCP write tools were
    // removed in v0.18.16. An existing table is left as it is, with its history.

    // Favorite log files, per user (dashboard quick access)
    database.exec(`
        CREATE TABLE IF NOT EXISTS log_favorites (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            plugin_id TEXT NOT NULL,
            file_path TEXT NOT NULL,
            log_type TEXT NOT NULL,
            created_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            UNIQUE(user_id, plugin_id, file_path)
        )
    `);

    // Log sources table (configuration for log sources: Apache, Nginx, System, etc.)
    database.exec(`
        CREATE TABLE IF NOT EXISTS log_sources (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            plugin_id TEXT NOT NULL,
            type TEXT NOT NULL,
            base_path TEXT NOT NULL,
            file_patterns TEXT NOT NULL DEFAULT '[]',
            enabled INTEGER NOT NULL DEFAULT 1,
            follow INTEGER NOT NULL DEFAULT 1,
            max_lines INTEGER NOT NULL DEFAULT 1000,
            filters TEXT,
            timezone TEXT,
            health_status TEXT CHECK(health_status IN ('healthy', 'degraded', 'down')),
            last_health_check DATETIME,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);

    // Log files table (individual log files within a source)
    database.exec(`
        CREATE TABLE IF NOT EXISTS log_files (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            source_id INTEGER NOT NULL,
            file_path TEXT NOT NULL,
            log_type TEXT NOT NULL,
            enabled INTEGER NOT NULL DEFAULT 1,
            follow INTEGER NOT NULL DEFAULT 1,
            max_lines INTEGER NOT NULL DEFAULT 1000,
            filters TEXT,
            last_read_position INTEGER,
            new_lines_count INTEGER NOT NULL DEFAULT 0,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (source_id) REFERENCES log_sources(id) ON DELETE CASCADE,
            UNIQUE(source_id, file_path)
        )
    `);

    initializeLogDailyStatsTable(database);

    // Create indexes for better performance
    database.exec(`
        CREATE INDEX IF NOT EXISTS idx_logs_user_id ON logs(user_id);
        CREATE INDEX IF NOT EXISTS idx_logs_plugin_id ON logs(plugin_id);
        CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON logs(timestamp);
        CREATE INDEX IF NOT EXISTS idx_logs_action ON logs(action);
        CREATE INDEX IF NOT EXISTS idx_user_plugin_permissions_user_id ON user_plugin_permissions(user_id);
        CREATE INDEX IF NOT EXISTS idx_user_plugin_permissions_plugin_id ON user_plugin_permissions(plugin_id);
        CREATE INDEX IF NOT EXISTS idx_network_scans_ip ON network_scans(ip);
        CREATE INDEX IF NOT EXISTS idx_network_scans_last_seen ON network_scans(last_seen);
        CREATE INDEX IF NOT EXISTS idx_network_scans_status ON network_scans(status);
        CREATE INDEX IF NOT EXISTS idx_network_scan_history_ip ON network_scan_history(ip);
        CREATE INDEX IF NOT EXISTS idx_network_scan_history_seen_at ON network_scan_history(seen_at);
        CREATE INDEX IF NOT EXISTS idx_network_scan_history_status ON network_scan_history(status);
        -- Latency monitoring indexes removed - Latency monitoring system removed
        CREATE INDEX IF NOT EXISTS idx_log_sources_plugin_id ON log_sources(plugin_id);
        CREATE INDEX IF NOT EXISTS idx_log_sources_enabled ON log_sources(enabled);
        CREATE INDEX IF NOT EXISTS idx_log_files_source_id ON log_files(source_id);
        CREATE INDEX IF NOT EXISTS idx_log_files_file_path ON log_files(file_path);
        CREATE INDEX IF NOT EXISTS idx_log_files_enabled ON log_files(enabled);
    `);

    logger.success('Database', 'Schema initialized');

    // Fresh database: the performance settings could not be applied when it was opened
    try {
        initializeDatabaseConfig();
    } catch (error) {
        logger.warn('Database', 'Failed to initialize database config:', error);
    }
}

