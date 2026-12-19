/**
 * Host System Log Plugin
 * 
 * Plugin for reading system logs (syslog, journald, etc.)
 */

import { checkLogFileAccess } from '../../services/logFileAccess.js';
import { BasePlugin, type ExcludeFilters } from '../base/BasePlugin.js';
import { SyslogParser } from './SyslogParser.js';
import { AuthLogParser } from './AuthLogParser.js';
import { KernLogParser } from './KernLogParser.js';
import { DaemonLogParser } from './DaemonLogParser.js';
import { MailLogParser } from './MailLogParser.js';
import { Fail2banHostLogParser } from './Fail2banHostLogParser.js';
import { CustomLogParser, type CustomParserConfig } from './CustomLogParser.js';
import { parseJournaldJson, isJournaldJson } from './JournaldJsonParser.js';
import { parseNextcloudLine, parseScriptLogLine } from './NextcloudLogParser.js';
import { parsePackageLine, parsePhpFpmLine, parseLynisLine, parseRedisLine, parseMariadbLine, parseClamavLine, parseCloudInitLine } from './ServiceLogParsers.js';
import { detectOS, getDefaultLogFiles, getDefaultFilePatterns } from './OSDetector.js';
import { detectLogFormatFromLines, validateDetectedFormat } from './LogFormatDetector.js';
import { logReaderService } from '../../services/logReaderService.js';
import { detectLoggingServices, getPrimaryLoggingService, type DetectedLoggingService } from './LoggingServiceDetector.js';
import type { LogSourcePlugin, LogFileInfo, ParsedLogEntry } from '../base/LogSourcePluginInterface.js';
import type { PluginStats } from '../base/PluginInterface.js';
import * as fs from 'node:fs/promises';
import * as fsSync from 'node:fs';
import * as path from 'node:path';
import { logger } from '../../utils/logger.js';
import { globToLogRegex } from '../../utils/globToRegex.js';
import { parsableLine } from '../base/ParserUtils.js';

const SYSTEM_BASE_FILE_TYPES = ['syslog', 'journald', 'auth', 'kern', 'daemon', 'mail', 'fail2ban'] as const;
export type SystemBaseFileType = typeof SYSTEM_BASE_FILE_TYPES[number];

const AUTO_DETECTED_FILE_TYPES = ['syslog', 'auth', 'kern', 'daemon', 'mail', 'fail2ban', 'nextcloud', 'packages', 'php-fpm', 'lynis', 'redis', 'mariadb', 'clamav', 'cloud-init', 'custom'] as const;
export type AutoDetectedFileType = typeof AUTO_DETECTED_FILE_TYPES[number];

/**
 * Application folders of /var/log scanned one level deep even though host-system skips
 * subdirectories: their files have a dedicated parser.
 */
/** Types with a dedicated parser: chosen from the file name even when the file was added by hand */
const NAME_DETECTED_TYPES = new Set(['nextcloud', 'packages', 'php-fpm', 'lynis', 'redis', 'mariadb', 'clamav', 'cloud-init']);

const KNOWN_APP_LOG_DIRS = new Set(['nextcloud', 'apt', 'unattended-upgrades', 'redis', 'mysql', 'mariadb', 'clamav']);

export interface HostSystemPluginConfig {
    // Catégorie 1 : Fichiers Système de Base
    // Auto-détectés avec regex standard validée, fichiers importants du système
    systemBaseFiles?: Array<{
        path: string;
        type: SystemBaseFileType;
        enabled: boolean;
        detected: boolean; // Auto-détecté par le système
        validated: boolean; // Regex standard validée et fonctionnelle
        isSystemCritical: boolean; // Fichier important du système
    }>;
    
    // Catégorie 2 : Fichiers Auto-détectés Validés
    // Auto-détectés et validés, mais ne faisant pas partie du système de base
    autoDetectedFiles?: Array<{
        path: string;
        type: AutoDetectedFileType;
        enabled: boolean;
        detected: boolean;
        validated: boolean; // Regex standard validée
        parserType: string; // Type de parser utilisé (syslog, auth, etc.)
    }>;
    
    // Catégorie 3 : Fichiers Custom
    // Nécessitent une regex custom par fichier
    customFiles?: Array<{
        path: string;
        type: 'custom';
        enabled: boolean;
        customParserConfig: CustomParserConfig; // Regex custom obligatoire
        detected: boolean; // Peut être auto-détecté mais nécessite regex custom
    }>;
    
    // Legacy support: pour compatibilité avec anciennes configurations
    logFiles?: Array<{
        path: string;
        type: SystemBaseFileType | 'custom';
        enabled: boolean;
        customParserConfig?: CustomParserConfig;
    }>;
    
    journaldEnabled: boolean;
    follow: boolean;
    maxLines: number;
    
    excludeFilters?: ExcludeFilters;
}

export class HostSystemLogPlugin extends BasePlugin implements LogSourcePlugin {
    // Host root path used when running inside Docker with host filesystem mounted
    private readonly HOST_ROOT_PATH = process.env.HOST_ROOT_PATH || '/host';
    private readonly DOCKER_LOG_PATH = '/host/logs';
    private readonly STANDARD_LOG_PATH = '/var/log';

    private defaultLogFiles: Array<{ path: string; type: string; enabled: boolean }> = [];

    private osInfo: Awaited<ReturnType<typeof detectOS>> | null = null;

    constructor() {
        super('host-system', 'Host System Logs', '0.1.4');
        void this.initOsDetection();
    }

    private async initOsDetection(): Promise<void> {
        try {
            const info = await detectOS();
            this.osInfo = info;
            this.defaultLogFiles = getDefaultLogFiles(info.type);
            logger.debug('HostSystem', `OS detected: ${info.type} ${info.version || ''}`);
        } catch (err) {
            logger.warn('HostSystem', `Failed to detect OS: ${err instanceof Error ? err.message : String(err)}`);
            this.defaultLogFiles = getDefaultLogFiles('debian');
        }
    }

    /**
     * Get the base path for logs (Docker or standard)
     */
    private getLogBasePath(): string {
        if (this.isDocker()) {
            // Check if /host/logs exists (symlink created by docker-entrypoint.sh)
            if (fsSync.existsSync(this.DOCKER_LOG_PATH)) {
                return this.DOCKER_LOG_PATH;
            }
            // Fallback: use /host/var/log directly if symlink doesn't exist
            const directPath = `${this.HOST_ROOT_PATH}/var/log`;
            if (fsSync.existsSync(directPath)) {
                return directPath;
            }
        }
        // Fallback to standard path
        return this.STANDARD_LOG_PATH;
    }

    // Note: convertToDockerPath is now inherited from BasePlugin

    async getStats(): Promise<PluginStats> {
        // Host system plugin doesn't provide device/network stats
        return {};
    }

    async testConnection(): Promise<boolean> {
        // Test if we can read at least one log file
        try {
            const config = this.config?.settings as unknown as HostSystemPluginConfig | undefined;
            const logFiles = config?.logFiles || this.defaultLogFiles;
            const basePath = this.getLogBasePath();

            // Test if base path is accessible
            try {
                await fs.access(basePath);
            } catch (err) {
                logger.warn('HostSystemLog', `testConnection: base path not accessible — ${basePath}: ${(err as NodeJS.ErrnoException).code}`);
                return false;
            }

            for (const logFile of logFiles) {
                if (logFile.enabled) {
                    try {
                        const dockerPath = this.convertToDockerPath(logFile.path);
                        await fs.access(dockerPath);
                        return true;
                    } catch {
                        // File doesn't exist, continue
                    }
                }
            }
            
            // If journald is enabled, test that journalctl is actually accessible
            if (config?.journaldEnabled) {
                const journalPath = this.convertToDockerPath('/run/log/journal');
                const journalPath2 = this.convertToDockerPath('/var/log/journal');
                try {
                    await fs.access(journalPath);
                    return true;
                } catch {
                    try {
                        await fs.access(journalPath2);
                        return true;
                    } catch {
                        logger.warn('HostSystemLog', 'testConnection: journald enabled but journal directories not accessible');
                        return false;
                    }
                }
            }

            logger.warn('HostSystemLog', 'testConnection: no accessible log file found in configured paths');
            return false;
        } catch (err) {
            logger.warn('HostSystemLog', `testConnection: unexpected error — ${err}`);
            return false;
        }
    }

    /**
     * Host-system override: exclude all subdirectories by default
     * (system log files are already detected; user adds subdirectories manually)
     */
    private shouldExclude(filePath: string, entryName: string, isDirectory: boolean, basePath: string): boolean {
        const config = this.config?.settings as unknown as HostSystemPluginConfig | undefined;
        const excludeFilters = config?.excludeFilters;

        // Exclude subdirectories of basePath unless user configured explicit directory filters
        if (isDirectory) {
            const normalizedBase = path.resolve(basePath).replaceAll('\\', '/');
            const normalizedPath = path.resolve(filePath).replaceAll('\\', '/');
            if (normalizedPath.startsWith(normalizedBase + '/') && normalizedPath !== normalizedBase) {
                if (!excludeFilters?.directories?.length) return true;
            }
        }

        return this.shouldExcludeByFilters(filePath, entryName, isDirectory, excludeFilters);
    }

    async scanLogFiles(basePath: string, patterns: string[]): Promise<LogFileInfo[]> {
        const results: LogFileInfo[] = [];
        
        try {
            // Convert basePath to Docker path if needed (handles /var/log, /var/log/apache2, etc.)
            const actualBasePath = this.convertToDockerPath(basePath);

            // If no patterns provided, use default patterns
            const actualPatterns = patterns.length > 0 ? patterns : this.getDefaultFilePatterns();

            const regexPatterns = actualPatterns.map(p => globToLogRegex(p));
            const excludeFilters = (this.config?.settings as unknown as HostSystemPluginConfig | undefined)?.excludeFilters;

            // For host-system: only scan the base directory, not subdirectories
            // System log files are already detected via logging service detection
            // User can manually add files/directories if needed
            const scanDirectory = async (dir: string, depth: number = 0): Promise<void> => {
                // Only scan base directory (depth 0) and the known application folders (depth 1)
                if (depth > 1) {
                    return;
                }

                try {
                    const entries = await fs.readdir(dir, { withFileTypes: true });
                    
                    for (const entry of entries) {
                        const fullPath = path.join(dir, entry.name);

                        if (depth === 0 && entry.isDirectory() && KNOWN_APP_LOG_DIRS.has(entry.name.toLowerCase())) {
                            if (!this.shouldExcludeByFilters(fullPath, entry.name, true, excludeFilters)) {
                                await scanDirectory(fullPath, depth + 1);
                            }
                            continue;
                        }

                        // Check exclusion filters first (includes default directory exclusion for host-system)
                        if (this.shouldExclude(fullPath, entry.name, entry.isDirectory(), actualBasePath)) {
                            continue;
                        }
                        
                        // Skip common non-log directories (fallback if not in excludeFilters)
                        if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'lost+found') {
                            continue;
                        }
                        
                        if (entry.isDirectory()) {
                            // For host-system: skip all subdirectories by default
                            // User can manually add specific files/directories if needed
                            continue;
                        } else if (entry.isFile()) {
                            // Skip compressed files (.gz, .bz2, .xz, .tar.gz) for now
                            const filename = entry.name.toLowerCase();
                            if (filename.endsWith('.gz') || filename.endsWith('.bz2') || 
                                filename.endsWith('.xz') || filename.endsWith('.tar.gz') ||
                                filename.endsWith('.tar.bz2') || filename.endsWith('.tar.xz')) {
                                continue;
                            }
                            
                            // Check if filename matches any pattern
                            const matches = regexPatterns.some(regex => regex.test(entry.name));
                            
                            if (matches) {
                                try {
                                    // Double-check that file exists and is accessible
                                    const stats = await fs.stat(fullPath);
                                    
                                    // Verify it's actually a file (not a directory or symlink)
                                    if (!stats.isFile()) {
                                        continue;
                                    }
                                    
                                    const logType = this.determineLogType(fullPath);
                                    
                                    results.push({
                                        path: fullPath,
                                        type: logType,
                                        size: stats.size,
                                        modified: stats.mtime
                                    });
                                } catch (statError) {
                                    // Skip files we can't access or that don't exist
                                    // This ensures we only list files that actually exist
                                    continue;
                                }
                            }
                        }
                    }
                } catch (readError) {
                    // Skip directories we can't access
                    // Log error in debug mode only
                    if (process.env.DEBUG === 'true') {
                        logger.debug('HostSystem', `Cannot read directory ${dir}: ${readError instanceof Error ? readError.message : String(readError)}`);
                    }
                }
            };

            await scanDirectory(actualBasePath);
            results.push(...await this.listConfiguredFilesOutside(actualBasePath, results));
        } catch (error) {
            logger.error('HostSystem', `Error scanning files: ${error instanceof Error ? error.message : String(error)}`);
        }
        
        return results;
    }

    /**
     * Files added by hand in the plugin settings that sit outside the scanned folder
     * (e.g. Nextcloud's data/nextcloud.log). Without this they could be saved but never opened.
     * A file with a dedicated parser gets its type from its name, unless a custom regex is set.
     * A file that cannot be reached is still listed, with the reason in `access`, so the menu can
     * warn instead of hiding it. Missing files only for the ones the user added (customFiles): the
     * OS-detected lists name files that do not exist on every host.
     */
    private async listConfiguredFilesOutside(scannedBase: string, already: LogFileInfo[]): Promise<LogFileInfo[]> {
        const config = this.config?.settings as unknown as HostSystemPluginConfig | undefined;
        type Entry = { path?: string; type?: string; enabled?: boolean; customParserConfig?: CustomParserConfig };
        const userAdded = new Set<Entry>(config?.customFiles ?? []);
        const entries: Entry[] = [
            ...(config?.logFiles ?? []),
            ...(config?.customFiles ?? []),
            ...(config?.autoDetectedFiles ?? []),
            ...(config?.systemBaseFiles ?? []),
        ];
        const base = path.resolve(scannedBase);
        const seen = new Set(already.map(f => path.resolve(f.path)));
        const found: LogFileInfo[] = [];

        for (const entry of entries) {
            if (typeof entry?.path !== 'string' || !path.isAbsolute(entry.path) || entry.enabled === false) continue;
            const filePath = path.resolve(this.resolveDockerPathSync(entry.path));
            if (seen.has(filePath)) continue;
            const isUserAdded = userAdded.has(entry);
            // Inside the scanned folder only the user's own files: the scan already covers the rest
            if ((filePath === base || filePath.startsWith(base + path.sep)) && !isUserAdded) continue;

            const detected = this.determineLogType(entry.path);
            let type = entry.type || detected;
            if (entry.customParserConfig?.regex) type = 'custom';
            else if (NAME_DETECTED_TYPES.has(detected)) type = detected;

            const access = await checkLogFileAccess(filePath);
            if (access === 'ok' || access === 'unreadable') {
                const stats = await fs.stat(filePath);
                found.push({ path: filePath, type, size: stats.size, modified: stats.mtime, access });
            } else if (access === 'folder-blocked' || isUserAdded) {
                found.push({ path: filePath, type, size: 0, modified: new Date(0), access });
            } else {
                continue;
            }
            seen.add(filePath);
        }
        return found;
    }

    parseLogLine(rawLine: string, logType: string): ParsedLogEntry | null {
        const line = parsableLine(rawLine);
        if (line === null) return null;

        // Check if line is JSON format (journald JSON) - auto-detect (nextcloud.log is JSON too)
        if (logType !== 'nextcloud' && isJournaldJson(line)) {
            const jsonResult = parseJournaldJson(line);
            if (jsonResult) {
                return jsonResult;
            }
            // If JSON parsing fails, fall through to regular parsing
        }

        // Get custom parser config if available
        const config = this.config?.settings as unknown as HostSystemPluginConfig | undefined;
        const logFile = config?.logFiles?.find(f => f.type === logType);
        const customParserConfig = logFile?.customParserConfig;

        switch (logType) {
            case 'syslog':
                return SyslogParser.parseSyslogLine(line);
            case 'journald':
                // Try JSON format first, then fallback to text format
                if (isJournaldJson(line)) {
                    const jsonResult = parseJournaldJson(line);
                    if (jsonResult) {
                        return jsonResult;
                    }
                }
                return SyslogParser.parseJournaldLine(line);
            case 'auth':
                return AuthLogParser.parseAuthLine(line);
            case 'kern':
                return KernLogParser.parseKernLine(line);
            case 'daemon':
                return DaemonLogParser.parseDaemonLine(line);
            case 'mail':
                return MailLogParser.parseMailLine(line);
            case 'fail2ban':
                return Fail2banHostLogParser.parseFail2banLine(line);
            case 'nextcloud':
                return parseNextcloudLine(line);
            case 'packages':
                return parsePackageLine(line);
            case 'php-fpm':
                return parsePhpFpmLine(line);
            case 'lynis':
                return parseLynisLine(line);
            case 'redis':
                return parseRedisLine(line);
            case 'mariadb':
                return parseMariadbLine(line);
            case 'clamav':
                return parseClamavLine(line);
            case 'cloud-init':
                return parseCloudInitLine(line);
            case 'custom':
                if (customParserConfig) {
                    return CustomLogParser.parseCustomLine(line, customParserConfig);
                }
                // Fallback: "date [LEVEL] message" (shell scripts, strict), then syslog, then raw message
                return parseScriptLogLine(line) || SyslogParser.parseSyslogLine(line) || {
                    message: line.trim(),
                    level: 'info'
                };
            default:
                // "date [LEVEL] message" (shell scripts, strict), then syslog, then raw message
                return parseScriptLogLine(line) || SyslogParser.parseSyslogLine(line) || {
                    message: line.trim(),
                    level: 'info'
                };
        }
    }

    getColumns(logType: string): string[] {
        switch (logType) {
            case 'syslog':
            case 'journald':
                return ['timestamp', 'hostname', 'tag', 'level', 'message'];
            case 'auth':
                return ['timestamp', 'hostname', 'service', 'level', 'user', 'action', 'message'];
            case 'kern':
                return ['timestamp', 'hostname', 'level', 'component', 'message'];
            case 'daemon':
                return ['timestamp', 'hostname', 'service', 'level', 'pid', 'message'];
            case 'mail':
                return ['timestamp', 'hostname', 'service', 'level', 'action', 'ipAddress', 'queueId', 'message'];
            case 'fail2ban':
                return ['timestamp', 'level', 'jail', 'action', 'ipAddress', 'message'];
            case 'nextcloud':
                return ['timestamp', 'level', 'app', 'user', 'ipAddress', 'method', 'url', 'message'];
            case 'packages':
                return ['timestamp', 'level', 'action', 'package', 'version', 'message'];
            case 'php-fpm':
                return ['timestamp', 'level', 'pool', 'message'];
            case 'lynis':
                return ['timestamp', 'level', 'test', 'message'];
            case 'redis':
                return ['timestamp', 'level', 'pid', 'role', 'message'];
            case 'mariadb':
                return ['timestamp', 'level', 'component', 'thread', 'message'];
            case 'clamav':
                return ['timestamp', 'level', 'message'];
            case 'cloud-init':
                // module: cloud-init.log, stage: cloud-init-output.log (empty columns are hidden by the table)
                return ['timestamp', 'level', 'module', 'stage', 'message'];
            case 'custom':
            default:
                return ['timestamp', 'level', 'message'];
        }
    }

    validateConfig(config: unknown): boolean {
        if (!config || typeof config !== 'object') {
            return false;
        }

        const cfg = config as HostSystemPluginConfig;
        
        // Validate new structure (systemBaseFiles, autoDetectedFiles, customFiles)
        if (cfg.systemBaseFiles) {
            if (!Array.isArray(cfg.systemBaseFiles)) {
                return false;
            }
            for (const file of cfg.systemBaseFiles) {
                if (!file.path || typeof file.path !== 'string') {
                    return false;
                }
                if (!SYSTEM_BASE_FILE_TYPES.includes(file.type)) {
                    return false;
                }
                if (typeof file.enabled !== 'boolean') {
                    return false;
                }
            }
        }

        if (cfg.autoDetectedFiles) {
            if (!Array.isArray(cfg.autoDetectedFiles)) {
                return false;
            }
            for (const file of cfg.autoDetectedFiles) {
                if (!file.path || typeof file.path !== 'string') {
                    return false;
                }
                if (!AUTO_DETECTED_FILE_TYPES.includes(file.type)) {
                    return false;
                }
                if (typeof file.enabled !== 'boolean') {
                    return false;
                }
            }
        }

        if (cfg.customFiles) {
            if (!Array.isArray(cfg.customFiles)) {
                return false;
            }
            for (const file of cfg.customFiles) {
                if (!file.path || typeof file.path !== 'string') {
                    return false;
                }
                if (file.type !== 'custom') {
                    return false;
                }
                if (typeof file.enabled !== 'boolean') {
                    return false;
                }
                if (!file.customParserConfig || !file.customParserConfig.regex) {
                    return false; // Regex custom obligatoire
                }
            }
        }

        // Validate legacy logFiles array (for backward compatibility)
        if (cfg.logFiles) {
            if (!Array.isArray(cfg.logFiles)) {
                return false;
            }
            for (const logFile of cfg.logFiles) {
                if (!logFile.path || typeof logFile.path !== 'string') {
                    return false;
                }
                if (![...SYSTEM_BASE_FILE_TYPES, 'custom'].includes(logFile.type)) {
                    return false;
                }
                if (typeof logFile.enabled !== 'boolean') {
                    return false;
                }
            }
        }

        // Validate other fields
        if (typeof cfg.journaldEnabled !== 'boolean') {
            return false;
        }
        if (typeof cfg.follow !== 'boolean') {
            return false;
        }
        if (typeof cfg.maxLines !== 'number' || cfg.maxLines < 0) {
            return false;
        }

        // Validate excludeFilters if present
        if (cfg.excludeFilters) {
            if (typeof cfg.excludeFilters !== 'object') {
                return false;
            }
            if (cfg.excludeFilters.files !== undefined) {
                if (!Array.isArray(cfg.excludeFilters.files)) {
                    return false;
                }
                for (const pattern of cfg.excludeFilters.files) {
                    if (typeof pattern !== 'string') {
                        return false;
                    }
                }
            }
            if (cfg.excludeFilters.directories !== undefined) {
                if (!Array.isArray(cfg.excludeFilters.directories)) {
                    return false;
                }
                for (const pattern of cfg.excludeFilters.directories) {
                    if (typeof pattern !== 'string') {
                        return false;
                    }
                }
            }
            if (cfg.excludeFilters.paths !== undefined) {
                if (!Array.isArray(cfg.excludeFilters.paths)) {
                    return false;
                }
                for (const excludePath of cfg.excludeFilters.paths) {
                    if (typeof excludePath !== 'string') {
                        return false;
                    }
                }
            }
        }

        return true;
    }

    getDefaultFilePatterns(): string[] {
        // Use OS-specific patterns if OS is detected, otherwise use defaults
        if (this.osInfo) {
            return getDefaultFilePatterns(this.osInfo.type);
        }
        // Fallback to most common patterns
        return [
            'syslog*',
            'messages*',
            'auth.log*',
            'secure*',
            'kern.log*',
            'daemon.log*',
            'mail.log*',
            'maillog*',
            'mail.err*',
            'cron*',
            '*.log'
        ];
    }

    getDefaultBasePath(): string {
        return this.getLogBasePath();
    }

    /**
     * Normalize file path to get the base log file path
     * Removes rotation numbers (.1, .2, .20240101) and compression extensions (.gz, .bz2, .xz)
     * Example: access.log.1.gz -> access.log
     */
    private normalizeLogFilePath(filePath: string): string {
        return filePath
            .replace(/\.\d+(\.(gz|bz2|xz))?$/, '') // Remove .1, .2, etc. optionally followed by compression
            .replace(/\.\d{8}(\.(gz|bz2|xz))?$/, '') // Remove .20240101, etc. optionally followed by compression
            .replace(/\.(gz|bz2|xz)$/, ''); // Remove compression extension if still present
    }

    /**
     * Check if a file is a system base file (critical system log)
     */
    private isSystemBaseFile(filePath: string, logType: string): boolean {
        const normalizedPath = this.normalizeLogFilePath(filePath);
        const baseFilename = path.basename(normalizedPath).toLowerCase();
        
        // Fichiers système critiques selon OS
        const criticalFiles = [
            'syslog', 'messages', 'auth.log', 'secure', 
            'kern.log', 'daemon.log', 'mail.log', 'maillog'
        ];
        
        return criticalFiles.some(critical => baseFilename === critical || baseFilename.startsWith(critical));
    }

    /**
     * Classify a detected file into one of the three categories
     */
    private async classifyFile(
        fileInfo: LogFileInfo,
        systemBasePaths: string[]
    ): Promise<{
        category: 'systemBase' | 'autoDetected' | 'custom';
        validated: boolean;
        parserType?: string;
    }> {
        const normalizedPath = this.normalizeLogFilePath(fileInfo.path);
        const isSystemBase = systemBasePaths.includes(normalizedPath) || 
                            this.isSystemBaseFile(fileInfo.path, fileInfo.type);

        // Si c'est un fichier système de base
        if (isSystemBase) {
            // Valider avec le parser standard
            try {
                const sampleLines = await logReaderService.readLogFile(fileInfo.path, {
                    maxLines: 10,
                    fromLine: 0,
                    encoding: 'utf8',
                    readCompressed: false
                });

                if (sampleLines.length > 0) {
                    const lines = sampleLines.map(l => l.line).filter(l => l.trim().length > 0);
                    const parsed = this.parseLogLine(lines[0] || '', fileInfo.type);
                    
                    if (parsed && parsed.message) {
                        return {
                            category: 'systemBase',
                            validated: true,
                            parserType: fileInfo.type
                        };
                    }
                }
            } catch {
                // Validation failed, but still classify as system base
            }

            return {
                category: 'systemBase',
                validated: false,
                parserType: fileInfo.type
            };
        }

        // Sinon, essayer de détecter le format automatiquement
        try {
            const sampleLines = await logReaderService.readLogFile(fileInfo.path, {
                maxLines: 50,
                fromLine: 0,
                encoding: 'utf8',
                readCompressed: false
            });

            if (sampleLines.length > 0) {
                const lines = sampleLines.map(l => l.line).filter(l => l.trim().length > 0);
                const detectedFormat = detectLogFormatFromLines(lines);

                if (detectedFormat && detectedFormat.confidence >= 70) {
                    // Format détecté avec confiance suffisante
                    const isValidated = await validateDetectedFormat(fileInfo.path, detectedFormat, 100);
                    
                    return {
                        category: 'autoDetected',
                        validated: isValidated,
                        parserType: detectedFormat.parserType
                    };
                }
            }
        } catch {
            // Detection failed
        }

        // Par défaut, nécessite regex custom
        return {
            category: 'custom',
            validated: false
        };
    }

    /**
     * Classify scanned files into three categories
     */
    async classifyScannedFiles(
        scannedFiles: LogFileInfo[]
    ): Promise<{
        systemBaseFiles: Array<{
            path: string;
            type: SystemBaseFileType;
            enabled: boolean;
            detected: boolean;
            validated: boolean;
            isSystemCritical: boolean;
        }>;
        autoDetectedFiles: Array<{
            path: string;
            type: AutoDetectedFileType;
            enabled: boolean;
            detected: boolean;
            validated: boolean;
            parserType: string;
        }>;
        customFiles: Array<{
            path: string;
            type: 'custom';
            enabled: boolean;
            customParserConfig: CustomParserConfig;
            detected: boolean;
        }>;
    }> {
        const systemBaseFiles: Array<{
            path: string;
            type: SystemBaseFileType;
            enabled: boolean;
            detected: boolean;
            validated: boolean;
            isSystemCritical: boolean;
        }> = [];

        const autoDetectedFiles: Array<{
            path: string;
            type: AutoDetectedFileType;
            enabled: boolean;
            detected: boolean;
            validated: boolean;
            parserType: string;
        }> = [];

        const customFiles: Array<{
            path: string;
            type: 'custom';
            enabled: boolean;
            customParserConfig: CustomParserConfig;
            detected: boolean;
        }> = [];

        // Obtenir les chemins des fichiers système de base
        const systemBasePaths = (this.defaultLogFiles || []).map(f => this.normalizeLogFilePath(f.path));

        // Grouper les fichiers par nom de base (pour gérer rotation/compression)
        const filesByBase: Map<string, LogFileInfo[]> = new Map();
        for (const file of scannedFiles) {
            const basePath = this.normalizeLogFilePath(file.path);
            if (!filesByBase.has(basePath)) {
                filesByBase.set(basePath, []);
            }
            filesByBase.get(basePath)!.push(file);
        }

        // Classifier chaque groupe de fichiers
        for (const [basePath, files] of filesByBase.entries()) {
            // Utiliser le premier fichier (non compressé de préférence)
            const mainFile = files.find(f => !f.path.match(/\.(gz|bz2|xz)$/)) || files[0];
            
            const classification = await this.classifyFile(mainFile, systemBasePaths);
            const isSystemCritical = this.isSystemBaseFile(mainFile.path, mainFile.type);

            if (classification.category === 'systemBase') {
                systemBaseFiles.push({
                    path: basePath,
                    type: mainFile.type as SystemBaseFileType,
                    enabled: systemBasePaths.includes(basePath), // Enable par défaut si fichier système
                    detected: true,
                    validated: classification.validated,
                    isSystemCritical
                });
            } else if (classification.category === 'autoDetected') {
                autoDetectedFiles.push({
                    path: basePath,
                    type: (classification.parserType || mainFile.type) as AutoDetectedFileType,
                    enabled: false,
                    detected: true,
                    validated: classification.validated,
                    parserType: classification.parserType || 'custom'
                });
            } else {
                // Nécessite regex custom - créer une config par défaut
                customFiles.push({
                    path: basePath,
                    type: 'custom',
                    enabled: false,
                    customParserConfig: {
                        regex: '' // Doit être défini par l'utilisateur
                    },
                    detected: true
                });
            }
        }

        return {
            systemBaseFiles,
            autoDetectedFiles,
            customFiles
        };
    }

    /**
     * Determine log type from file path
     * Auto-detection based on filename patterns
     */
    private determineLogType(filePath: string): string {
        const filename = path.basename(filePath).toLowerCase();
        
        // Remove rotation suffixes (.1, .2, .20240101, etc.) and compression (.gz) for matching
        const baseFilename = filename
            .replace(/\.\d+(\.gz|\.bz2|\.xz)?$/, '') // Remove .1, .2, etc.
            .replace(/\.\d{8}(\.gz|\.bz2|\.xz)?$/, '') // Remove .20240101, etc.
            .replace(/\.gz$/, '') // Remove .gz if still present
            .replace(/\.bz2$/, '') // Remove .bz2
            .replace(/\.xz$/, ''); // Remove .xz
        
        // fail2ban patterns (check first, before generic auth/syslog fallbacks)
        if (baseFilename.startsWith('fail2ban')) {
            return 'fail2ban';
        }

        // Nextcloud: nextcloud.log (JSON), its archives and the occ maintenance script logs
        if (baseFilename.startsWith('nextcloud')) {
            return 'nextcloud';
        }

        // Debian service logs with a dedicated parser (checked before the generic syslog-like names)
        const parentDir = path.basename(path.dirname(filePath)).toLowerCase();
        if (parentDir === 'apt' || parentDir === 'unattended-upgrades' ||
            baseFilename.startsWith('dpkg') || baseFilename.startsWith('alternatives') ||
            baseFilename.startsWith('unattended-upgrades')) {
            return 'packages';
        }
        if (/^php[\d.]*-fpm/.test(baseFilename)) {
            return 'php-fpm';
        }
        if (baseFilename.startsWith('lynis') && baseFilename.endsWith('.log')) {
            return 'lynis';
        }
        if (parentDir === 'redis' || baseFilename.startsWith('redis')) {
            return 'redis';
        }
        if (parentDir === 'mysql' || parentDir === 'mariadb' ||
            baseFilename.startsWith('mysql') || baseFilename.startsWith('mariadb')) {
            return 'mariadb';
        }
        if (parentDir === 'clamav' || baseFilename.startsWith('freshclam') ||
            baseFilename.startsWith('clamav') || baseFilename.startsWith('clamd')) {
            return 'clamav';
        }
        if (baseFilename.startsWith('cloud-init')) {
            return 'cloud-init';
        }

        // auth patterns (check first to avoid false matches)
        if (baseFilename === 'auth.log' || baseFilename === 'secure' || 
            baseFilename.startsWith('auth') || baseFilename.includes('auth.log')) {
            return 'auth';
        }
        
        // syslog patterns
        if (baseFilename === 'syslog' || baseFilename === 'messages' || 
            baseFilename.includes('syslog') || baseFilename.includes('messages')) {
            return 'syslog';
        }
        
        // kernel patterns
        if (baseFilename === 'kern.log' || baseFilename.startsWith('kern') || 
            baseFilename.includes('kernel') || baseFilename === 'klog') {
            return 'kern';
        }
        
        // daemon patterns
        if (baseFilename === 'daemon.log' || baseFilename.startsWith('daemon')) {
            return 'daemon';
        }
        
        // mail patterns
        if (baseFilename === 'mail.log' || baseFilename === 'mail.err' || 
            baseFilename === 'mail.warn' || baseFilename.startsWith('mail')) {
            return 'mail';
        }
        
        // journald patterns
        if (baseFilename.includes('journal')) {
            return 'journald';
        }
        
        // Common application logs that can be treated as syslog
        const syslogLikePatterns = [
            'cron', 'boot', 'dpkg', 'apt', 'unattended-upgrades',
            'alternatives', 'faillog', 'lastlog', 'wtmp', 'btmp',
            'user.log', 'debug', 'notice', 'info', 'warning', 'err'
        ];
        
        for (const pattern of syslogLikePatterns) {
            if (baseFilename.includes(pattern)) {
                return 'syslog';
            }
        }
        
        // Default to custom for truly unknown types
        return 'custom';
    }

    /**
     * Detect logging services and get their configured log files
     * This method automatically detects journalctl, syslog-ng, and rsyslog
     * and extracts log file paths from their configurations
     */
    async detectLoggingServicesConfig(): Promise<{
        primaryService: DetectedLoggingService | null;
        allServices: DetectedLoggingService[];
        categorizedFiles: {
            systemBaseFiles: Array<{
                path: string;
                type: SystemBaseFileType;
                enabled: boolean;
                detected: boolean;
                validated: boolean;
                isSystemCritical: boolean;
            }>;
            autoDetectedFiles: Array<{
                path: string;
                type: AutoDetectedFileType;
                enabled: boolean;
                detected: boolean;
                validated: boolean;
                parserType: string;
            }>;
        };
    }> {
        try {
            // Detect all logging services
            const allServices = await detectLoggingServices();
            const primaryService = await getPrimaryLoggingService();

            // Categorize detected log files
            const systemBaseFiles: Array<{
            path: string;
            type: SystemBaseFileType;
            enabled: boolean;
            detected: boolean;
            validated: boolean;
            isSystemCritical: boolean;
        }> = [];

            const autoDetectedFiles: Array<{
                path: string;
                type: AutoDetectedFileType;
                enabled: boolean;
                detected: boolean;
                validated: boolean;
                parserType: string;
            }> = [];

            // Process log files from all detected services
            for (const service of allServices) {
                for (const logFile of service.logFiles) {
                    // Check if file exists (with timeout to avoid hanging)
                    const hostPath = logFile.path.startsWith('/var/log') && this.HOST_ROOT_PATH && this.HOST_ROOT_PATH !== '/host'
                        ? path.join(this.HOST_ROOT_PATH, logFile.path.substring(1))
                        : logFile.path;

                    let fileExists = false;
                    try {
                        // Quick check if file exists (non-blocking)
                        await fs.access(hostPath);
                        fileExists = true;
                    } catch {
                        try {
                            await fs.access(logFile.path);
                            fileExists = true;
                        } catch {
                            // File doesn't exist, skip it (don't block)
                            continue;
                        }
                    }
                    
                    // Skip if file doesn't exist
                    if (!fileExists) {
                        continue;
                    }

                    // Determine if it's a system base file
                    const isSystemBase = this.isSystemBaseFile(logFile.path, logFile.type);
                    const logType = logFile.type === 'journald' ? 'journald' as const :
                                   logFile.type === 'auth' ? 'auth' as const :
                                   logFile.type === 'kern' ? 'kern' as const :
                                   logFile.type === 'daemon' ? 'daemon' as const :
                                   logFile.type === 'mail' ? 'mail' as const :
                                   'syslog' as const;

                    if (isSystemBase) {
                        // Add to system base files
                        const existing = systemBaseFiles.find(f => f.path === logFile.path);
                        if (!existing) {
                            systemBaseFiles.push({
                                path: logFile.path,
                                type: logType,
                                enabled: true,
                                detected: true,
                                validated: logFile.source === 'config', // Config files are considered validated
                                isSystemCritical: true
                            });
                        }
                    } else {
                        // Add to auto-detected files
                        const existing = autoDetectedFiles.find(f => f.path === logFile.path);
                        if (!existing) {
                            // Map log file type to valid autoDetectedFiles type
                            // journald -> syslog, user/cron -> custom, others stay as-is
                            let mappedType: AutoDetectedFileType;
                            if (logFile.type === 'journald') {
                                mappedType = 'syslog';
                            } else if (logFile.type === 'user' || logFile.type === 'cron') {
                                mappedType = 'custom';
                            } else if (logFile.type === 'syslog' || logFile.type === 'auth' || 
                                      logFile.type === 'kern' || logFile.type === 'daemon' || 
                                      logFile.type === 'mail' || logFile.type === 'custom') {
                                mappedType = logFile.type;
                            } else {
                                // Fallback to custom for unknown types
                                mappedType = 'custom';
                            }
                            
                            autoDetectedFiles.push({
                                path: logFile.path,
                                type: mappedType,
                                enabled: true,
                                detected: true,
                                validated: logFile.source === 'config',
                                parserType: logFile.type
                            });
                        }
                    }
                }
            }

            return {
                primaryService,
                allServices,
                categorizedFiles: {
                    systemBaseFiles,
                    autoDetectedFiles
                }
            };
        } catch (error) {
            // If detection fails, return empty result instead of throwing
            logger.warn('HostSystem', `Error in detectLoggingServicesConfig: ${error instanceof Error ? error.message : String(error)}`);
            return {
                primaryService: null,
                allServices: [],
                categorizedFiles: {
                    systemBaseFiles: [],
                    autoDetectedFiles: []
                }
            };
        }
    }
}
