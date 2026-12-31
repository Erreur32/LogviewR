/**
 * Configuration Service
 * 
 * Handles export/import of application configuration to/from .conf file
 * Synchronizes between database and external .conf file
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rememberListedTargets } from './listedFileTargets.js';
import { checkServers, mainServerPath } from './localServers.js';
import { PluginConfigRepository } from '../database/models/PluginConfig.js';
import { pluginManager } from './pluginManager.js';
import { logger } from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Configuration file path
const configFilePath = process.env.CONFIG_FILE_PATH || 
    path.join(__dirname, '..', '..', 'config', 'logviewr.conf');

function formatPluginSection(pluginId: string, dbConfig: { enabled: boolean; settings?: Record<string, unknown> } | undefined): string {
    if (!dbConfig) {
        return `[plugin.${pluginId}]\nenabled=false\n\n`;
    }

    let section = `[plugin.${pluginId}]\n`;
    section += `enabled=${dbConfig.enabled ? 'true' : 'false'}\n`;

    const settings = dbConfig.settings;
    if (settings && Object.keys(settings).length > 0) {
        for (const [key, value] of Object.entries(settings)) {
            if (value !== null && value !== undefined) {
                // Lists (servers, log files) as JSON: read back by importedValue
                const text = typeof value === 'string' ? value : JSON.stringify(value);
                const escapedValue = text.replaceAll(/[#;\\]/g, String.raw`\$&`);
                section += `${key}=${escapedValue}\n`;
            }
        }
    }
    section += '\n';
    return section;
}

/** Value of the file: a list or an object written as JSON, else the text itself */
function importedValue(text: string): unknown {
    if (!/^[[{]/.test(text)) return text;
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

/**
 * Export configuration from database to .conf file format (INI)
 */
export function exportConfigToFile(): string {
    const configs = PluginConfigRepository.findAll();
    const plugins = pluginManager.getAllPlugins();

    let content = '# LogviewR Configuration File\n';
    content += '# Generated automatically - Do not edit manually if auto-sync is enabled\n';
    content += `# Generated at: ${new Date().toISOString()}\n\n`;

    // App settings section
    content += '[app]\n';
    content += `# Application settings\n`;
    content += `timezone=${process.env.TZ || 'Europe/Paris'}\n`;
    content += `language=${process.env.LANGUAGE || 'fr'}\n`;
    content += `theme=${process.env.THEME || 'dark'}\n\n`;

    for (const plugin of plugins) {
        const pluginId = plugin.getId();
        const dbConfig = configs.find(c => c.pluginId === pluginId);
        content += formatPluginSection(pluginId, dbConfig);
    }

    return content;
}

/**
 * Parse .conf file (INI format) and return configuration object
 */
export function parseConfigFile(fileContent: string): {
    app?: Record<string, string>;
    plugins: Record<string, { enabled: boolean; settings: Record<string, string> }>;
} {
    const result: {
        app?: Record<string, string>;
        plugins: Record<string, { enabled: boolean; settings: Record<string, string> }>;
    } = {
        plugins: {}
    };
    
    let currentSection: string | null = null;
    const lines = fileContent.split('\n');
    
    for (let i = 0; i < lines.length; i++) {
        let line = lines[i].trim();
        
        // Skip empty lines and comments
        if (!line || line.startsWith('#') || line.startsWith(';')) {
            continue;
        }
        
        // Section header [section]
        if (line.startsWith('[') && line.endsWith(']')) {
            currentSection = line.slice(1, -1);
            continue;
        }
        
        // Key=value pair
        const equalIndex = line.indexOf('=');
        if (equalIndex === -1) continue;
        
        const key = line.slice(0, equalIndex).trim();
        let value = line.slice(equalIndex + 1).trim();
        
        // Unescape special characters
        value = value.replaceAll(/\\([#;\\])/g, '$1');
        
        if (!currentSection) continue;
        
        if (currentSection === 'app') {
            if (!result.app) result.app = {};
            result.app[key] = value;
        } else if (currentSection.startsWith('plugin.')) {
            const pluginId = currentSection.replace('plugin.', '');
            if (!result.plugins[pluginId]) {
                result.plugins[pluginId] = { enabled: false, settings: {} };
            }
            
            if (key === 'enabled') {
                result.plugins[pluginId].enabled = value.toLowerCase() === 'true';
            } else {
                result.plugins[pluginId].settings[key] = value;
            }
        }
    }
    
    return result;
}

/**
 * Import configuration from .conf file to database
 */
export async function importConfigFromFile(filePath?: string): Promise<{
    imported: number;
    errors: string[];
}> {
    const targetPath = filePath || configFilePath;
    const errors: string[] = [];
    let imported = 0;
    
    // Check if file exists
    if (!fs.existsSync(targetPath)) {
        throw new Error(`Configuration file not found: ${targetPath}`);
    }
    
    // Read file
    const fileContent = fs.readFileSync(targetPath, 'utf-8');
    const config = parseConfigFile(fileContent);
    
    // Import plugin configurations
    for (const [pluginId, pluginConfig] of Object.entries(config.plugins)) {
        try {
            // Check if plugin exists
            const plugin = pluginManager.getAllPlugins().find(p => p.getId() === pluginId);
            if (!plugin) {
                errors.push(`Plugin ${pluginId} not found, skipping`);
                continue;
            }
            
            // Get current config to preserve sensitive fields (password, apiKey) if not in import
            const currentConfig = PluginConfigRepository.findByPluginId(pluginId);
            const mergedSettings = { ...(currentConfig?.settings || {}) };
            
            // Merge imported settings, but preserve password/apiKey if they're hidden in import
            for (const [key, value] of Object.entries(pluginConfig.settings)) {
                // Skip if value is a comment (starts with #) or is <hidden>
                if (typeof value === 'string' && (value.startsWith('#') || value === '<hidden>' || value.includes('[object Object]'))) {
                    // Keep existing value for sensitive fields, and for the lists older exports lost
                    continue;
                }
                mergedSettings[key] = importedValue(value);
            }
            if (mergedSettings.servers !== undefined) {
                const checked = checkServers(mergedSettings.servers, mainServerPath(pluginId, mergedSettings));
                if ('servers' in checked) mergedSettings.servers = checked.servers;
                else {
                    mergedSettings.servers = currentConfig?.settings?.servers ?? [];
                    errors.push(`Servers of plugin ${pluginId} not imported: ${checked.problem}`);
                }
            }
            
            // Update or create configuration
            PluginConfigRepository.upsert({
                pluginId,
                enabled: pluginConfig.enabled,
                settings: mergedSettings
            });
            rememberListedTargets(pluginId, plugin, mergedSettings);
            
            imported++;
            
            // Reinitialize plugin if enabled
            if (pluginConfig.enabled) {
                try {
                    await pluginManager.initializePlugin(pluginId);
                } catch (error) {
                    errors.push(`Failed to initialize plugin ${pluginId}: ${error instanceof Error ? error.message : String(error)}`);
                }
            }
        } catch (error) {
            errors.push(`Failed to import plugin ${pluginId}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    
    return { imported, errors };
}

/**
 * Write configuration to .conf file
 */
export function writeConfigToFile(content: string, filePath?: string): void {
    const targetPath = filePath || configFilePath;
    
    // Ensure directory exists
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    
    // Write file
    fs.writeFileSync(targetPath, content, 'utf-8');
}

/**
 * Check if config file exists
 */
export function configFileExists(filePath?: string): boolean {
    const targetPath = filePath || configFilePath;
    return fs.existsSync(targetPath);
}

/**
 * Get config file path
 */
export function getConfigFilePath(): string {
    return configFilePath;
}

/**
 * Synchronize configuration: if .conf file exists, import it; otherwise export to file
 * 
 * Import mode: 'auto' (default) - import if file exists, 'import' - force import, 'export' - force export only
 */
export async function synchronizeConfig(mode: 'auto' | 'import' | 'export' = 'auto'): Promise<void> {
    const fileExists = configFileExists();
    
    if (mode === 'export' || (!fileExists && mode === 'auto')) {
        // Export mode: always export DB to file
        logger.debug('ConfigService', 'Exporting current configuration to file...');
        try {
            const content = exportConfigToFile();
            writeConfigToFile(content);
            logger.debug('ConfigService', `Configuration exported to: ${configFilePath}`);
        } catch (error) {
            logger.error('ConfigService', `Failed to export configuration: ${error instanceof Error ? error.message : String(error)}`);
        }
        return;
    }

    if (mode === 'import' || (fileExists && mode === 'auto')) {
        // Import mode: import file to DB
        // Only import if DB is empty (first startup) or if explicitly requested
        const existingConfigs = PluginConfigRepository.findAll();
        const hasExistingConfigs = existingConfigs.length > 0 && existingConfigs.some(c => c.settings && Object.keys(c.settings).length > 0);

        if (hasExistingConfigs && mode === 'auto') {
            // DB has configs, don't overwrite - export DB to file instead
            logger.debug('ConfigService', 'Database has existing configurations, exporting to file...');
            try {
                const content = exportConfigToFile();
                writeConfigToFile(content);
                logger.debug('ConfigService', `Configuration exported to: ${configFilePath}`);
            } catch (error) {
                logger.error('ConfigService', `Failed to export configuration: ${error instanceof Error ? error.message : String(error)}`);
            }
        } else {
            // DB is empty or import explicitly requested - import from file
            logger.debug('ConfigService', 'Configuration file found, importing...');
            try {
                const result = await importConfigFromFile();
                logger.debug('ConfigService', `Imported ${result.imported} plugin configurations`);
                if (result.errors.length > 0) {
                    logger.warn('ConfigService', `Import errors: ${result.errors.join(', ')}`);
                }
            } catch (error) {
                logger.error('ConfigService', `Failed to import configuration: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
    }
}

