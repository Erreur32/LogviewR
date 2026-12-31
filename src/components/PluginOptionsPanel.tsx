/**
 * Plugin Options Panel
 * 
 * Inline expandable panel for configuring plugins
 * Displays plugin options directly under the plugin card
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle, XCircle, RefreshCw, AlertCircle, Save, Plus, Trash2, FileText, Code, X, RotateCw, Database, Search, FolderOpen, SlidersHorizontal, Filter, ScanSearch } from 'lucide-react';
import { usePluginStore } from '../stores/pluginStore';
import { api } from '../api/client';
import { usePathAccess } from '../hooks/usePathAccess';
import { PathAccessBadge } from './log-viewer/PathAccessBadge';
import { useNotificationStore } from '../stores/notificationStore';
import { Switch, NumberField, SettingRow, SettingBlock, SettingsCard, SaveStatus as SaveStatusBadge, MasterBar, FIELD_CLASS, type SaveState } from './settings/SettingsUi';
import { FoldableCard, SubFold, SMALL_BUTTON } from './plugins/PluginPanelUi';
import { sameFolder, ServersCard } from './plugins/ServersCard';
import { useMachinesStore, type LocalServer } from '../stores/machinesStore';

/** A log file found under the base path, with the regex used to parse it */
interface DetectedFile {
    path: string;
    type: string;
    size: number;
    modified: string;
    regex: string;
    isCustom: boolean;
    isDefaultOverride: boolean;
    defaultRegex: string;
}

// Rows of the log file lists
const FILE_ROW_CLASS = 'flex items-center gap-2 px-2.5 py-1.5 rounded-lg border lv-border lv-inset';
const CHECKBOX_CLASS = 'w-3.5 h-3.5 shrink-0 rounded accent-cyan-500 disabled:cursor-not-allowed';
const TYPE_CHIP_CLASS = 'text-[11px] text-gray-400 px-1.5 py-0.5 bg-gray-800 rounded flex-shrink-0';

interface PluginOptionsPanelProps {
    pluginId: string;
    onClose?: () => void;
}

export const PluginOptionsPanel: React.FC<PluginOptionsPanelProps> = ({ pluginId, onClose }) => {
    const { t } = useTranslation();
    const { plugins, updatePluginConfig, testPluginConnection, fetchPlugins } = usePluginStore();
    const addAction = useNotificationStore(s => s.addAction);
    const [isTesting, setIsTesting] = useState(false);
    const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
    const [testToast, setTestToast] = useState<{ message: string; ok: boolean } | null>(null);
    
    // Inline notification state (position-based)
    const [inlineNotification, setInlineNotification] = useState<{
        id: string;
        message: string;
        position?: { top: number; left: number };
    } | null>(null);
    
    // Web servers of this machine, after the one of the logs folder
    const [extraServers, setExtraServers] = useState<LocalServer[]>([]);

    // Host system log files management
    const [logFiles, setLogFiles] = useState<Array<{ path: string; type: string; enabled: boolean }>>([]);
    const [defaultLogFiles, setDefaultLogFiles] = useState<Array<{ path: string; type: string; enabled: boolean }>>([]);
    const [rsyslogFiles, setRsyslogFiles] = useState<Array<{ path: string; type: string; enabled: boolean }>>([]);
    const [isLoadingLogFiles, setIsLoadingLogFiles] = useState(false);
    const [newLogFile, setNewLogFile] = useState({ path: '', type: 'access' });
    
    // Custom regex management
    const [customRegexes, setCustomRegexes] = useState<Array<{ filePath: string; logType: string; regex: string; updatedAt?: string }>>([]);
    const [isLoadingRegexes, setIsLoadingRegexes] = useState(false);
    
    // Detected files with regex info
    const [detectedFiles, setDetectedFiles] = useState<Array<{
        path: string;
        type: string;
        size: number;
        modified: string;
        regex: string;
        isCustom: boolean;
        isDefaultOverride: boolean;
        defaultRegex: string;
    }>>([]);
    const [isLoadingDetectedFiles, setIsLoadingDetectedFiles] = useState(false);
    const [editingRegex, setEditingRegex] = useState<{ filePath: string; regex: string } | null>(null);
    
    // System detected files (from logging services detection)
    const [systemDetectedFiles, setSystemDetectedFiles] = useState<Array<{
        path: string;
        type: string;
        enabled: boolean;
        detected: boolean;
        validated: boolean;
        isSystemCritical?: boolean;
    }>>([]);

    // Exclusion filters state
    const [excludeFilters, setExcludeFilters] = useState<{
        files?: string[];
        directories?: string[];
        paths?: string[];
    }>({
        files: [],
        directories: [],
        paths: []
    });

    // Log rotation info state
    const [logRotationInfo, setLogRotationInfo] = useState<{
        rotationSystem: string;
        active: boolean;
        configPath?: string;
        configFiles?: string[];
        configuredLogFiles: Array<{ path: string; type: string; rotationPattern?: string; keepDays?: number; compress?: boolean }>;
        commonLogFiles?: Array<{ path: string; type: string; osTypes: string[] }>;
    } | null>(null);
    
    // Sub-sections start unfolded: opening a top-level section shows them all
    // Collapsible state for rotation files
    const [isRotationFilesExpanded, setIsRotationFilesExpanded] = useState(true);
    
    // Collapsible states for detected files categories (host-system)
    const [isSystemFilesExpanded, setIsSystemFilesExpanded] = useState(true);
    const [isRotationDetectedFilesExpanded, setIsRotationDetectedFilesExpanded] = useState(true);
    const [isSupplementaryFilesExpanded, setIsSupplementaryFilesExpanded] = useState(true);
    
    // Collapsible states for log files sections (host-system)
    const [isDefaultLogFilesExpanded, setIsDefaultLogFilesExpanded] = useState(true);
    const [isManualLogFilesExpanded, setIsManualLogFilesExpanded] = useState(true);
    
    // Collapsible state for exclusion filters section
    const [isExclusionFiltersExpanded, setIsExclusionFiltersExpanded] = useState(false);
    
    // Collapsible states for log rotation and log files sections
    const [isLogRotationExpanded, setIsLogRotationExpanded] = useState(false);
    const [isLogFilesExpanded, setIsLogFilesExpanded] = useState(false);
    
    // Collapsible state for detected files with regex section (closed by default, scanned when opened)
    const [isDetectedFilesExpanded, setIsDetectedFilesExpanded] = useState(false);

    // NPM domain source auto-detect: database.sqlite, or nginx/proxy_host/*.conf (NPM on MySQL/MariaDB)
    const [npmDbDetect, setNpmDbDetect] = useState<{ found: boolean; source?: 'sqlite' | 'conf' | 'none'; path?: string } | null>(null);
    const [npmDbDetecting, setNpmDbDetecting] = useState(false);

    // NPM full-layout auto-discover (from NPM root path)
    const [npmRootInput, setNpmRootInput] = useState('');
    const [npmLayoutDetect, setNpmLayoutDetect] = useState<{
        found: boolean;
        dataPath?: string;
        logsPath?: string;
        dbPath?: string;
        confPath?: string;
        logsFound?: boolean;
        dbFound?: boolean;
        confFound?: boolean;
        networkError?: boolean;
    } | null>(null);
    const [npmLayoutDetecting, setNpmLayoutDetecting] = useState(false);

    const plugin = plugins.find(p => p.id === pluginId);

    // Determine if this is a log source plugin
    const isLogSourcePlugin = pluginId === 'host-system' || pluginId === 'nginx' || pluginId === 'apache' || pluginId === 'npm';
    const isWebPlugin = pluginId === 'nginx' || pluginId === 'apache' || pluginId === 'npm';

    // Get default values for log source plugins
    const getDefaultValues = () => {
        if (!isLogSourcePlugin) return {};
        
        switch (pluginId) {
            case 'host-system':
                return {
                    basePath: '/var/log',
                    accessLogPattern: '',
                    errorLogPattern: '',
                    maxLines: 0, // 0 = no limit
                    readCompressed: false
                };
            case 'nginx':
                return {
                    basePath: '/var/log/nginx',
                    accessLogPattern: 'access*.log',
                    errorLogPattern: 'error*.log',
                    maxLines: 0,
                    readCompressed: false,
                    excludedIps: ''
                };
            case 'apache':
                return {
                    basePath: '/var/log/apache2',
                    accessLogPattern: 'access*.log',
                    errorLogPattern: 'error*.log',
                    maxLines: 0,
                    readCompressed: false,
                    excludedIps: ''
                };
            case 'npm':
                return {
                    basePath: '/data/logs',
                    accessLogPattern: 'proxy-host-*.log',
                    errorLogPattern: '',
                    maxLines: 0,
                    readCompressed: false,
                    excludedIps: ''
                };
            default:
                return {};
        }
    };

    // Form state based on plugin type
    const [formData, setFormData] = useState<Record<string, string | number | boolean>>({
        basePath: '',
        accessLogPattern: '',
        errorLogPattern: '',
        maxLines: 0,
        readCompressed: false,
        excludedIps: ''
    });
    // Can LogviewR open the logs folder and the configured files? Warn in place instead of hiding them.
    // host-system default files are checked too, to grey out the ones missing on this host.
    const enabledLogFilePaths = logFiles.filter(f => f.enabled).map(f => f.path);
    const pathAccess = usePathAccess(
        pluginId,
        isLogSourcePlugin ? [...new Set([...enabledLogFilePaths, ...defaultLogFiles.map(f => f.path)])] : [],
        isLogSourcePlugin && formData.basePath ? [String(formData.basePath).trim(), ...extraServers.map(server => server.path)] : [],
        isLogSourcePlugin
    );

    // Initialize form with plugin settings or defaults, once per plugin: afterwards the form is
    // the source of truth, so the store refresh after an auto-save never overwrites what is being typed
    const initializedForRef = useRef<string | null>(null);
    useEffect(() => {
        if (!plugin || initializedForRef.current === pluginId) return;
        initializedForRef.current = pluginId;
        savedBasePathRef.current = String(plugin.settings?.basePath ?? '');
        setExtraServers(Array.isArray(plugin.settings?.servers) ? plugin.settings.servers as LocalServer[] : []);
        if (plugin.settings) {
            if (isLogSourcePlugin) {
                const defaults = getDefaultValues();
                const excludedIpsRaw = plugin.settings.excludedIps;
                const excludedIpsStr = Array.isArray(excludedIpsRaw)
                    ? (excludedIpsRaw as string[]).join('\n')
                    : (typeof excludedIpsRaw === 'string' ? excludedIpsRaw : (defaults as any).excludedIps ?? '');
                setFormData({
                    basePath: (plugin.settings.basePath as string) || defaults.basePath || '',
                    accessLogPattern: (plugin.settings.accessLogPattern as string) || defaults.accessLogPattern || '',
                    errorLogPattern: (plugin.settings.errorLogPattern as string) || defaults.errorLogPattern || '',
                    maxLines: (plugin.settings.maxLines as number) ?? defaults.maxLines ?? 0,
                    readCompressed: (plugin.settings.readCompressed as boolean) ?? (defaults.readCompressed ?? false),
                    excludedIps: excludedIpsStr,
                    ...(isWebPlugin && { serverName: String(plugin.settings.serverName ?? '') })
                });
                
                // Initialize exclude filters
                const filters = (plugin.settings as any).excludeFilters;
                if (filters && typeof filters === 'object') {
                    setExcludeFilters({
                        files: Array.isArray(filters.files) ? filters.files : [],
                        directories: Array.isArray(filters.directories) ? filters.directories : [],
                        paths: Array.isArray(filters.paths) ? filters.paths : []
                    });
                } else {
                    setExcludeFilters({ files: [], directories: [], paths: [] });
                }
            }
        } else if (plugin && isLogSourcePlugin) {
            const defaults = getDefaultValues();
            setFormData({
                basePath: defaults.basePath || '',
                accessLogPattern: defaults.accessLogPattern || '',
                errorLogPattern: defaults.errorLogPattern || '',
                maxLines: defaults.maxLines ?? 0,
                readCompressed: defaults.readCompressed ?? false,
                excludedIps: (defaults as any).excludedIps ?? ''
            });
        }
    }, [plugin, isLogSourcePlugin, pluginId]);

    // Top-level sections start folded when the plugin changes
    useEffect(() => {
        setIsDetectedFilesExpanded(false);
    }, [pluginId]);

    // Create a stable key from logFiles to detect changes
    const logFilesKey = useMemo(() => {
        if (!plugin?.settings?.logFiles || !Array.isArray(plugin.settings.logFiles)) {
            return '';
        }
        return JSON.stringify(plugin.settings.logFiles);
    }, [plugin?.settings?.logFiles]);

    // Load log files from plugin settings (DB) - don't scan automatically
    useEffect(() => {
        if (pluginId === 'host-system') {
            // Load from plugin settings (DB) instead of scanning
            if (plugin?.settings?.logFiles && Array.isArray(plugin.settings.logFiles)) {
                const dbFiles = plugin.settings.logFiles as Array<{ path: string; type: string; enabled: boolean }>;
                setLogFiles(dbFiles);
                // Also set rsyslogFiles for display
                setRsyslogFiles(dbFiles.map(f => ({ ...f, enabled: false })));
            } else {
                // Clear log files if no files in settings
                setLogFiles([]);
                setRsyslogFiles([]);
            }
            // Load default files for display (OS-specific, no scan)
            const loadDefaultFiles = async () => {
                try {
                    const defaultResponse = await api.get<{ logFiles: Array<{ path: string; type: string; enabled: boolean }> }>('/api/log-viewer/default-log-files');
                    if (defaultResponse.success && defaultResponse.result) {
                        setDefaultLogFiles(defaultResponse.result.logFiles);
                    }
                } catch (error) {
                    console.warn('Failed to load default log files:', error);
                }
            };
            loadDefaultFiles();
            setNewLogFile({ path: '', type: 'custom' });
            
            // Only scan if no files in DB (first time setup)
            if (!plugin?.settings?.logFiles || (Array.isArray(plugin.settings.logFiles) && plugin.settings.logFiles.length === 0)) {
                // First time: scan automatically
                loadLogFiles(true).catch(err => {
                    console.warn('Failed to scan logging services on first load:', err);
                });
            } else {
                // Load rotation info even if files are in DB
                const loadRotationInfo = async () => {
                    try {
                        const rotationResponse = await api.get<{
                            rotationSystem: string;
                            active: boolean;
                            configPath?: string;
                            configFiles?: string[];
                            configuredLogFiles: Array<{ path: string; type: string; rotationPattern?: string; keepDays?: number; compress?: boolean }>;
                            commonLogFiles: Array<{ path: string; type: string; osTypes: string[] }>;
                        }>('/api/log-viewer/log-rotation-info');
                        if (rotationResponse.success && rotationResponse.result) {
                            setLogRotationInfo(rotationResponse.result);
                        }
                    } catch (rotationError) {
                        console.warn('Failed to load log rotation info:', rotationError);
                    }
                };
                loadRotationInfo();
            }
        } else if (pluginId === 'apache' || pluginId === 'nginx' || pluginId === 'npm') {
            // Load custom log files from plugin settings
            if (plugin?.settings?.logFiles) {
                setLogFiles(plugin.settings.logFiles as Array<{ path: string; type: string; enabled: boolean }>);
            } else {
                setLogFiles([]);
            }
            setNewLogFile({ path: '', type: 'access' });
        }
    }, [pluginId, plugin, logFilesKey]);

    // Load custom regexes for log source plugins
    // Detected files are scanned when their section is opened (toggleDetectedFiles), not on mount
    useEffect(() => {
        if (isLogSourcePlugin && plugin) {
            loadCustomRegexes();
        }
    }, [pluginId, isLogSourcePlugin, plugin]);
    
    const loadDetectedFiles = async (quick: boolean = false) => {
        if (!isLogSourcePlugin || !formData.basePath) return;
        
        setIsLoadingDetectedFiles(true);
        try {
            const quickParam = quick ? '&quick=true' : '';
            const response = await api.get<{
                files: Array<{
                    path: string;
                    type: string;
                    size: number;
                    modified: string;
                    regex: string;
                    isCustom: boolean;
                    isDefaultOverride: boolean;
                    defaultRegex: string;
                }>;
            }>(`/api/log-viewer/plugins/${pluginId}/detected-files?basePath=${encodeURIComponent(String(formData.basePath))}${quickParam}`);
            
            if (response.success && response.result) {
                setDetectedFiles(response.result.files);
                setIsLoadingDetectedFiles(false);
                
                // If quick mode, load complete data in background
                if (quick) {
                    loadDetectedFiles(false).catch(err => {
                        console.warn('Failed to load complete detected files:', err);
                    });
                }
            }
        } catch (error) {
            console.error('Failed to load detected files:', error);
            setDetectedFiles([]);
            setIsLoadingDetectedFiles(false);
        }
    };

    /** One configured log file: enable box, path, access warning, type, delete button */
    const renderConfiguredFileRow = (file: { path: string; type: string; enabled: boolean }, idx: number) => (
        <div key={idx} className={FILE_ROW_CLASS}>
            <input
                type="checkbox"
                aria-label={file.path}
                checked={file.enabled}
                onChange={(e) => toggleLogFile(file.path, e.currentTarget.closest('div'))}
                className={CHECKBOX_CLASS}
            />
            <span className={`flex-1 font-mono text-xs ${file.enabled ? 'text-gray-200' : 'text-gray-500'} truncate`}>{file.path}</span>
            <PathAccessBadge status={pathAccess.files[file.path]} short />
            <span className={TYPE_CHIP_CLASS}>{file.type}</span>
            <button
                type="button"
                onClick={(e) => removeLogFile(file.path, e.currentTarget.closest('div'))}
                className="p-1 rounded-md bg-red-500/10 hover:bg-red-500/20 text-red-400 transition-colors flex-shrink-0"
            >
                <Trash2 size={12} />
            </button>
        </div>
    );

    // host-system: configured files that are not in the OS default list (added by hand)
    const manualLogFiles = useMemo(() => {
        const defaults = new Set(defaultLogFiles.map(f => f.path));
        return logFiles.filter(f => !defaults.has(f.path));
    }, [logFiles, defaultLogFiles]);

    // Opening a top-level section unfolds all its sub-sections
    const toggleLogFiles = () => {
        if (!isLogFilesExpanded) {
            setIsDefaultLogFilesExpanded(true);
            setIsManualLogFilesExpanded(true);
        }
        setIsLogFilesExpanded(!isLogFilesExpanded);
    };
    const toggleLogRotation = () => {
        if (!isLogRotationExpanded) setIsRotationFilesExpanded(true);
        setIsLogRotationExpanded(!isLogRotationExpanded);
    };
    // Opening "Detected files with regex" also refreshes the list
    const toggleDetectedFiles = () => {
        if (!isDetectedFilesExpanded) {
            setIsSystemFilesExpanded(true);
            setIsRotationDetectedFilesExpanded(true);
            setIsSupplementaryFilesExpanded(true);
            void loadDetectedFiles();
        }
        setIsDetectedFilesExpanded(!isDetectedFilesExpanded);
    };

    const loadLogFiles = async (forceScan: boolean = false) => {
        setIsLoadingLogFiles(true);
        try {
            // Load default log files (OS-specific) - fast, no scan
            let defaultFiles: Array<{ path: string; type: string; enabled: boolean }> = [];
        try {
            const defaultResponse = await api.get<{ logFiles: Array<{ path: string; type: string; enabled: boolean }> }>('/api/log-viewer/default-log-files');
            if (defaultResponse.success && defaultResponse.result) {
                    defaultFiles = defaultResponse.result.logFiles;
                    setDefaultLogFiles(defaultFiles);
                }
            } catch (error) {
                console.warn('Failed to load default log files:', error);
                // Continue even if default files fail
            }

            // Only scan if forceScan is true (user clicked "Actualiser") or if no files in DB
            const hasFilesInDb = plugin?.settings?.logFiles && Array.isArray(plugin.settings.logFiles) && plugin.settings.logFiles.length > 0;
            
            if (forceScan || !hasFilesInDb) {
                // Try to detect logging services (journalctl, syslog-ng, rsyslog) and get configured files
                let detectedFiles: Array<{ path: string; type: string; enabled: boolean }> = [];
                try {
                    const detectResponse = await api.get<{
                        primaryService: { type: string; active: boolean; logFilesCount: number } | null;
                        allServices: Array<{ type: string; active: boolean; logFilesCount: number }>;
                        categorizedFiles: {
                            systemBaseFiles: Array<{ path: string; type: string; enabled: boolean; detected: boolean; validated: boolean; isSystemCritical?: boolean }>;
                            autoDetectedFiles: Array<{ path: string; type: string; enabled: boolean; detected: boolean; validated: boolean; parserType: string }>;
                        };
                        logRotation?: {
                            rotationSystem: string;
                            active: boolean;
                            configPath?: string;
                            configFiles?: string[];
                            configuredLogFiles: Array<{ path: string; type: string; rotationPattern?: string; keepDays?: number; compress?: boolean }>;
                            commonLogFiles?: Array<{ path: string; type: string; osTypes: string[] }>;
                        };
                    }>('/api/log-viewer/detect-logging-services');
                    
                    if (detectResponse.success && detectResponse.result) {
                        // Combine systemBaseFiles and autoDetectedFiles
                        const allDetected = [
                            ...(detectResponse.result.categorizedFiles.systemBaseFiles || []),
                            ...(detectResponse.result.categorizedFiles.autoDetectedFiles || [])
                        ];
                        detectedFiles = allDetected.map(f => ({ path: f.path, type: f.type, enabled: false }));
                        setRsyslogFiles(detectedFiles);
                        
                        // Store system detected files for categorization
                        setSystemDetectedFiles([
                            ...(detectResponse.result.categorizedFiles.systemBaseFiles || []),
                            ...(detectResponse.result.categorizedFiles.autoDetectedFiles || [])
                        ]);
                        
                        // Set log rotation info if available
                        if (detectResponse.result.logRotation) {
                            setLogRotationInfo({
                                ...detectResponse.result.logRotation,
                                commonLogFiles: detectResponse.result.logRotation.commonLogFiles || []
                            });
                        } else {
                            // Try to load rotation info separately
                            try {
                                const rotationResponse = await api.get<{
                                    rotationSystem: string;
                                    active: boolean;
                                    configPath?: string;
                                    configFiles?: string[];
                                    configuredLogFiles: Array<{ path: string; type: string; rotationPattern?: string; keepDays?: number; compress?: boolean }>;
                                    commonLogFiles: Array<{ path: string; type: string; osTypes: string[] }>;
                                }>('/api/log-viewer/log-rotation-info');
                                if (rotationResponse.success && rotationResponse.result) {
                                    setLogRotationInfo(rotationResponse.result);
                                }
                            } catch (rotationError) {
                                console.warn('Failed to load log rotation info:', rotationError);
                            }
                        }
                        
                        // If no files in DB, save detected files to DB
                        if (!hasFilesInDb && detectedFiles.length > 0) {
                            // Save to plugin config
                            try {
                                const settings = { ...plugin?.settings, logFiles: detectedFiles.map(f => ({ ...f, enabled: true })) };
                                await updatePluginConfig(pluginId, {
                                    enabled: plugin?.enabled ?? false,
                                    settings
                                });
                                await fetchPlugins();
                            } catch (saveError) {
                                console.warn('Failed to save detected files to DB:', saveError);
                            }
                        }
                    }
                } catch (error) {
                    console.warn('Failed to detect logging services, trying legacy rsyslog endpoint:', error);
                    // Fallback to legacy rsyslog endpoint
                    try {
            const rsyslogResponse = await api.get<{ logFiles: Array<{ path: string; type: string; enabled: boolean }> }>('/api/log-viewer/rsyslog-files');
            if (rsyslogResponse.success && rsyslogResponse.result) {
                            detectedFiles = rsyslogResponse.result.logFiles.map(f => ({ ...f, enabled: false }));
                            setRsyslogFiles(detectedFiles);
                            
                            // If no files in DB, save detected files to DB
                            if (!hasFilesInDb && detectedFiles.length > 0) {
                                try {
                                    const settings = { ...plugin?.settings, logFiles: detectedFiles.map(f => ({ ...f, enabled: true })) };
                                    await updatePluginConfig(pluginId, {
                                        enabled: plugin?.enabled ?? false,
                                        settings
                                    });
                                    await fetchPlugins();
                                } catch (saveError) {
                                    console.warn('Failed to save detected files to DB:', saveError);
                                }
                            }
                        }
                    } catch (rsyslogError) {
                        console.warn('Failed to load rsyslog files:', rsyslogError);
                        // Continue even if rsyslog detection fails
                    }
                }
            } else {
                // Load from DB (already loaded in useEffect, but ensure rsyslogFiles is set)
                if (plugin?.settings?.logFiles) {
                    setRsyslogFiles((plugin.settings.logFiles as Array<{ path: string; type: string; enabled: boolean }>).map(f => ({ ...f, enabled: false })));
            }
            }

            // Set log files from plugin settings or use defaults
            if (plugin?.settings?.logFiles) {
                setLogFiles(plugin.settings.logFiles as Array<{ path: string; type: string; enabled: boolean }>);
            } else {
                // Use default files if available, otherwise empty array
                setLogFiles(defaultFiles.length > 0 ? defaultFiles : []);
            }
        } catch (error) {
            console.error('Failed to load log files:', error);
            // Ensure we still set empty arrays to show something
            setDefaultLogFiles([]);
            setRsyslogFiles([]);
            setLogFiles(plugin?.settings?.logFiles as Array<{ path: string; type: string; enabled: boolean }> || []);
        } finally {
            setIsLoadingLogFiles(false);
        }
    };

    const loadCustomRegexes = async () => {
        setIsLoadingRegexes(true);
        try {
            if (plugin?.settings) {
                const customRegex = (plugin.settings as any).customRegex;
                if (customRegex && typeof customRegex === 'object') {
                    const regexList = Object.entries(customRegex).map(([filePath, config]: [string, any]) => ({
                        filePath,
                        logType: config.logType || 'custom',
                        regex: config.regex || '',
                        updatedAt: config.updatedAt
                    }));
                    setCustomRegexes(regexList);
                } else {
                    setCustomRegexes([]);
                }
            } else {
                setCustomRegexes([]);
            }
        } catch (error) {
            console.error('Failed to load custom regexes:', error);
            setCustomRegexes([]);
        } finally {
            setIsLoadingRegexes(false);
        }
    };

    // Auto-save: every config change is persisted after a short debounce.
    // Regexes are the exception, they keep their own explicit "Sauvegarder" button.
    const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
    const autoSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    // Bumped on every scheduled save, so a save finishing during new edits doesn't report "saved"
    const editVersionRef = useRef(0);
    const savedBasePathRef = useRef<string>('');
    const saveNowRef = useRef<(() => Promise<boolean>) | null>(null);
    // Logs folder being typed: saved once the field is left, never half written
    const typedBasePathRef = useRef(false);

    // Refs hold the latest values so the debounced save never sends stale state
    const formDataRef = useRef(formData);
    const logFilesRef = useRef(logFiles);
    const excludeFiltersRef = useRef(excludeFilters);
    const extraServersRef = useRef(extraServers);
    useEffect(() => {
        formDataRef.current = formData;
        logFilesRef.current = logFiles;
        excludeFiltersRef.current = excludeFilters;
        extraServersRef.current = extraServers;
    }, [formData, logFiles, excludeFilters, extraServers]);

    // Flush a pending save when the panel closes
    useEffect(() => () => {
        if (autoSaveTimeoutRef.current || typedBasePathRef.current) void saveNowRef.current?.();
    }, []);

    const scheduleSave = (delay = 500) => {
        if (autoSaveTimeoutRef.current) clearTimeout(autoSaveTimeoutRef.current);
        editVersionRef.current += 1;
        setSaveStatus('pending');
        autoSaveTimeoutRef.current = setTimeout(() => { void saveNowRef.current?.(); }, delay);
    };

    // NPM domain source detection (database.sqlite first, then nginx/proxy_host)
    const detectNpmDb = async (basePath?: string) => {
        const bp = (basePath ?? String(formData.basePath ?? '')).trim();
        if (!bp) return;
        setNpmDbDetecting(true);
        setNpmDbDetect(null);
        try {
            const res = await fetch('/api/plugins/npm/detect-db', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ basePath: bp }),
            });
            const data = await res.json();
            setNpmDbDetect(data.result ?? null);
        } catch { setNpmDbDetect({ found: false }); }
        finally { setNpmDbDetecting(false); }
    };

    /** Why the NPM folder could not be filled in */
    const npmLayoutProblem = (layout: NonNullable<typeof npmLayoutDetect>): string => {
        if (layout.networkError) return t('common.errors.network');
        return layout.logsFound || layout.dbFound || layout.confFound ? t('pluginOptions.npmPartial') : t('pluginOptions.npmNotDetected');
    };

    // NPM full-layout discovery from NPM root path
    // - Detects logs/ dir and a domain source (database.sqlite or nginx/proxy_host/)
    // - Auto-fills basePath (logs dir)
    // - Notifies the user to save
    const discoverNpmLayout = async () => {
        const root = npmRootInput.trim();
        if (!root) return;
        setNpmLayoutDetecting(true);
        setNpmLayoutDetect(null);
        try {
            const res = await fetch('/api/plugins/npm/detect-layout', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ path: root }),
            });
            const data = await res.json();
            const result = data.result ?? null;
            setNpmLayoutDetect(result);
            if (result?.found && result.logsPath) {
                // Auto-fill NPM basePath (logs dir)
                handleInputChange('basePath', result.logsPath);

                addAction(t('pluginOptions.npmDetected'), true);
            } else if (result) {
                addAction(npmLayoutProblem(result), false);
            }
        } catch {
            setNpmLayoutDetect({ found: false, networkError: true });
            addAction(t('pluginOptions.npmDetectFailed'), false);
        }
        finally { setNpmLayoutDetecting(false); }
    };

    const autoSaveExcludeFilters = (newFilters: typeof excludeFilters) => {
        excludeFiltersRef.current = newFilters;
        scheduleSave();
    };

    const addLogFile = async (file: { path: string; type: string; enabled: boolean }, elementRef?: HTMLElement | null) => {
        if (!file.path.trim()) return;
        if (logFiles.find(f => f.path === file.path)) return;
        const newLogFiles = [...logFiles, file];
        setLogFiles(newLogFiles);
        setNewLogFile({ path: '', type: 'custom' });
        
        // Show notification
        showInlineNotification(t('pluginOptions.fileAdded', { name: file.path.split('/').pop() }), elementRef);
        
        logFilesRef.current = newLogFiles;
        scheduleSave();
    };

    const removeLogFile = async (path: string, elementRef?: HTMLElement | null) => {
        const newLogFiles = logFiles.filter(f => f.path !== path);
        setLogFiles(newLogFiles);
        
        // Show notification
        showInlineNotification(t('pluginOptions.fileRemoved', { name: path.split('/').pop() }), elementRef);
        
        logFilesRef.current = newLogFiles;
        scheduleSave();
    };

    const toggleLogFile = async (path: string, elementRef?: HTMLElement | null) => {
        const file = logFiles.find(f => f.path === path);
        const newEnabled = !file?.enabled;
        const newLogFiles = logFiles.map(f => 
            f.path === path ? { ...f, enabled: newEnabled } : f
        );
        setLogFiles(newLogFiles);
        
        // Show notification
        const fileName = path.split('/').pop() || path;
        showInlineNotification(newEnabled ? t('pluginOptions.fileEnabled', { name: fileName }) : t('pluginOptions.fileDisabled', { name: fileName }), elementRef);
        
        logFilesRef.current = newLogFiles;
        scheduleSave();
    };

    const addFromDefault = (file: { path: string; type: string; enabled: boolean }, elementRef?: HTMLElement | null) => {
        addLogFile(file, elementRef);
    };

    const addFromRsyslog = (file: { path: string; type: string; enabled: boolean }, elementRef?: HTMLElement | null) => {
        addLogFile(file, elementRef);
    };

    if (!plugin) return null;

    // Helper to show inline notification near an element
    const showInlineNotification = (message: string, elementRef?: HTMLElement | null) => {
        let position: { top: number; left: number } | undefined;
        
        // The bubble is position: fixed, so viewport coordinates (no scroll offset): it stays
        // next to the control in the plugin window, which scrolls on its own.
        if (elementRef) {
            const rect = elementRef.getBoundingClientRect();
            position = { top: rect.bottom + 10, left: rect.left + rect.width / 2 };
        } else {
            position = { top: window.innerHeight / 2, left: window.innerWidth / 2 };
        }
        
        const notificationId = `notification-${Date.now()}`;
        setInlineNotification({
            id: notificationId,
            message,
            position
        });
        
        // Auto-hide after 2 seconds
        setTimeout(() => {
            setInlineNotification(prev => prev?.id === notificationId ? null : prev);
        }, 2000);
    };

    const handleInputChange = (field: string, value: string | number | boolean, elementRef?: HTMLElement | null) => {
        setFormData(prev => ({ ...prev, [field]: value }));
        setTestResult(null);
        if (field === 'readCompressed' || field === 'maxLines') {
            scheduleSave();
            const fieldLabels: Record<string, string> = {
                maxLines: t('pluginOptions.maxLinesLabel'),
                readCompressed: t('pluginOptions.readCompressedLabel')
            };
            showInlineNotification(`${fieldLabels[field]} ${t('pluginOptions.saved')}`, elementRef);
        } else {
            // Text fields: longer debounce so the save happens once typing pauses
            scheduleSave(1000);
        }
    };

    const typeBasePath = (value: string) => {
        // A save already waiting would send the folder half written
        if (autoSaveTimeoutRef.current) clearTimeout(autoSaveTimeoutRef.current);
        autoSaveTimeoutRef.current = null;
        typedBasePathRef.current = true;
        editVersionRef.current += 1;
        setSaveStatus('pending');
        setFormData(prev => ({ ...prev, basePath: value }));
        setTestResult(null);
    };

    const validateForm = (data: Record<string, string | number | boolean> = formData): { valid: boolean; error?: string } => {
        if (isLogSourcePlugin) {
            if (!data.basePath || typeof data.basePath !== 'string' || !data.basePath.trim()) {
                return { valid: false, error: t('pluginConfig.basePathRequired') };
            }

            if (isWebPlugin && extraServersRef.current.some(server => sameFolder(server.path, String(data.basePath)))) {
                return { valid: false, error: t('servers.pathUsed') };
            }

            if (pluginId === 'nginx' || pluginId === 'apache') {
                if (!data.accessLogPattern || typeof data.accessLogPattern !== 'string' || !data.accessLogPattern.trim()) {
                    return { valid: false, error: t('pluginConfig.accessPatternRequired') };
                }
                if (!data.errorLogPattern || typeof data.errorLogPattern !== 'string' || !data.errorLogPattern.trim()) {
                    return { valid: false, error: t('pluginConfig.errorPatternRequired') };
                }
            } else if (pluginId === 'npm') {
                if (!data.accessLogPattern || typeof data.accessLogPattern !== 'string' || !data.accessLogPattern.trim()) {
                    return { valid: false, error: t('pluginConfig.accessPatternRequired') };
                }
            }

            if (typeof data.maxLines !== 'number' || data.maxLines < 0) {
                return { valid: false, error: t('pluginConfig.maxLinesInvalid') };
            }
        }
        return { valid: true };
    };

    const buildSettings = (data: Record<string, string | number | boolean>): Record<string, unknown> => {
        const settings: Record<string, unknown> = { ...data };
        if (pluginId === 'nginx' || pluginId === 'apache' || pluginId === 'npm') {
            const raw = String(data.excludedIps ?? '').trim();
            settings.excludedIps = raw ? raw.split(/[\n,;]+/).map((s: string) => s.trim()).filter(Boolean) : [];
            settings.servers = extraServersRef.current;
        }
        if (isLogSourcePlugin) {
            settings.logFiles = logFilesRef.current;
            const filters = excludeFiltersRef.current;
            if (filters.files?.length || filters.directories?.length || filters.paths?.length) {
                settings.excludeFilters = filters;
            }
        }
        return settings;
    };

    // Saves the current form right away (used by the debounce timer and the manual button)
    const saveNow = async (): Promise<boolean> => {
        if (autoSaveTimeoutRef.current) {
            clearTimeout(autoSaveTimeoutRef.current);
            autoSaveTimeoutRef.current = null;
        }
        typedBasePathRef.current = false;
        const current = formDataRef.current;
        const validation = validateForm(current);
        if (!validation.valid) {
            setSaveStatus('error');
            setTestResult({ success: false, message: validation.error || t('pluginConfig.fillRequired') });
            return false;
        }

        const version = editVersionRef.current;
        setSaveStatus('saving');
        // `enabled` is omitted on purpose: the server keeps the current value
        const ok = await updatePluginConfig(pluginId, { settings: buildSettings(current) });
        if (!ok) {
            setSaveStatus('error');
            setTestResult({ success: false, message: t('pluginOptions.configSaveFailed') });
            addAction(`${pluginId}: ${t('common.errors.saveFailed')}`, false);
            return false;
        }
        if (editVersionRef.current === version) setSaveStatus('saved');

        // Reload detected files when the base path changed
        const basePath = String(current.basePath ?? '');
        if (isLogSourcePlugin && basePath && basePath !== savedBasePathRef.current) {
            savedBasePathRef.current = basePath;
            loadDetectedFiles(true);
        }
        return true;
    };
    saveNowRef.current = saveNow;

    const changeServers = async ([main, ...others]: LocalServer[]) => {
        const nameBefore = formDataRef.current.serverName ?? '';
        const serversBefore = extraServersRef.current;
        // The other fields may be typed in meanwhile: left as they are
        const apply = (serverName: string | number | boolean, servers: LocalServer[]) => {
            formDataRef.current = { ...formDataRef.current, serverName };
            extraServersRef.current = servers;
            setFormData(prev => ({ ...prev, serverName }));
            setExtraServers(servers);
        };
        editVersionRef.current += 1;
        apply(main.name, others);
        if (!await saveNow()) {
            apply(nameBefore, serversBefore); // never shown as saved
            return;
        }
        void useMachinesStore.getState().loadServices(); // menu of the footer
        if (isDetectedFilesExpanded) void loadDetectedFiles(true);
    };

    const handleSave = async () => {
        if (await saveNow()) {
            showInlineNotification(t('pluginOptions.configSaved'));
            addAction(`${pluginId}: ${t('pluginOptions.configSaved')}`, true);
        }
    };

    const handleTest = async () => {
        setIsTesting(true);
        setTestResult(null);

        const validation = validateForm();
        if (!validation.valid) {
            setTestResult({
                success: false,
                message: validation.error || t('pluginConfig.fillRequired')
            });
            setIsTesting(false);
            return;
        }

        try {
            // Build config to test from current form values (no pre-save, avoids store refresh)
            let configToTest: Record<string, any> = {};

            if (isLogSourcePlugin) {
                configToTest = {
                    basePath: String(formData.basePath || '').trim(),
                    maxLines: Number(formData.maxLines) || 0,
                    readCompressed: Boolean(formData.readCompressed)
                };

                if (pluginId === 'nginx' || pluginId === 'apache') {
                    configToTest.accessLogPattern = String(formData.accessLogPattern || '').trim();
                    configToTest.errorLogPattern = String(formData.errorLogPattern || '').trim();
                } else if (pluginId === 'npm') {
                    configToTest.accessLogPattern = String(formData.accessLogPattern || '').trim();
                } else if (pluginId === 'host-system') {
                    configToTest.journaldEnabled = Boolean(formData.journaldEnabled);
                }
            }

            const showToast = (msg: string, ok: boolean) => {
                setTestToast({ message: msg, ok });
                setTimeout(() => setTestToast(null), 5000);
            };

            const result = await testPluginConnection(pluginId, configToTest);
            if (result) {
                if (result.connected) {
                    const msg = t('pluginOptions.testOk');
                    setTestResult({ success: true, message: msg });
                    showToast(msg, true);
                    addAction(`${pluginId}: ${t('pluginOptions.connectionOk')}`, true);
                } else {
                    const msg = result.message || t('pluginOptions.testFailed');
                    setTestResult({ success: false, message: msg });
                    showToast(msg, false);
                    addAction(`${pluginId} : ${msg}`, false);
                }
            } else {
                const msg = t('pluginOptions.testImpossibleHelp');
                setTestResult({ success: false, message: msg });
                showToast(msg, false);
                addAction(`${pluginId}: ${t('pluginOptions.testImpossible')}`, false);
            }
        } catch (error) {
            const msg = error instanceof Error ? error.message : t('pluginOptions.testError');
            setTestResult({ success: false, message: msg });
            setTestToast({ message: msg, ok: false });
            setTimeout(() => setTestToast(null), 5000);
        } finally {
            setIsTesting(false);
        }
    };

    // Regex of one detected file: explicit save / reset (not auto-saved)
    const saveRegex = async (file: DetectedFile, regex: string) => {
        try {
            await api.put(`/api/log-viewer/plugins/${pluginId}/regex-config`, {
                filePath: file.path,
                regex,
                logType: file.type
            });
            setEditingRegex(null);
            await loadDetectedFiles();
            await loadCustomRegexes();
        } catch (error) {
            console.error('Failed to save regex:', error);
        }
    };
    const resetRegex = async (file: DetectedFile) => {
        try {
            await api.delete(`/api/log-viewer/plugins/${pluginId}/regex-config?filePath=${encodeURIComponent(file.path)}`);
            setEditingRegex(null);
            await loadDetectedFiles();
            await loadCustomRegexes();
        } catch (error) {
            console.error('Failed to delete regex:', error);
        }
    };

    /** One detected file with its regex (view / edit). `rotation` = host-system logrotate info. */
    const renderFileCard = (file: DetectedFile, idx: number, rotation?: { inConfig: boolean; pattern?: string }) => {
        const isEditing = editingRegex?.filePath === file.path;
        const currentRegex = isEditing ? editingRegex.regex : file.regex;
        return (
            <div key={idx} className={`p-3 rounded-lg border lv-inset ${rotation?.inConfig ? 'border-yellow-500/40' : 'lv-border'}`}>
                <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-white break-all" title={file.path}>{file.path.split('/').pop()}</span>
                            {rotation?.inConfig && (
                                <span className="text-[11px] px-1.5 py-0.5 bg-yellow-500/15 text-yellow-400 rounded border border-yellow-500/30" title={t('pluginOptions.inLogrotate')}>
                                    {t('pluginOptions.rotation')}
                                </span>
                            )}
                        </div>
                        <div className="text-xs text-gray-500 mt-0.5 flex items-center gap-2">
                            <span>{t('pluginOptions.type')}: {file.type}</span>
                            <span className="text-gray-700">•</span>
                            <span className="text-gray-400 tabular-nums">{(file.size / 1024).toFixed(1)} KB</span>
                            {rotation?.pattern && (
                                <>
                                    <span className="text-gray-700">•</span>
                                    <span className="text-blue-400">{rotation.pattern}</span>
                                </>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                        {file.isCustom && (
                            <span className="text-[11px] px-1.5 py-0.5 bg-purple-500/15 text-purple-400 rounded border border-purple-500/30">Custom</span>
                        )}
                        {file.isDefaultOverride && (
                            <span className="text-[11px] px-1.5 py-0.5 bg-orange-500/15 text-orange-400 rounded border border-orange-500/30">Override</span>
                        )}
                    </div>
                </div>

                <div className="mt-2.5">
                    <p className="text-xs font-medium text-gray-400 mb-1">
                        Regex {file.isCustom && <span className="text-purple-400">(Custom)</span>}
                    </p>
                    {isEditing ? (
                        <div className="space-y-2">
                            <textarea
                                value={currentRegex}
                                onChange={(e) => setEditingRegex({ filePath: file.path, regex: e.target.value })}
                                aria-label={`Regex ${file.path}`}
                                className={`w-full font-mono text-xs break-all ${FIELD_CLASS}`}
                                rows={3}
                            />
                            <div className="flex items-center gap-2">
                                <button type="button" onClick={() => saveRegex(file, currentRegex)} className={`${SMALL_BUTTON} !border-emerald-500/40 !text-emerald-300`}>
                                    <Save size={12} />
                                    {t('common.save')}
                                </button>
                                <button type="button" onClick={() => setEditingRegex(null)} className={SMALL_BUTTON}>
                                    {t('common.cancel')}
                                </button>
                                {(file.isCustom || file.regex !== file.defaultRegex) && (
                                    <button type="button" onClick={() => resetRegex(file)} className={`${SMALL_BUTTON} !border-red-500/40 !text-red-300`}>
                                        {t('pluginOptions.reset')}
                                    </button>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-1.5">
                            <div className="text-xs text-gray-500 font-mono break-all lv-muted px-2 py-1.5 rounded border lv-border" title={currentRegex}>
                                {currentRegex || t('pluginOptions.noRegex')}
                            </div>
                            <button type="button" onClick={() => setEditingRegex({ filePath: file.path, regex: currentRegex })} className={`${SMALL_BUTTON} !border-cyan-500/40 !text-cyan-300`}>
                                <Code size={12} />
                                {t('pluginOptions.editRegex')}
                            </button>
                        </div>
                    )}
                </div>
            </div>
        );
    };

    /** Content of "Detected files with regex": host-system files grouped in 3 categories, other plugins in one grid */
    const renderDetectedFiles = () => {
        if (isLoadingDetectedFiles) {
            return (
                <div className="py-6 text-center text-gray-500 text-xs">
                    <RefreshCw size={16} className="animate-spin mx-auto mb-2" />
                    {t('pluginOptions.scanInProgress')}
                </div>
            );
        }
        // Rotated and compressed files inherit the regex of their base file, so they are not shown
        const isRotatedOrCompressed = (filePath: string): boolean => {
            const filename = filePath.split('/').pop() || '';
            if (filename.endsWith('.gz') || filename.endsWith('.bz2') || filename.endsWith('.xz')) return true;
            return /\.\d+(\.(gz|bz2|xz))?$/.test(filename) || /\.\d{8}(\.(gz|bz2|xz))?$/.test(filename);
        };
        const baseFilesOnly = detectedFiles.filter(file => !isRotatedOrCompressed(file.path));
        const empty = <p className="py-6 text-center text-gray-500 text-xs">{t('pluginOptions.noDetectedFiles')}</p>;

        if (pluginId !== 'host-system') {
            if (baseFilesOnly.length === 0) return empty;
            const hintKey = pluginId === 'apache' ? 'pluginOptions.apacheRegexHint' : pluginId === 'npm' ? 'pluginOptions.npmRegexHint' : pluginId === 'nginx' ? 'pluginOptions.nginxRegexHint' : null;
            return (
                <div className="py-3.5 space-y-3">
                    {hintKey && <p className="text-xs text-gray-500 leading-relaxed">{t(hintKey)}</p>}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        {baseFilesOnly.map((file, idx) => renderFileCard(file, idx))}
                    </div>
                </div>
            );
        }

        // host-system: System files have priority, then Rotation, then everything else
        const normalizePath = (path: string) => path.replace(/\/$/, '').trim();
        const rotationFilePaths = logRotationInfo?.configuredLogFiles?.map(f => f.path) || [];
        const normalizedSystemPaths = systemDetectedFiles.map(f => normalizePath(f.path));
        const normalizedRotationPaths = rotationFilePaths.map(normalizePath);
        const standardSystemLogNames = [
            'syslog', 'messages', 'auth.log', 'secure', 'kern.log', 'daemon.log',
            'mail.log', 'maillog', 'user.log', 'cron.log', 'boot.log'
        ];
        const isStandardSystemLog = (filePath: string): boolean => {
            const filename = filePath.split('/').pop()?.toLowerCase() || '';
            return standardSystemLogNames.some(name => filename === name || filename.startsWith(name + '.'));
        };
        // 1. System: detected by the logging service, or a standard system log name
        const systemFiles = baseFilesOnly.filter(file => normalizedSystemPaths.includes(normalizePath(file.path)) || isStandardSystemLog(file.path));
        // 2. Rotation: in the rotation config but not a system file
        const rotationFiles = baseFilesOnly.filter(file => {
            const p = normalizePath(file.path);
            return normalizedRotationPaths.includes(p) && !normalizedSystemPaths.includes(p);
        });
        // 3. Supplementary: every other detected file (app logs, files added by hand)
        const systemPathSet = new Set(systemFiles.map(f => normalizePath(f.path)));
        const rotationPathSet = new Set(rotationFiles.map(f => normalizePath(f.path)));
        const supplementaryFiles = baseFilesOnly.filter(file => {
            const p = normalizePath(file.path);
            return !systemPathSet.has(p) && !rotationPathSet.has(p);
        });
        if (systemFiles.length === 0 && rotationFiles.length === 0 && supplementaryFiles.length === 0) return empty;

        const cardFor = (file: DetectedFile, idx: number) => renderFileCard(file, idx, {
            inConfig: rotationFilePaths.includes(file.path),
            pattern: logRotationInfo?.configuredLogFiles?.find(f => f.path === file.path)?.rotationPattern
        });
        const categories = [
            { files: systemFiles, label: `${t('pluginOptions.systemFiles')} (${systemFiles.length})`, icon: FileText, iconClass: 'text-cyan-400', open: isSystemFilesExpanded, toggle: () => setIsSystemFilesExpanded(!isSystemFilesExpanded) },
            { files: rotationFiles, label: `${t('pluginOptions.rotation')} (${rotationFiles.length})`, icon: RotateCw, iconClass: 'text-yellow-400', open: isRotationDetectedFilesExpanded, toggle: () => setIsRotationDetectedFilesExpanded(!isRotationDetectedFilesExpanded) },
            { files: supplementaryFiles, label: `${t('pluginOptions.extraFiles')} (${supplementaryFiles.length})`, icon: Plus, iconClass: 'text-green-400', open: isSupplementaryFilesExpanded, toggle: () => setIsSupplementaryFilesExpanded(!isSupplementaryFilesExpanded) }
        ];
        return (
            <>
                {categories.filter(c => c.files.length > 0).map(c => (
                    <SubFold key={c.label} label={c.label} icon={c.icon} iconClass={c.iconClass} open={c.open} onToggle={c.toggle}>
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                            {c.files.map(cardFor)}
                        </div>
                    </SubFold>
                ))}
            </>
        );
    };

    /** One exclusion pattern list (files, directories or paths), auto-saved on each change */
    const renderFilterList = (key: 'files' | 'directories' | 'paths', label: string, placeholder: string, removedMsg: string, savedMsg?: string) => (
        <SettingBlock label={label}>
            <div className="mt-2 space-y-2">
                {(excludeFilters[key] || []).map((pattern, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                        <input
                            type="text"
                            value={pattern}
                            aria-label={label}
                            onChange={(e) => {
                                const list = [...(excludeFilters[key] || [])];
                                list[idx] = e.target.value;
                                const newFilters = { ...excludeFilters, [key]: list };
                                setExcludeFilters(newFilters);
                                autoSaveExcludeFilters(newFilters);
                                if (savedMsg) showInlineNotification(savedMsg, e.currentTarget);
                            }}
                            placeholder={placeholder}
                            className={`flex-1 min-w-0 font-mono placeholder-gray-600 ${FIELD_CLASS}`}
                        />
                        <button
                            type="button"
                            aria-label={removedMsg}
                            onClick={(e) => {
                                const list = [...(excludeFilters[key] || [])];
                                list.splice(idx, 1);
                                const newFilters = { ...excludeFilters, [key]: list };
                                setExcludeFilters(newFilters);
                                autoSaveExcludeFilters(newFilters);
                                showInlineNotification(removedMsg, e.currentTarget);
                            }}
                            className="p-1.5 rounded-lg border border-red-500/30 bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-colors"
                        >
                            <Trash2 size={13} />
                        </button>
                    </div>
                ))}
                <button
                    type="button"
                    // Don't auto-save an empty pattern
                    onClick={() => setExcludeFilters({ ...excludeFilters, [key]: [...(excludeFilters[key] || []), ''] })}
                    className={SMALL_BUTTON}
                >
                    {t('pluginOptions.addButton')}
                </button>
            </div>
        </SettingBlock>
    );

    const maxLinesOn = Number(formData.maxLines ?? 0) > 0;
    const pathInputClass = `w-48 font-mono placeholder-gray-600 ${FIELD_CLASS}`;
    const saveLabels: Record<SaveState, string> = {
        saving: t('pluginConfig.autoSaving'),
        saved: t('pluginConfig.autoSaved'),
        error: t('pluginConfig.autoSaveError'),
        idle: t('pluginConfig.autoSaveHint')
    };

    return (
        <div className="space-y-5">
            {/* Top bar: plugin name, auto-save state, manual save / test, close */}
            <MasterBar
                title={`Configuration ${plugin.name}`}
                help={t('pluginConfig.subtitle')}
                right={
                    <div className="flex flex-wrap items-center justify-end gap-3">
                        <SaveStatusBadge state={saveStatus === 'pending' ? 'saving' : saveStatus} labels={saveLabels} />
                        {/* Manual save only while a change is waiting (debounce) or failed */}
                        {(saveStatus === 'pending' || saveStatus === 'error') && (
                            <button
                                type="button"
                                onClick={handleSave}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-purple-500/40 bg-purple-500/15 text-sm font-medium text-purple-200 hover:bg-purple-500/25 transition-colors"
                            >
                                <Save size={14} />
                                {t('pluginConfig.saveButton')}
                            </button>
                        )}
                        {pluginId === 'host-system' && (
                            <button
                                type="button"
                                onClick={handleTest}
                                disabled={isTesting}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-sm font-medium text-cyan-200 hover:bg-cyan-500/25 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                            >
                                <RefreshCw size={14} className={isTesting ? 'animate-spin' : ''} />
                                {isTesting ? t('pluginConfig.testRunning') : t('pluginConfig.testButton')}
                            </button>
                        )}
                        {onClose && (
                            <button
                                type="button"
                                onClick={onClose}
                                className="p-1.5 rounded-lg border border-gray-700 text-gray-400 hover:text-white hover:border-gray-600 transition-colors"
                                title={t('common.close')}
                                aria-label={t('common.close')}
                            >
                                <X size={16} />
                            </button>
                        )}
                    </div>
                }
            />

            {/* Test / validation result */}
            {testResult && (
                <p className={`flex items-center gap-2 px-1 text-xs ${testResult.success ? 'text-emerald-400' : 'text-red-400'}`} aria-live="polite">
                    {testResult.success ? <CheckCircle size={14} className="flex-shrink-0" /> : <XCircle size={14} className="flex-shrink-0" />}
                    {testResult.message}
                </p>
            )}

            {/* Form: Enter in a field runs the connection test */}
            <form onSubmit={(e) => { e.preventDefault(); void handleTest(); }} className="space-y-5">
                {isLogSourcePlugin && (
                    <>
                        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                            {/* Where the logs are */}
                            <SettingsCard icon={FolderOpen} color="bg-cyan-500/15 text-cyan-400" title={t('pluginConfig.baseConfiguration')}>
                                {/* NPM root auto-discover */}
                                {pluginId === 'npm' && (
                                    <SettingBlock
                                        label={t('pluginOptions.npmRoot')}
                                        icon={Search}
                                        help={t('pluginOptions.npmRootHelp')}
                                    >
                                        <div className="flex gap-2">
                                            <input
                                                id="npm-root-input"
                                                type="text"
                                                aria-label={t('pluginOptions.npmRoot')}
                                                value={npmRootInput}
                                                onChange={(e) => setNpmRootInput(e.target.value)}
                                                placeholder="/home/docker/nginx_proxy"
                                                className={`flex-1 min-w-0 font-mono placeholder-gray-600 ${FIELD_CLASS}`}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => discoverNpmLayout()}
                                                disabled={npmLayoutDetecting || !npmRootInput.trim()}
                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                            >
                                                {npmLayoutDetecting ? <RefreshCw size={12} className="animate-spin" /> : <Search size={12} />}
                                                {t('pluginOptions.discover')}
                                            </button>
                                        </div>
                                        {npmLayoutDetect && (
                                            <div className="mt-2 space-y-1 text-xs font-mono">
                                                <div className={`flex items-center gap-1.5 ${npmLayoutDetect.logsFound ? 'text-emerald-400' : 'text-gray-500'}`}>
                                                    {npmLayoutDetect.logsFound ? <CheckCircle size={11} /> : <XCircle size={11} />}
                                                    <span>logs :</span>
                                                    <code>{npmLayoutDetect.logsPath ?? '?'}</code>
                                                </div>
                                                <div className={`flex items-center gap-1.5 ${npmLayoutDetect.dbFound ? 'text-emerald-400' : 'text-gray-500'}`}>
                                                    {npmLayoutDetect.dbFound ? <CheckCircle size={11} /> : <XCircle size={11} />}
                                                    <span>DB :</span>
                                                    <code>{npmLayoutDetect.dbPath ?? '?'}</code>
                                                </div>
                                                {!npmLayoutDetect.dbFound && (
                                                    <div className={`flex items-center gap-1.5 ${npmLayoutDetect.confFound ? 'text-emerald-400' : 'text-gray-500'}`}>
                                                        {npmLayoutDetect.confFound ? <CheckCircle size={11} /> : <XCircle size={11} />}
                                                        <span>proxy_host :</span>
                                                        <code>{npmLayoutDetect.confPath ?? '?'}</code>
                                                        {npmLayoutDetect.confFound && <span className="font-sans text-gray-400">({t('pluginConfig.npmConfSourceHint')})</span>}
                                                    </div>
                                                )}
                                                {!npmLayoutDetect.found && (
                                                    <div className="flex items-center gap-1.5 text-amber-400 mt-1">
                                                        <AlertCircle size={11} />
                                                        <span className="font-sans">{npmLayoutProblem(npmLayoutDetect)}</span>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </SettingBlock>
                                )}

                                {/* Base path, with the access warning under its help */}
                                <SettingRow
                                    htmlFor={`base-path-${pluginId}`}
                                    label={`${t('pluginConfig.basePath')} *`}
                                    help={<>{t('pluginConfig.basePathHelp')}<span className="block mt-1"><PathAccessBadge status={pathAccess.dirs[String(formData.basePath || '').trim()]} withText /></span></>}
                                >
                                    <input
                                        id={`base-path-${pluginId}`}
                                        type="text"
                                        value={String(formData.basePath || '')}
                                        onChange={(e) => typeBasePath(e.target.value)}
                                        onBlur={() => { if (typedBasePathRef.current) void saveNow(); }}
                                        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                                        placeholder={pluginId === 'host-system' ? '/var/log' : pluginId === 'npm' ? '/data/logs' : pluginId === 'nginx' ? '/var/log/nginx' : '/var/log/apache2'}
                                        className={pathInputClass}
                                        required
                                    />
                                </SettingRow>

                                {/* NPM: domain source auto-detect (database.sqlite or nginx/proxy_host) */}
                                {pluginId === 'npm' && (
                                    <div className="py-3.5 sm:pl-5">
                                        <div className="flex items-center gap-2 flex-wrap border-l-2 lv-border pl-3">
                                            <button
                                                type="button"
                                                onClick={() => detectNpmDb()}
                                                disabled={npmDbDetecting || !String(formData.basePath ?? '').trim()}
                                                className={`${SMALL_BUTTON} !border-cyan-500/40 !text-cyan-300`}
                                            >
                                                {npmDbDetecting ? <RefreshCw size={12} className="animate-spin" /> : <Database size={12} />}
                                                {t('pluginConfig.npmDetectSource')}
                                            </button>
                                            {npmDbDetect?.found && (
                                                <span className="flex items-center gap-1 text-xs text-emerald-400">
                                                    <CheckCircle size={11} /> {npmDbDetect.source === 'conf' ? t('pluginConfig.npmSourceConf') : t('pluginConfig.npmSourceSqlite')} : <code className="font-mono text-emerald-300 break-all">{npmDbDetect.path}</code>
                                                </span>
                                            )}
                                            {npmDbDetect && !npmDbDetect.found && (
                                                <span className="flex items-center gap-1 text-xs text-amber-400">
                                                    <XCircle size={11} /> {t('pluginConfig.npmSourceNone')}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {isWebPlugin && (
                                    <SettingRow htmlFor={`access-pattern-${pluginId}`} label={`${t('pluginConfig.accessPattern')} *`} help={t('pluginConfig.accessPatternHelp')}>
                                        <input
                                            id={`access-pattern-${pluginId}`}
                                            type="text"
                                            value={String(formData.accessLogPattern || '')}
                                            onChange={(e) => handleInputChange('accessLogPattern', e.target.value, e.currentTarget)}
                                            placeholder={getDefaultValues().accessLogPattern || ''}
                                            className={pathInputClass}
                                            required
                                        />
                                    </SettingRow>
                                )}

                                {(pluginId === 'nginx' || pluginId === 'apache') && (
                                    <SettingRow htmlFor={`error-pattern-${pluginId}`} label={`${t('pluginConfig.errorPattern')} *`} help={t('pluginConfig.errorPatternHelp')}>
                                        <input
                                            id={`error-pattern-${pluginId}`}
                                            type="text"
                                            value={String(formData.errorLogPattern || '')}
                                            onChange={(e) => handleInputChange('errorLogPattern', e.target.value, e.currentTarget)}
                                            placeholder={getDefaultValues().errorLogPattern || ''}
                                            className={pathInputClass}
                                            required
                                        />
                                    </SettingRow>
                                )}
                            </SettingsCard>

                            {/* How the logs are read */}
                            <SettingsCard icon={SlidersHorizontal} color="bg-orange-500/15 text-orange-400" title={t('pluginOptions.advancedOptions')}>
                                <SettingRow label={t('pluginOptions.readCompressedLabel')} help={t('pluginOptions.readCompressedHelp')}>
                                    <span id={`read-compressed-${pluginId}`} className="inline-flex">
                                        <Switch
                                            enabled={Boolean(formData.readCompressed)}
                                            onChange={(v) => handleInputChange('readCompressed', v, document.getElementById(`read-compressed-${pluginId}`))}
                                            label={t('pluginOptions.readCompressedLabel')}
                                        />
                                    </span>
                                </SettingRow>
                                <SettingRow label={t('pluginOptions.maxLinesLabel')} help={maxLinesOn ? t('pluginOptions.maxLinesEnabled') : t('pluginOptions.maxLinesDisabled')}>
                                    <span id={`max-lines-toggle-${pluginId}`} className="inline-flex">
                                        <Switch
                                            enabled={maxLinesOn}
                                            // 10000 by default when enabled, 0 (no limit) when disabled
                                            onChange={(v) => handleInputChange('maxLines', v ? 10000 : 0, document.getElementById(`max-lines-toggle-${pluginId}`))}
                                            label={t('pluginOptions.maxLinesLabel')}
                                        />
                                    </span>
                                </SettingRow>
                                <SettingRow sub label={t('pluginConfig.maxLines')} help={maxLinesOn ? t('pluginConfig.maxLinesHelp') : t('pluginOptions.noLimit')} disabled={!maxLinesOn}>
                                    <span id={`max-lines-${pluginId}`} className="inline-flex">
                                        <NumberField
                                            label={t('pluginConfig.maxLines')}
                                            value={Number(formData.maxLines ?? 0)}
                                            min={1}
                                            max={10_000_000}
                                            unit={t('admin.general.defaultPageSection.logViewerMaxLinesUnit')}
                                            onChange={(v) => handleInputChange('maxLines', v, document.getElementById(`max-lines-${pluginId}`))}
                                            disabled={!maxLinesOn}
                                        />
                                    </span>
                                </SettingRow>

                                {isWebPlugin && (
                                    <SettingBlock label={t('pluginConfig.excludedIpsLabel')} help={t('pluginConfig.excludedIpsHelp')}>
                                        <textarea
                                            id={`excluded-ips-${pluginId}`}
                                            aria-label={t('pluginConfig.excludedIpsLabel')}
                                            rows={3}
                                            value={String(formData.excludedIps ?? '')}
                                            onChange={(e) => handleInputChange('excludedIps', e.target.value, e.currentTarget)}
                                            placeholder={t('pluginConfig.excludedIpsPlaceholder')}
                                            className={`w-full font-mono placeholder-gray-600 ${FIELD_CLASS}`}
                                        />
                                        <p className="flex items-start gap-1.5 text-xs text-cyan-300/80 mt-2">
                                            <AlertCircle size={13} className="flex-shrink-0 mt-0.5" />
                                            {t('pluginConfig.excludedIpsSeparators')}
                                        </p>
                                    </SettingBlock>
                                )}
                            </SettingsCard>
                        </div>

                        {isWebPlugin && (
                            <ServersCard
                                pluginId={pluginId}
                                pluginName={plugin.name}
                                servers={[{ name: String(formData.serverName ?? ''), path: String(formData.basePath || '').trim() }, ...extraServers]}
                                access={pathAccess.dirs}
                                onChange={(servers) => void changeServers(servers)}
                            />
                        )}

                        {/* Exclusion filters (folded on open) */}
                        <FoldableCard
                            icon={Filter}
                            color="bg-amber-500/15 text-amber-400"
                            title={t('pluginOptions.exclusionFilters')}
                            description={t('pluginOptions.exclusionFiltersHelp')}
                            open={isExclusionFiltersExpanded}
                            onToggle={() => setIsExclusionFiltersExpanded(!isExclusionFiltersExpanded)}
                        >
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6">
                                {renderFilterList('files', t('pluginOptions.excludeFiles'), '*.tmp', t('pluginOptions.filterFileRemoved'))}
                                {renderFilterList('directories', t('pluginOptions.excludeDirs'), 'node_modules', t('pluginOptions.filterDirRemoved'), t('pluginOptions.filterDirSaved'))}
                                {renderFilterList('paths', t('pluginOptions.excludePaths'), '/var/log/old', t('pluginOptions.filterPathRemoved'), t('pluginOptions.filterPathSaved'))}
                            </div>
                        </FoldableCard>

                        {/* Log files (folded on open; opening unfolds its sub-frames) */}
                        <FoldableCard
                            icon={FileText}
                            color="bg-purple-500/15 text-purple-400"
                            title={pluginId === 'host-system' ? t('pluginOptions.logFilesSystem') : t('pluginOptions.logFilesCustom')}
                            open={isLogFilesExpanded}
                            onToggle={toggleLogFiles}
                            actions={pluginId === 'host-system' && (
                                <button type="button" onClick={() => loadLogFiles(true)} className={SMALL_BUTTON} title={t('pluginOptions.refreshScanServices')}>
                                    <RefreshCw size={12} className={isLoadingLogFiles ? 'animate-spin' : ''} />
                                    {t('pluginOptions.refresh')}
                                </button>
                            )}
                        >
                            {isLoadingLogFiles && pluginId === 'host-system' ? (
                                <p className="py-6 text-center text-gray-500 text-xs">{t('pluginOptions.loading')}</p>
                            ) : (
                                <>
                                    {pluginId === 'host-system' ? (
                                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-6">
                                            {defaultLogFiles.length > 0 && (
                                                <SubFold
                                                    label={t('pluginOptions.defaultFiles', { count: defaultLogFiles.length })}
                                                    open={isDefaultLogFilesExpanded}
                                                    onToggle={() => setIsDefaultLogFilesExpanded(!isDefaultLogFilesExpanded)}
                                                >
                                                    <div className="space-y-1">
                                                        {defaultLogFiles.map((file, idx) => {
                                                            const isAdded = logFiles.find(f => f.path === file.path);
                                                            const access = pathAccess.files[file.path];
                                                            // Not on this host (journald only, service not installed): greyed out and
                                                            // labelled, never a warning. It cannot be added; if it was, it can still be unchecked.
                                                            const isMissing = access === 'missing';
                                                            return (
                                                                <div key={idx} className={`${FILE_ROW_CLASS} ${isMissing ? 'opacity-50' : ''}`}>
                                                                    <input
                                                                        type="checkbox"
                                                                        aria-label={file.path}
                                                                        disabled={isMissing && !isAdded?.enabled}
                                                                        checked={isAdded ? logFiles.find(f => f.path === file.path)?.enabled || false : false}
                                                                        onChange={(e) => isAdded ? toggleLogFile(file.path, e.currentTarget.closest('div')) : addFromDefault({ ...file, enabled: true }, e.currentTarget.closest('div'))}
                                                                        className={CHECKBOX_CLASS}
                                                                    />
                                                                    <span className={`flex-1 font-mono text-xs truncate ${isMissing ? 'text-gray-500' : 'text-gray-200'}`}>{file.path}</span>
                                                                    {isMissing ? (
                                                                        <span className="text-[10px] text-gray-500 italic flex-shrink-0">{t('pluginOptions.notOnThisSystem')}</span>
                                                                    ) : (
                                                                        <PathAccessBadge status={access} short />
                                                                    )}
                                                                    <span className={TYPE_CHIP_CLASS}>{file.type}</span>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </SubFold>
                                            )}

                                            {/* Files added by hand (not in the default list) */}
                                            <SubFold
                                                label={t('pluginOptions.manualFiles', { count: manualLogFiles.length })}
                                                open={isManualLogFilesExpanded}
                                                onToggle={() => setIsManualLogFilesExpanded(!isManualLogFilesExpanded)}
                                            >
                                                <div className="space-y-1">
                                                    {manualLogFiles.length === 0 ? (
                                                        <p className="py-2 text-center text-gray-500 text-xs">{t('pluginOptions.noManualFiles')}</p>
                                                    ) : (
                                                        manualLogFiles.map(renderConfiguredFileRow)
                                                    )}
                                                </div>
                                            </SubFold>
                                        </div>
                                    ) : (
                                        <SettingBlock label={t('pluginOptions.configuredFiles', { count: logFiles.length })}>
                                            <div className="mt-2 space-y-1">
                                                {logFiles.length === 0 ? (
                                                    <p className="py-2 text-center text-gray-500 text-xs">{t('pluginOptions.noFilesConfigured')}</p>
                                                ) : (
                                                    logFiles.map(renderConfiguredFileRow)
                                                )}
                                            </div>
                                        </SettingBlock>
                                    )}

                                    {/* Add a custom log file */}
                                    <SettingBlock label={t('pluginOptions.addCustomFile')} icon={Plus}>
                                        <div className="mt-2 flex flex-wrap gap-2">
                                            <input
                                                type="text"
                                                aria-label={t('pluginOptions.addCustomFile')}
                                                value={newLogFile.path}
                                                onChange={(e) => setNewLogFile({ ...newLogFile, path: e.target.value })}
                                                placeholder={pluginId === 'apache' ? '/var/log/apache2/custom.log' : pluginId === 'nginx' ? '/var/log/nginx/custom.log' : pluginId === 'npm' ? '/data/logs/custom.log' : '/var/log/custom.log'}
                                                className={`flex-1 min-w-[12rem] font-mono placeholder-gray-600 ${FIELD_CLASS}`}
                                            />
                                            <select
                                                value={newLogFile.type}
                                                aria-label={t('pluginOptions.type')}
                                                onChange={(e) => setNewLogFile({ ...newLogFile, type: e.target.value })}
                                                className={`w-32 ${FIELD_CLASS}`}
                                            >
                                                {pluginId === 'host-system' ? (
                                                    <>
                                                        <option value="syslog">Syslog</option>
                                                        <option value="auth">Auth</option>
                                                        <option value="kern">Kernel</option>
                                                        <option value="daemon">Daemon</option>
                                                        <option value="mail">Mail</option>
                                                        <option value="custom">Custom</option>
                                                    </>
                                                ) : (
                                                    <>
                                                        <option value="access">Access</option>
                                                        <option value="error">Error</option>
                                                        <option value="custom">Custom</option>
                                                    </>
                                                )}
                                            </select>
                                            <button
                                                type="button"
                                                aria-label={t('pluginOptions.add')}
                                                title={t('pluginOptions.add')}
                                                onClick={(e) => addLogFile({ ...newLogFile, enabled: true }, e.currentTarget)}
                                                className="px-2.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25 transition-colors"
                                            >
                                                <Plus size={15} />
                                            </button>
                                        </div>
                                    </SettingBlock>
                                </>
                            )}
                        </FoldableCard>

                        {/* Log rotation (host-system only, folded on open) */}
                        {pluginId === 'host-system' && logRotationInfo && (
                            <FoldableCard
                                icon={RotateCw}
                                color="bg-yellow-500/15 text-yellow-400"
                                title={t('pluginOptions.logRotation')}
                                open={isLogRotationExpanded}
                                onToggle={toggleLogRotation}
                            >
                                <SettingRow label={t('pluginOptions.detectedSystem')}>
                                    <span className={`text-xs px-2 py-1 rounded border ${logRotationInfo.active ? 'bg-green-500/15 text-green-400 border-green-500/30' : 'bg-gray-800 text-gray-400 border-gray-700'}`}>
                                        {logRotationInfo.rotationSystem === 'logrotate' ? 'logrotate' :
                                         logRotationInfo.rotationSystem === 'systemd' ? 'systemd (journald)' :
                                         logRotationInfo.rotationSystem === 'none' ? t('pluginOptions.none') : t('pluginOptions.unknown')}
                                    </span>
                                </SettingRow>
                                {logRotationInfo.configPath && (
                                    <SettingRow label={t('pluginOptions.configFile')}>
                                        <code className="block w-48 truncate text-right text-xs text-gray-300 font-mono" title={logRotationInfo.configPath}>
                                            {logRotationInfo.configPath}
                                        </code>
                                    </SettingRow>
                                )}
                                {logRotationInfo.configFiles && logRotationInfo.configFiles.length > 0 && (
                                    <SettingRow label={t('pluginOptions.configFiles')}>
                                        <span className="text-sm text-gray-200 tabular-nums">{logRotationInfo.configFiles.length}</span>
                                    </SettingRow>
                                )}
                                {logRotationInfo.configuredLogFiles.length > 0 && (
                                    <SubFold
                                        label={t('pluginOptions.configuredInLogrotate', { count: logRotationInfo.configuredLogFiles.length })}
                                        open={isRotationFilesExpanded}
                                        onToggle={() => setIsRotationFilesExpanded(!isRotationFilesExpanded)}
                                    >
                                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                                            {logRotationInfo.configuredLogFiles.map((file, idx) => (
                                                <div key={idx} className="p-2.5 rounded-lg border lv-border lv-inset">
                                                    <div className="flex items-start justify-between gap-2">
                                                        <span className="text-xs text-gray-200 font-mono break-all flex-1" title={file.path}>{file.path}</span>
                                                        <span className={TYPE_CHIP_CLASS}>{file.type}</span>
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-1.5 text-xs mt-1.5">
                                                        {file.rotationPattern && <span className="px-1.5 py-0.5 bg-blue-500/15 text-blue-400 rounded">{file.rotationPattern}</span>}
                                                        {file.keepDays && <span className="px-1.5 py-0.5 bg-purple-500/15 text-purple-400 rounded">{file.keepDays}j</span>}
                                                        {file.compress && <span className="px-1.5 py-0.5 bg-orange-500/15 text-orange-400 rounded">{t('pluginOptions.compress')}</span>}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </SubFold>
                                )}
                            </FoldableCard>
                        )}

                        {/* Detected files with regex (folded on open; opening runs the full scan) */}
                        {formData.basePath && (
                            <FoldableCard
                                icon={ScanSearch}
                                color="bg-cyan-500/15 text-cyan-400"
                                title={t('pluginOptions.detectedWithRegex')}
                                open={isDetectedFilesExpanded}
                                onToggle={toggleDetectedFiles}
                                actions={
                                    <button type="button" onClick={() => loadDetectedFiles()} className={SMALL_BUTTON} title={t('pluginOptions.refreshList')}>
                                        <RefreshCw size={12} className={isLoadingDetectedFiles ? 'animate-spin' : ''} />
                                        {t('pluginOptions.refresh')}
                                    </button>
                                }
                            >
                                {renderDetectedFiles()}
                            </FoldableCard>
                        )}
                    </>
                )}
            </form>

            {/* Inline notification, positioned near the modified element */}
            {inlineNotification && inlineNotification.position && (
                <div
                    className="fixed z-[100] pointer-events-none"
                    style={{
                        top: `${inlineNotification.position.top}px`,
                        left: `${inlineNotification.position.left}px`,
                        transform: 'translateX(-50%)'
                    }}
                >
                    <div className="bg-emerald-900/95 border border-emerald-700 text-emerald-100 px-3 py-2 rounded-lg shadow-lg flex items-center gap-2 text-sm animate-in fade-in slide-in-from-bottom-2 duration-300">
                        <CheckCircle size={16} className="text-emerald-400 flex-shrink-0" />
                        <span>{inlineNotification.message}</span>
                    </div>
                </div>
            )}

            {/* Test toast, fixed overlay visible regardless of scroll */}
            {testToast && (
                <div className="fixed bottom-6 right-6 z-[200] animate-in fade-in slide-in-from-bottom-3 duration-300 pointer-events-none">
                    <div className={`flex items-center gap-3 px-4 py-3 rounded-xl shadow-2xl border text-sm font-medium ${
                        testToast.ok
                            ? 'bg-green-950 border-green-600 text-green-100'
                            : 'bg-red-950 border-red-600 text-red-100'
                    }`}>
                        {testToast.ok
                            ? <CheckCircle size={18} className="text-green-400 flex-shrink-0" />
                            : <XCircle size={18} className="text-red-400 flex-shrink-0" />}
                        <span>{testToast.message}</span>
                    </div>
                </div>
            )}
        </div>
    );
};

type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';
