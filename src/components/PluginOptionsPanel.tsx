/**
 * Plugin Options Panel
 * 
 * Inline expandable panel for configuring plugins
 * Displays plugin options directly under the plugin card
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Settings, CheckCircle, XCircle, RefreshCw, AlertCircle, Save, Eye, EyeOff, Plus, Trash2, FileText, Code, ChevronUp, ChevronDown, RotateCw, Shield, ShieldAlert, Terminal, Database, Cpu, Layers, Network, Search } from 'lucide-react';
import { Fail2banPathConfig } from '../pages/fail2ban/Fail2banPathConfig';
import { usePluginStore, type Plugin } from '../stores/pluginStore';
import { Button } from './ui/Button';
import { api } from '../api/client';
import { usePathAccess } from '../hooks/usePathAccess';
import { PathAccessBadge } from './log-viewer/PathAccessBadge';
import { useNotificationStore } from '../stores/notificationStore';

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
        message?: string;
    } | null>(null);
    const [npmLayoutDetecting, setNpmLayoutDetecting] = useState(false);

    const plugin = plugins.find(p => p.id === pluginId);

    // Determine if this is a log source plugin
    const isLogSourcePlugin = pluginId === 'host-system' || pluginId === 'nginx' || pluginId === 'apache' || pluginId === 'npm';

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
        isLogSourcePlugin ? [...new Set([...enabledLogFilePaths, ...defaultLogFiles.map(f => f.path)])] : [],
        isLogSourcePlugin && formData.basePath ? [String(formData.basePath).trim()] : [],
        isLogSourcePlugin
    );
    const blockedFileCount = enabledLogFilePaths.filter(p => (pathAccess.files[p] ?? 'ok') !== 'ok').length;

    // Initialize form with plugin settings or defaults, once per plugin: afterwards the form is
    // the source of truth, so the store refresh after an auto-save never overwrites what is being typed
    const initializedForRef = useRef<string | null>(null);
    useEffect(() => {
        if (!plugin || initializedForRef.current === pluginId) return;
        initializedForRef.current = pluginId;
        savedBasePathRef.current = String(plugin.settings?.basePath ?? '');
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
                    excludedIps: excludedIpsStr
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
        } else if (plugin && pluginId === 'fail2ban') {
            setFormData({
                sqliteDbPath: (plugin.settings?.sqliteDbPath as string) ?? '',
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
            loadDetectedFiles();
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

    // Refs hold the latest values so the debounced save never sends stale state
    const formDataRef = useRef(formData);
    const logFilesRef = useRef(logFiles);
    const excludeFiltersRef = useRef(excludeFilters);
    useEffect(() => {
        formDataRef.current = formData;
        logFilesRef.current = logFiles;
        excludeFiltersRef.current = excludeFilters;
    }, [formData, logFiles, excludeFilters]);

    // Flush a pending save when the panel closes
    useEffect(() => () => {
        if (autoSaveTimeoutRef.current) void saveNowRef.current?.();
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
            const token = localStorage.getItem('dashboard_user_token') ?? '';
            const res = await fetch('/api/plugins/npm/detect-db', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ basePath: bp }),
            });
            const data = await res.json();
            setNpmDbDetect(data.result ?? null);
        } catch { setNpmDbDetect({ found: false }); }
        finally { setNpmDbDetecting(false); }
    };

    // NPM full-layout discovery from NPM root path
    // - Detects logs/ dir and a domain source (database.sqlite or nginx/proxy_host/)
    // - Auto-fills basePath (logs dir)
    // - Auto-updates fail2ban's npmDataPath (if fail2ban plugin is enabled)
    // - Notifies the user to save
    const discoverNpmLayout = async () => {
        const root = npmRootInput.trim();
        if (!root) return;
        setNpmLayoutDetecting(true);
        setNpmLayoutDetect(null);
        try {
            const token = localStorage.getItem('dashboard_user_token') ?? '';
            const res = await fetch('/api/plugins/npm/detect-layout', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ path: root }),
            });
            const data = await res.json();
            const result = data.result ?? null;
            setNpmLayoutDetect(result);
            if (result?.found && result.logsPath) {
                // Auto-fill NPM basePath (logs dir)
                handleInputChange('basePath', result.logsPath);

                // Try to propagate npmDataPath to fail2ban plugin (if enabled)
                let fail2banUpdated = false;
                try {
                    const f2bResp = await fetch('/api/plugins/fail2ban', {
                        headers: { Authorization: `Bearer ${token}` },
                    });
                    const f2bData = await f2bResp.json();
                    const f2bEnabled = !!f2bData?.result?.enabled;
                    if (f2bEnabled && result.dataPath) {
                        const saveResp = await fetch('/api/plugins/fail2ban/config', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                            body: JSON.stringify({ settings: { npmDataPath: result.dataPath } }),
                        });
                        fail2banUpdated = saveResp.ok;
                    }
                } catch { /* fail2ban optional */ }

                addAction(
                    fail2banUpdated
                        ? 'NPM détecté — basePath + fail2ban.npmDataPath mis à jour.'
                        : 'NPM détecté — basePath mis à jour.',
                    true,
                );
            } else if (result) {
                addAction(result.message || 'Layout NPM non détecté', false);
            }
        } catch {
            setNpmLayoutDetect({ found: false, message: 'Erreur réseau' });
            addAction('Erreur lors de la détection NPM', false);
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
        
        if (elementRef) {
            const rect = elementRef.getBoundingClientRect();
            const scrollY = window.scrollY || window.pageYOffset;
            const scrollX = window.scrollX || window.pageXOffset;
            position = {
                top: rect.bottom + scrollY + 10,
                left: rect.left + scrollX + (rect.width / 2) - 100 // Center relative to element
            };
        } else {
            // Fallback: use current viewport center
            position = {
                top: window.scrollY + window.innerHeight / 2,
                left: window.scrollX + window.innerWidth / 2 - 150
            };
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
        // fail2ban persists its own settings (Fail2banPathConfig)
        if (pluginId === 'fail2ban') return;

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

    const validateForm = (data: Record<string, string | number | boolean> = formData): { valid: boolean; error?: string } => {
        if (isLogSourcePlugin) {
            if (!data.basePath || typeof data.basePath !== 'string' || !data.basePath.trim()) {
                return { valid: false, error: t('pluginConfig.basePathRequired') };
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
            setTestResult({ success: false, message: 'Erreur lors de l\'enregistrement de la configuration' });
            addAction(`${pluginId} — erreur de sauvegarde`, false);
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

    const handleSave = async () => {
        if (await saveNow()) {
            showInlineNotification('Configuration enregistrée avec succès');
            addAction(`${pluginId} — configuration sauvegardée`, true);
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
            // Build config to test from current form values (no pre-save — avoids store refresh)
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
                    const msg = 'Test réussi ! Connexion OK.';
                    setTestResult({ success: true, message: msg });
                    showToast(msg, true);
                    addAction(`${pluginId} — connexion OK`, true);
                } else {
                    const msg = result.message || 'Échec du test. Vérifiez le chemin et les permissions.';
                    setTestResult({ success: false, message: msg });
                    showToast(msg, false);
                    addAction(`${pluginId} — ${msg}`, false);
                }
            } else {
                const msg = 'Test de connexion impossible (voir logs backend)';
                setTestResult({ success: false, message: msg });
                showToast(msg, false);
                addAction(`${pluginId} — test impossible`, false);
            }
        } catch (error) {
            const msg = error instanceof Error ? error.message : 'Erreur lors du test de connexion';
            setTestResult({ success: false, message: msg });
            setTestToast({ message: msg, ok: false });
            setTimeout(() => setTestToast(null), 5000);
        } finally {
            setIsTesting(false);
        }
    };

    const getPluginColor = () => {
        switch (pluginId) {
            case 'host-system':
                return 'cyan';
            case 'nginx':
                return 'green';
            case 'apache':
                return 'orange';
            case 'npm':
                return 'blue';
            default:
                return 'gray';
        }
    };

    const colorClass = getPluginColor();
    const colorBg = colorClass === 'cyan' ? 'bg-cyan-500/20' : colorClass === 'green' ? 'bg-green-500/20' : colorClass === 'orange' ? 'bg-orange-500/20' : colorClass === 'blue' ? 'bg-blue-500/20' : 'bg-gray-500/20';
    const colorText = colorClass === 'cyan' ? 'text-cyan-400' : colorClass === 'green' ? 'text-green-400' : colorClass === 'orange' ? 'text-orange-400' : colorClass === 'blue' ? 'text-blue-400' : 'text-gray-400';
    const colorBorder = colorClass === 'cyan' ? 'border-cyan-700' : colorClass === 'green' ? 'border-green-700' : colorClass === 'orange' ? 'border-orange-700' : colorClass === 'blue' ? 'border-blue-700' : 'border-gray-700';

    return (
        <div className="mt-3 p-4 bg-[#0f0f0f] border border-gray-800 rounded-lg animate-in slide-in-from-top-2 duration-200">
            {/* Header */}
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-800">
                <div className="flex items-center gap-2">
                    <div className={`p-1.5 ${colorBg} rounded-lg`}>
                        <Settings size={18} className={colorText} />
                    </div>
                    <div>
                        <h3 className="text-base font-semibold text-white">Configuration {plugin.name}</h3>
                        <p className="text-xs text-gray-500">{t('pluginConfig.subtitle')}</p>
                    </div>
                </div>
                {onClose && (
                    <button
                        onClick={onClose}
                        className="p-1.5 hover:bg-gray-800 rounded-lg text-gray-400 hover:text-white transition-colors"
                        title="Fermer"
                    >
                        <ChevronUp size={18} />
                    </button>
                )}
            </div>

            {/* Form */}
            <form onSubmit={(e) => { e.preventDefault(); handleTest(); }} className="space-y-4">
                {/* Fail2ban Plugin Configuration */}
                {pluginId === 'fail2ban' && (
                    <Fail2banConfigPanel
                        sqliteDbPath={String(formData.sqliteDbPath ?? '')}
                        onSqliteDbPathChange={(v) => handleInputChange('sqliteDbPath', v)}
                    />
                )}

                {/* Log Source Plugin Configuration */}
                {isLogSourcePlugin && (
                    <div>
                        {/* Grid Layout: 2 columns for better organization */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                            {/* Column 1: Basic Configuration */}
                            <div className="bg-gradient-to-r from-cyan-500/10 to-blue-500/10 rounded-lg border border-cyan-500/30 p-4 space-y-4">
                                <h4 className="text-base font-bold text-white flex items-center gap-2 pb-3 mb-4 border-b border-cyan-500/20">
                                    <Settings size={18} className="text-cyan-400 flex-shrink-0" />
                                    {t('pluginConfig.baseConfiguration')}
                                </h4>

                                {/* NPM root auto-discover */}
                                {pluginId === 'npm' && (
                                    <div className="rounded-lg border border-dashed border-cyan-500/30 bg-cyan-500/5 p-3">
                                        <label htmlFor="npm-root-input" className="block text-sm font-medium text-cyan-200 mb-1">
                                            Chemin racine NPM
                                        </label>
                                        <p className="text-xs text-gray-400 mb-2">
                                            Dossier racine NPM contenant <code className="text-cyan-300">data/</code> (ex. <code className="text-cyan-300">/home/docker/nginx_proxy</code>). « Découvrir » auto-remplit le chemin des logs et la DB.
                                        </p>
                                        <div className="flex gap-2 flex-wrap">
                                            <input
                                                id="npm-root-input"
                                                type="text"
                                                value={npmRootInput}
                                                onChange={(e) => setNpmRootInput(e.target.value)}
                                                placeholder="/home/docker/nginx_proxy"
                                                className="flex-1 min-w-[220px] px-3 py-2 bg-[#1a1a1a] border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-cyan-500 text-sm"
                                            />
                                            <button type="button"
                                                onClick={() => discoverNpmLayout()}
                                                disabled={npmLayoutDetecting || !npmRootInput.trim()}
                                                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-cyan-500/60 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-40 transition-colors">
                                                {npmLayoutDetecting
                                                    ? <RefreshCw size={12} className="animate-spin" />
                                                    : <Search size={12} />}
                                                Découvrir
                                            </button>
                                        </div>
                                        {npmLayoutDetect && (
                                            <div className="mt-2 space-y-1 text-xs font-mono">
                                                <div className={`flex items-center gap-1.5 ${npmLayoutDetect.logsFound ? 'text-emerald-400' : 'text-gray-500'}`}>
                                                    {npmLayoutDetect.logsFound ? <CheckCircle size={10} /> : <XCircle size={10} />}
                                                    <span>logs :</span>
                                                    <code>{npmLayoutDetect.logsPath ?? '—'}</code>
                                                </div>
                                                <div className={`flex items-center gap-1.5 ${npmLayoutDetect.dbFound ? 'text-emerald-400' : 'text-gray-500'}`}>
                                                    {npmLayoutDetect.dbFound ? <CheckCircle size={10} /> : <XCircle size={10} />}
                                                    <span>DB :</span>
                                                    <code>{npmLayoutDetect.dbPath ?? '—'}</code>
                                                </div>
                                                {!npmLayoutDetect.dbFound && (
                                                    <div className={`flex items-center gap-1.5 ${npmLayoutDetect.confFound ? 'text-emerald-400' : 'text-gray-500'}`}>
                                                        {npmLayoutDetect.confFound ? <CheckCircle size={10} /> : <XCircle size={10} />}
                                                        <span>proxy_host :</span>
                                                        <code>{npmLayoutDetect.confPath ?? '—'}</code>
                                                        {npmLayoutDetect.confFound && <span className="font-sans text-gray-400">({t('pluginConfig.npmConfSourceHint')})</span>}
                                                    </div>
                                                )}
                                                {!npmLayoutDetect.found && npmLayoutDetect.message && (
                                                    <div className="flex items-center gap-1.5 text-amber-400 mt-1">
                                                        <AlertCircle size={10} />
                                                        <span className="font-sans">{npmLayoutDetect.message}</span>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Base Path */}
                                <div>
                                    <label htmlFor={`base-path-${pluginId}`} className="block text-sm font-medium text-gray-300 mb-2">
                                        {t('pluginConfig.basePath')} <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        id={`base-path-${pluginId}`}
                                        type="text"
                                        value={String(formData.basePath || '')}
                                        onChange={(e) => handleInputChange('basePath', e.target.value, e.currentTarget)}
                                        placeholder={pluginId === 'host-system' ? '/var/log' : pluginId === 'npm' ? '/data/logs' : pluginId === 'nginx' ? '/var/log/nginx' : '/var/log/apache2'}
                                        className="w-full px-3 py-2 bg-[#1a1a1a] border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500 text-sm"
                                        required
                                    />
                                    <p className="text-xs text-gray-500 mt-1">
                                        {t('pluginConfig.basePathHelp')}
                                    </p>
                                    <div className="mt-1 space-y-0.5">
                                        <PathAccessBadge status={pathAccess.dirs[String(formData.basePath || '').trim()]} withText />
                                        {blockedFileCount > 0 && (
                                            <span className="flex items-center gap-1 text-xs text-amber-400">
                                                {t('logAccess.filesBadge', { count: blockedFileCount })}
                                            </span>
                                        )}
                                    </div>
                                    {/* NPM: domain source auto-detect (database.sqlite or nginx/proxy_host) */}
                                    {pluginId === 'npm' && (
                                        <div className="mt-2 flex items-center gap-2 flex-wrap">
                                            <button type="button"
                                                onClick={() => detectNpmDb()}
                                                disabled={npmDbDetecting || !String(formData.basePath ?? '').trim()}
                                                className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs border border-cyan-500/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-40 transition-colors">
                                                {npmDbDetecting
                                                    ? <RefreshCw size={10} className="animate-spin" />
                                                    : <Database size={10} />}
                                                {t('pluginConfig.npmDetectSource')}
                                            </button>
                                            {npmDbDetect?.found && (
                                                <span className="flex items-center gap-1 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded px-2 py-0.5">
                                                    <CheckCircle size={10} /> {npmDbDetect.source === 'conf' ? t('pluginConfig.npmSourceConf') : t('pluginConfig.npmSourceSqlite')} : <code className="font-mono text-emerald-300">{npmDbDetect.path}</code>
                                                </span>
                                            )}
                                            {npmDbDetect && !npmDbDetect.found && (
                                                <span className="flex items-center gap-1 text-xs text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded px-2 py-0.5">
                                                    <XCircle size={10} /> {t('pluginConfig.npmSourceNone')}
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* Access Log Pattern */}
                                {(pluginId === 'nginx' || pluginId === 'apache' || pluginId === 'npm') && (
                                    <div>
                                        <label htmlFor={`access-pattern-${pluginId}`} className="block text-sm font-medium text-gray-300 mb-2">
                                            {t('pluginConfig.accessPattern')} <span className="text-red-500">*</span>
                                        </label>
                                        <input
                                            id={`access-pattern-${pluginId}`}
                                            type="text"
                                            value={String(formData.accessLogPattern || '')}
                                            onChange={(e) => handleInputChange('accessLogPattern', e.target.value, e.currentTarget)}
                                            placeholder={getDefaultValues().accessLogPattern || ''}
                                            className="w-full px-3 py-2 bg-[#1a1a1a] border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500 text-sm"
                                            required
                                        />
                                        <p className="text-xs text-gray-500 mt-1">
                                            {t('pluginConfig.accessPatternHelp')}
                                        </p>
                                    </div>
                                )}

                                {/* Error Log Pattern */}
                                {(pluginId === 'nginx' || pluginId === 'apache') && (
                                    <div>
                                        <label htmlFor={`error-pattern-${pluginId}`} className="block text-sm font-medium text-gray-300 mb-2">
                                            {t('pluginConfig.errorPattern')} <span className="text-red-500">*</span>
                                        </label>
                                        <input
                                            id={`error-pattern-${pluginId}`}
                                            type="text"
                                            value={String(formData.errorLogPattern || '')}
                                            onChange={(e) => handleInputChange('errorLogPattern', e.target.value, e.currentTarget)}
                                            placeholder={getDefaultValues().errorLogPattern || ''}
                                            className="w-full px-3 py-2 bg-[#1a1a1a] border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500 text-sm"
                                            required
                                        />
                                        <p className="text-xs text-gray-500 mt-1">
                                            {t('pluginConfig.errorPatternHelp')}
                                        </p>
                                    </div>
                                )}
                            </div>

                            {/* Column 2: Advanced Options */}
                            <div className="bg-gradient-to-r from-orange-500/10 to-purple-500/10 rounded-lg border border-orange-500/30 p-4 space-y-4">
                                <h4 className="text-base font-bold text-white flex items-center gap-2 pb-2 mb-4 border-b border-orange-500/20">
                                    <AlertCircle size={18} className="text-orange-400 flex-shrink-0" />
                                    {t('pluginOptions.advancedOptions')}
                                </h4>

                                {/* Read Compressed Files */}
                                <div>
                                    <label className="flex items-center gap-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={Boolean(formData.readCompressed)}
                                            onChange={(e) => {
                                                handleInputChange('readCompressed', e.target.checked, e.currentTarget);
                                            }}
                                            className="w-4 h-4 rounded border-gray-600 bg-[#1a1a1a] text-purple-500 focus:ring-purple-500"
                                        />
                                        <span className="text-sm text-gray-300">{t('pluginOptions.readCompressedLabel')}</span>
                                    </label>
                                    <p className="text-xs text-gray-500 mt-1 ml-6">
                                        {t('pluginOptions.readCompressedHelp')}
                                    </p>
                                </div>

                                {/* Max Lines */}
                                <div>
                                    <div className="flex items-center justify-between mb-2">
                                        <label htmlFor={`max-lines-${pluginId}`} className="block text-sm font-medium text-gray-300">
                                            {t('pluginOptions.maxLinesLabel')}
                                        </label>
                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={Number(formData.maxLines ?? 0) > 0}
                                                onChange={(e) => {
                                                    const newValue = e.target.checked ? 10000 : 0; // Default to 10000 when enabled, 0 when disabled
                                                    handleInputChange('maxLines', newValue, e.currentTarget);
                                                }}
                                                className="w-4 h-4 rounded border-gray-600 bg-[#1a1a1a] text-purple-500 focus:ring-purple-500"
                                            />
                                            <span className="text-xs text-gray-400">
                                                {Number(formData.maxLines ?? 0) > 0 ? t('pluginOptions.maxLinesEnabled') : t('pluginOptions.maxLinesDisabled')}
                                            </span>
                                        </label>
                                    </div>
                                    {Number(formData.maxLines ?? 0) > 0 ? (
                                        <>
                                            <input
                                                id={`max-lines-${pluginId}`}
                                                type="number"
                                                min="1"
                                                value={Number(formData.maxLines ?? 0)}
                                                onChange={(e) => handleInputChange('maxLines', Number.parseInt(e.target.value, 10) || 0, e.currentTarget)}
                                                className="w-full px-3 py-2 bg-[#1a1a1a] border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500 text-sm"
                                            />
                                            <p className="text-xs text-gray-500 mt-1">
                                                {t('pluginConfig.maxLinesHelp')}
                                            </p>
                                        </>
                                    ) : (
                                        <div className="px-3 py-2 bg-[#0a0a0a] border border-gray-800 rounded-lg text-sm text-gray-500">
                                            {t('pluginOptions.noLimit')}
                                        </div>
                                    )}
                                </div>

                                {(pluginId === 'nginx' || pluginId === 'apache' || pluginId === 'npm') && (
                                    <div>
                                        <label htmlFor={`excluded-ips-${pluginId}`} className="block text-sm font-medium text-gray-300 mb-2">
                                            {t('pluginConfig.excludedIpsLabel')}
                                        </label>
                                        <textarea
                                            id={`excluded-ips-${pluginId}`}
                                            rows={3}
                                            value={String(formData.excludedIps ?? '')}
                                            onChange={(e) => handleInputChange('excludedIps', e.target.value, e.currentTarget)}
                                            placeholder={t('pluginConfig.excludedIpsPlaceholder')}
                                            className="w-full px-3 py-2 bg-[#1a1a1a] border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500 font-mono text-sm"
                                        />
                                        <p className="text-xs text-gray-500 mt-1">
                                            {t('pluginConfig.excludedIpsHelp')}
                                        </p>
                                        <div className="mt-2 flex items-start gap-2 text-xs text-cyan-300/90 bg-cyan-500/5 border border-cyan-500/20 rounded px-2.5 py-1.5">
                                            <AlertCircle size={12} className="flex-shrink-0 mt-0.5" />
                                            <span>{t('pluginConfig.excludedIpsSeparators')}</span>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Exclusion Filters - Collapsible */}
                        {isLogSourcePlugin && (
                            <div className="mt-4 pt-4 border-t border-gray-800">
                                <button
                                    type="button"
                                    onClick={() => setIsExclusionFiltersExpanded(!isExclusionFiltersExpanded)}
                                    className="w-full flex items-center justify-between p-3 bg-[#1a1a1a] rounded border border-gray-700 hover:bg-[#252525] transition-colors mb-3"
                                >
                                    <h4 className="text-base font-bold text-white flex items-center gap-2">
                                        <AlertCircle size={18} className="text-orange-400 flex-shrink-0" />
                                        {t('pluginOptions.exclusionFilters')}
                                    </h4>
                                    {isExclusionFiltersExpanded ? (
                                        <ChevronUp size={18} className="text-gray-400" />
                                    ) : (
                                        <ChevronDown size={18} className="text-gray-400" />
                                    )}
                                </button>
                                
                                {isExclusionFiltersExpanded && (
                                    <div className="bg-[#0f0f0f] rounded-lg border border-gray-800 p-4">
                                        <p className="text-xs text-gray-400 mb-4">
                                            {t('pluginOptions.exclusionFiltersHelp')}
                                        </p>
                                        
                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                            {/* Exclude Files */}
                                            <div>
                                                <label className="block text-xs font-medium text-gray-400 mb-2">
                                                    {t('pluginOptions.excludeFiles')}
                                                </label>
                                                <div className="space-y-2">
                                            {(excludeFilters.files || []).map((pattern, idx) => (
                                                <div key={idx} className="flex items-center gap-2">
                                                    <input
                                                        type="text"
                                                        value={pattern}
                                                        onChange={(e) => {
                                                            const newFiles = [...(excludeFilters.files || [])];
                                                            newFiles[idx] = e.target.value;
                                                            const newFilters = { ...excludeFilters, files: newFiles };
                                                            setExcludeFilters(newFilters);
                                                            autoSaveExcludeFilters(newFilters);
                                                        }}
                                                        placeholder="*.tmp"
                                                        className="flex-1 px-2 py-1.5 bg-[#1a1a1a] border border-gray-700 rounded text-white text-xs focus:outline-none focus:ring-1 focus:ring-purple-500"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            const newFiles = [...(excludeFilters.files || [])];
                                                            newFiles.splice(idx, 1);
                                                            const newFilters = { ...excludeFilters, files: newFiles };
                                                            setExcludeFilters(newFilters);
                                                            autoSaveExcludeFilters(newFilters);
                                                            showInlineNotification(t('pluginOptions.filterFileRemoved'), e.currentTarget);
                                                        }}
                                                        className="px-2 py-1 bg-red-900/30 hover:bg-red-900/50 text-red-400 rounded text-xs"
                                                    >
                                                        ×
                                                    </button>
                                                </div>
                                            ))}
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const newFilters = {
                                                        ...excludeFilters,
                                                        files: [...(excludeFilters.files || []), '']
                                                    };
                                                    setExcludeFilters(newFilters);
                                                    // Don't auto-save empty pattern
                                                }}
                                                className="w-full px-2 py-1.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded text-xs flex items-center justify-center gap-1"
                                            >
                                                {t('pluginOptions.addButton')}
                                            </button>
                                        </div>
                                    </div>

                                    {/* Exclude Directories */}
                                    <div>
                                        <label className="block text-xs font-medium text-gray-400 mb-2">
                                            {t('pluginOptions.excludeDirs')}
                                        </label>
                                        <div className="space-y-2">
                                            {(excludeFilters.directories || []).map((pattern, idx) => (
                                                <div key={idx} className="flex items-center gap-2">
                                                    <input
                                                        type="text"
                                                        value={pattern}
                                                        onChange={(e) => {
                                                            const newDirs = [...(excludeFilters.directories || [])];
                                                            newDirs[idx] = e.target.value;
                                                            const newFilters = { ...excludeFilters, directories: newDirs };
                                                            setExcludeFilters(newFilters);
                                                            autoSaveExcludeFilters(newFilters);
                                                            showInlineNotification(t('pluginOptions.filterDirSaved'), e.currentTarget);
                                                        }}
                                                        placeholder="node_modules"
                                                        className="flex-1 px-2 py-1.5 bg-[#1a1a1a] border border-gray-700 rounded text-white text-xs focus:outline-none focus:ring-1 focus:ring-purple-500"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            const newDirs = [...(excludeFilters.directories || [])];
                                                            newDirs.splice(idx, 1);
                                                            const newFilters = { ...excludeFilters, directories: newDirs };
                                                            setExcludeFilters(newFilters);
                                                            autoSaveExcludeFilters(newFilters);
                                                            showInlineNotification(t('pluginOptions.filterDirRemoved'), e.currentTarget);
                                                        }}
                                                        className="px-2 py-1 bg-red-900/30 hover:bg-red-900/50 text-red-400 rounded text-xs"
                                                    >
                                                        ×
                                                    </button>
                                                </div>
                                            ))}
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            const newFilters = {
                                                                ...excludeFilters,
                                                                directories: [...(excludeFilters.directories || []), '']
                                                            };
                                                            setExcludeFilters(newFilters);
                                                            // Don't auto-save empty pattern
                                                        }}
                                                        className="w-full px-2 py-1.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded text-xs flex items-center justify-center gap-1"
                                                    >
                                                        {t('pluginOptions.addButton')}
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Exclude Paths */}
                                            <div>
                                                <label className="block text-xs font-medium text-gray-400 mb-2">
                                                    {t('pluginOptions.excludePaths')}
                                                </label>
                                                <div className="space-y-2">
                                            {(excludeFilters.paths || []).map((pattern, idx) => (
                                                <div key={idx} className="flex items-center gap-2">
                                                    <input
                                                        type="text"
                                                        value={pattern}
                                                        onChange={(e) => {
                                                            const newPaths = [...(excludeFilters.paths || [])];
                                                            newPaths[idx] = e.target.value;
                                                            const newFilters = { ...excludeFilters, paths: newPaths };
                                                            setExcludeFilters(newFilters);
                                                            autoSaveExcludeFilters(newFilters);
                                                            showInlineNotification(t('pluginOptions.filterPathSaved'), e.currentTarget);
                                                        }}
                                                        placeholder="/var/log/old"
                                                        className="flex-1 px-2 py-1.5 bg-[#1a1a1a] border border-gray-700 rounded text-white text-xs focus:outline-none focus:ring-1 focus:ring-purple-500"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            const newPaths = [...(excludeFilters.paths || [])];
                                                            newPaths.splice(idx, 1);
                                                            const newFilters = { ...excludeFilters, paths: newPaths };
                                                            setExcludeFilters(newFilters);
                                                            autoSaveExcludeFilters(newFilters);
                                                            showInlineNotification(t('pluginOptions.filterPathRemoved'), e.currentTarget);
                                                        }}
                                                        className="px-2 py-1 bg-red-900/30 hover:bg-red-900/50 text-red-400 rounded text-xs"
                                                    >
                                                        ×
                                                    </button>
                                                </div>
                                            ))}
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            const newFilters = {
                                                                ...excludeFilters,
                                                                paths: [...(excludeFilters.paths || []), '']
                                                            };
                                                            setExcludeFilters(newFilters);
                                                            // Don't auto-save empty pattern
                                                        }}
                                                        className="w-full px-2 py-1.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded text-xs flex items-center justify-center gap-1"
                                                    >
                                                        {t('pluginOptions.addButton')}
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Log Files Management (host-system, apache, nginx, npm) - Collapsible */}
                        {(pluginId === 'host-system' || pluginId === 'apache' || pluginId === 'nginx' || pluginId === 'npm') && (
                            <div className="mt-4 pt-4 border-t border-gray-800">
                                <div
                                    role="button"
                                    tabIndex={0}
                                    onClick={toggleLogFiles}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            toggleLogFiles();
                                        }
                                    }}
                                    className="w-full flex items-center justify-between p-3 bg-[#1a1a1a] rounded border border-purple-500/30 hover:bg-[#252525] transition-colors mb-3 cursor-pointer"
                                >
                                    <h4 className="text-base font-bold text-white flex items-center gap-2">
                                        <FileText size={18} className="text-purple-400 flex-shrink-0" />
                                        {pluginId === 'host-system' ? t('pluginOptions.logFilesSystem') : t('pluginOptions.logFilesCustom')}
                                    </h4>
                                    <div className="flex items-center gap-2">
                                    {pluginId === 'host-system' && (
                                        <button
                                            type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    loadLogFiles(true);
                                                }}
                                                className="text-xs px-2 py-1 bg-purple-500/20 hover:bg-purple-500/30 text-purple-400 rounded transition-colors flex items-center gap-1"
                                                title={t('pluginOptions.refreshScanServices')}
                                        >
                                            <RefreshCw size={12} />
                                            {t('pluginOptions.refresh')}
                                        </button>
                                    )}
                                        {isLogFilesExpanded ? (
                                            <ChevronUp size={18} className="text-gray-400" />
                                        ) : (
                                            <ChevronDown size={18} className="text-gray-400" />
                                    )}
                                </div>
                                </div>

                                {isLogFilesExpanded && (
                                    <div className="bg-[#0f0f0f] rounded-lg border border-gray-800 p-4">
                                {isLoadingLogFiles && pluginId === 'host-system' ? (
                                    <div className="text-center py-4 text-gray-500 text-xs">{t('pluginOptions.loading')}</div>
                                ) : (
                                    <>
                                        {pluginId === 'host-system' ? (
                                            /* Host System: 2 columns layout */
                                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                                {/* Default Log Files - Collapsible */}
                                                {defaultLogFiles.length > 0 && (
                                                    <div>
                                                        <button
                                                            type="button"
                                                            onClick={() => setIsDefaultLogFilesExpanded(!isDefaultLogFilesExpanded)}
                                                            className="w-full flex items-center justify-between p-2 bg-[#1a1a1a] rounded border border-gray-700 hover:bg-[#252525] transition-colors mb-2"
                                                        >
                                                            <span className="text-xs font-medium text-gray-300">
                                                                {t('pluginOptions.defaultFiles', { count: defaultLogFiles.length })}
                                                            </span>
                                                            {isDefaultLogFilesExpanded ? (
                                                                <ChevronUp size={14} className="text-gray-400" />
                                                            ) : (
                                                                <ChevronDown size={14} className="text-gray-400" />
                                                            )}
                                                        </button>
                                                        {isDefaultLogFilesExpanded && (
                                                        <div className="space-y-1">
                                                            {defaultLogFiles.map((file, idx) => {
                                                                const isAdded = logFiles.find(f => f.path === file.path);
                                                                const access = pathAccess.files[file.path];
                                                                // Not on this host (journald only, service not installed): greyed out, cannot be added
                                                                const isMissing = !isAdded && access === 'missing';
                                                                return (
                                                                    <div key={idx} className={`flex items-center gap-2 p-1.5 bg-[#0a0a0a] rounded border border-gray-800 ${isMissing ? 'opacity-50' : ''}`}>
                                                                        <input
                                                                            type="checkbox"
                                                                            disabled={isMissing}
                                                                            checked={isAdded ? logFiles.find(f => f.path === file.path)?.enabled || false : false}
                                                                                onChange={(e) => isAdded ? toggleLogFile(file.path, e.currentTarget.closest('div')) : addFromDefault({ ...file, enabled: true }, e.currentTarget.closest('div'))}
                                                                            className="w-3.5 h-3.5 rounded border-gray-600 bg-[#1a1a1a] text-cyan-500 focus:ring-cyan-500"
                                                                        />
                                                                        <span className={`flex-1 text-xs truncate ${isMissing ? 'text-gray-500' : 'text-gray-300'}`}>{file.path}</span>
                                                                        {isMissing ? (
                                                                            <span className="text-[10px] text-gray-500 italic flex-shrink-0">{t('pluginOptions.notOnThisSystem')}</span>
                                                                        ) : (
                                                                            <PathAccessBadge status={access} />
                                                                        )}
                                                                        <span className="text-xs text-gray-500 px-1.5 py-0.5 bg-gray-800 rounded">{file.type}</span>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                        )}
                                                    </div>
                                                )}

                                                {/* Files added by hand (not in the default list) - Collapsible */}
                                                <div>
                                                    <button
                                                        type="button"
                                                        onClick={() => setIsManualLogFilesExpanded(!isManualLogFilesExpanded)}
                                                        className="w-full flex items-center justify-between p-2 bg-[#1a1a1a] rounded border border-gray-700 hover:bg-[#252525] transition-colors mb-2"
                                                    >
                                                        <span className="text-xs font-medium text-gray-300">
                                                        {t('pluginOptions.manualFiles', { count: manualLogFiles.length })}
                                                        </span>
                                                        {isManualLogFilesExpanded ? (
                                                            <ChevronUp size={14} className="text-gray-400" />
                                                        ) : (
                                                            <ChevronDown size={14} className="text-gray-400" />
                                                        )}
                                                    </button>
                                                    {isManualLogFilesExpanded && (
                                                    <div className="space-y-1">
                                                        {manualLogFiles.length === 0 ? (
                                                            <div className="text-center py-2 text-gray-500 text-xs">{t('pluginOptions.noManualFiles')}</div>
                                                        ) : (
                                                            manualLogFiles.map((file, idx) => (
                                                                <div key={idx} className="flex items-center gap-2 p-1.5 bg-[#1a1a1a] rounded border border-gray-700">
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={file.enabled}
                                                                            onChange={(e) => toggleLogFile(file.path, e.currentTarget.closest('div'))}
                                                                        className="w-3.5 h-3.5 rounded border-gray-600 bg-[#1a1a1a] text-cyan-500 focus:ring-cyan-500"
                                                                    />
                                                                    <span className={`flex-1 text-xs ${file.enabled ? 'text-white' : 'text-gray-500'} truncate`}>{file.path}</span>
                                                                    <PathAccessBadge status={pathAccess.files[file.path]} />
                                                                    <span className="text-xs text-gray-500 px-1.5 py-0.5 bg-gray-800 rounded">{file.type}</span>
                                                                    <button
                                                                        type="button"
                                                                            onClick={(e) => removeLogFile(file.path, e.currentTarget.closest('div'))}
                                                                        className="text-xs px-1.5 py-1 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded transition-colors"
                                                                    >
                                                                        <Trash2 size={12} />
                                                                    </button>
                                                                </div>
                                                            ))
                                                        )}
                                                    </div>
                                                    )}
                                                </div>
                                            </div>
                                        ) : (
                                            /* Other plugins: single column */
                                            <div>
                                                <label className="block text-xs font-medium text-gray-400 mb-2">
                                                    {t('pluginOptions.configuredFiles', { count: logFiles.length })}
                                                </label>
                                                <div className="space-y-1">
                                                    {logFiles.length === 0 ? (
                                                        <div className="text-center py-2 text-gray-500 text-xs">{t('pluginOptions.noFilesConfigured')}</div>
                                                    ) : (
                                                        logFiles.map((file, idx) => (
                                                            <div key={idx} className="flex items-center gap-2 p-1.5 bg-[#1a1a1a] rounded border border-gray-700">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={file.enabled}
                                                                    onChange={(e) => toggleLogFile(file.path, e.currentTarget.closest('div'))}
                                                                    className="w-3.5 h-3.5 rounded border-gray-600 bg-[#1a1a1a] text-cyan-500 focus:ring-cyan-500"
                                                                />
                                                                <span className={`flex-1 text-xs ${file.enabled ? 'text-white' : 'text-gray-500'} truncate`}>{file.path}</span>
                                                                <PathAccessBadge status={pathAccess.files[file.path]} />
                                                                <span className="text-xs text-gray-500 px-1.5 py-0.5 bg-gray-800 rounded">{file.type}</span>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => removeLogFile(file.path)}
                                                                    className="text-xs px-1.5 py-1 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded transition-colors"
                                                                >
                                                                    <Trash2 size={12} />
                                                                </button>
                                                            </div>
                                                        ))
                                                    )}
                                                </div>
                                            </div>
                                        )}

                                        {/* Add Custom Log File */}
                                        <div className="mt-3 pt-3 border-t border-gray-800">
                                            <label className="block text-xs font-medium text-gray-400 mb-2">
                                                {t('pluginOptions.addCustomFile')}
                                            </label>
                                            <div className="flex gap-2">
                                                <input
                                                    type="text"
                                                    value={newLogFile.path}
                                                    onChange={(e) => setNewLogFile({ ...newLogFile, path: e.target.value })}
                                                    placeholder={pluginId === 'apache' ? '/var/log/apache2/custom.log' : pluginId === 'nginx' ? '/var/log/nginx/custom.log' : pluginId === 'npm' ? '/data/logs/custom.log' : '/var/log/custom.log'}
                                                    className="flex-1 px-2 py-1.5 bg-[#1a1a1a] border border-gray-700 rounded-lg text-white text-xs placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                                                />
                                                <select
                                                    value={newLogFile.type}
                                                    onChange={(e) => setNewLogFile({ ...newLogFile, type: e.target.value })}
                                                    className="px-2 py-1.5 bg-[#1a1a1a] border border-gray-700 rounded-lg text-white text-xs focus:outline-none focus:ring-2 focus:ring-cyan-500"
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
                                                    onClick={(e) => addLogFile({ ...newLogFile, enabled: true }, e.currentTarget)}
                                                    className="px-2 py-1.5 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-400 rounded transition-colors"
                                                >
                                                    <Plus size={14} />
                                                </button>
                                            </div>
                                        </div>
                                    </>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Log Rotation Info Section - Host System Only - Collapsible */}
                        {pluginId === 'host-system' && logRotationInfo && (
                            <div className="mt-4 pt-4 border-t border-gray-800">
                                <button
                                    type="button"
                                    onClick={toggleLogRotation}
                                    className="w-full flex items-center justify-between p-3 bg-[#1a1a1a] rounded border border-yellow-500/30 hover:bg-[#252525] transition-colors mb-3"
                                >
                                    <h4 className="text-base font-bold text-white flex items-center gap-2">
                                        <RotateCw size={18} className="text-yellow-400 flex-shrink-0" />
                                        {t('pluginOptions.logRotation')}
                                    </h4>
                                    {isLogRotationExpanded ? (
                                        <ChevronUp size={18} className="text-gray-400" />
                                    ) : (
                                        <ChevronDown size={18} className="text-gray-400" />
                                    )}
                                </button>
                                
                                {isLogRotationExpanded && (
                                    <div className="bg-[#0f0f0f] rounded-lg border border-gray-800 p-4">
                                        <div className="space-y-3">
                                    {/* Rotation System Info - Multi-column layout */}
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                        {/* System Detected */}
                                        <div className="p-3 bg-[#1a1a1a] rounded border border-gray-700">
                                            <div className="text-xs font-medium text-gray-400 mb-2">{t('pluginOptions.detectedSystem')}</div>
                                            <div className={`text-xs px-2 py-1 rounded inline-block ${
                                                logRotationInfo.active 
                                                    ? 'bg-green-500/20 text-green-400 border border-green-500/30' 
                                                    : 'bg-gray-800 text-gray-400 border border-gray-700'
                                            }`}>
                                                {logRotationInfo.rotationSystem === 'logrotate' ? 'logrotate' :
                                                 logRotationInfo.rotationSystem === 'systemd' ? 'systemd (journald)' :
                                                 logRotationInfo.rotationSystem === 'none' ? t('pluginOptions.none') : t('pluginOptions.unknown')}
                                            </div>
                                        </div>
                                        
                                        {/* Config Path */}
                                        {logRotationInfo.configPath && (
                                            <div className="p-3 bg-[#1a1a1a] rounded border border-gray-700">
                                                <div className="text-xs font-medium text-gray-400 mb-2">{t('pluginOptions.configFile')}</div>
                                                <div className="text-xs text-gray-300 font-mono truncate" title={logRotationInfo.configPath}>
                                                    {logRotationInfo.configPath}
                                                </div>
                                            </div>
                                        )}
                                        
                                        {/* Config Files Count */}
                                        {logRotationInfo.configFiles && logRotationInfo.configFiles.length > 0 && (
                                            <div className="p-3 bg-[#1a1a1a] rounded border border-gray-700">
                                                <div className="text-xs font-medium text-gray-400 mb-2">{t('pluginOptions.configFiles')}</div>
                                                <div className="text-xs text-gray-300">{logRotationInfo.configFiles.length}</div>
                                            </div>
                                        )}
                                    </div>

                                    {/* Configured Log Files - Collapsible */}
                                    {logRotationInfo.configuredLogFiles.length > 0 && (
                                        <div>
                                            <button
                                                type="button"
                                                onClick={() => setIsRotationFilesExpanded(!isRotationFilesExpanded)}
                                                className="w-full flex items-center justify-between p-2 bg-[#1a1a1a] rounded border border-gray-700 hover:bg-[#252525] transition-colors mb-2"
                                            >
                                                <span className="text-xs font-medium text-gray-300">
                                                    {t('pluginOptions.configuredInLogrotate', { count: logRotationInfo.configuredLogFiles.length })}
                                                </span>
                                                {isRotationFilesExpanded ? (
                                                    <ChevronUp size={16} className="text-gray-400" />
                                                ) : (
                                                    <ChevronDown size={16} className="text-gray-400" />
                                                )}
                                            </button>
                                            
                                            {isRotationFilesExpanded && (
                                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                                                    {logRotationInfo.configuredLogFiles.map((file, idx) => (
                                                        <div key={idx} className="p-2 bg-[#0a0a0a] rounded border border-gray-800">
                                                            <div className="flex items-start justify-between mb-1 gap-2">
                                                                <span className="text-xs text-white font-mono break-all flex-1" title={file.path}>
                                                                    {file.path}
                                                                </span>
                                                                <span className="text-xs text-gray-500 px-1.5 py-0.5 bg-gray-800 rounded flex-shrink-0">
                                                                    {file.type}
                                                                </span>
                                                            </div>
                                                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-500 mt-1">
                                                                {file.rotationPattern && (
                                                                    <span className="px-1.5 py-0.5 bg-blue-500/20 text-blue-400 rounded">
                                                                        {file.rotationPattern}
                                                                    </span>
                                                                )}
                                                                {file.keepDays && (
                                                                    <span className="px-1.5 py-0.5 bg-purple-500/20 text-purple-400 rounded">
                                                                        {file.keepDays}j
                                                                    </span>
                                                                )}
                                                                {file.compress && (
                                                                    <span className="px-1.5 py-0.5 bg-orange-500/20 text-orange-400 rounded">
                                                                        {t('pluginOptions.compress')}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                </div>
                            </div>
                        )}
                        </div>
                    )}

                        {/* Detected Files with Regex Section */}
                        {(['apache', 'nginx', 'npm', 'host-system'].includes(pluginId)) && formData.basePath && (
                            <div className="mt-4 pt-4 border-t border-gray-800">
                                <div
                                    role="button"
                                    tabIndex={0}
                                    onClick={toggleDetectedFiles}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            toggleDetectedFiles();
                                        }
                                    }}
                                    className="w-full flex items-center justify-between p-3 bg-[#1a1a1a] rounded border border-cyan-500/30 hover:bg-[#252525] transition-colors mb-3 cursor-pointer"
                                >
                                    <h4 className="text-base font-bold text-white flex items-center gap-2">
                                        <FileText size={18} className="text-cyan-400 flex-shrink-0" />
                                        {t('pluginOptions.detectedWithRegex')}
                                    </h4>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                loadDetectedFiles();
                                            }}
                                            className="text-xs px-2 py-1 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded transition-colors flex items-center gap-1"
                                            title={t('pluginOptions.refreshList')}
                                        >
                                            <RefreshCw size={12} className={isLoadingDetectedFiles ? 'animate-spin' : ''} />
                                            {t('pluginOptions.refresh')}
                                        </button>
                                        {isDetectedFilesExpanded ? (
                                            <ChevronUp size={18} className="text-gray-400" />
                                        ) : (
                                            <ChevronDown size={18} className="text-gray-400" />
                                        )}
                                    </div>
                                </div>
                                
                                {isDetectedFilesExpanded && (
                                    <>
                                {isLoadingDetectedFiles ? (
                                    <div className="text-center py-4 text-gray-500 text-xs">
                                        <RefreshCw size={16} className="animate-spin mx-auto mb-2" />
                                        {t('pluginOptions.scanInProgress')}
                                    </div>
                                ) : (() => {
                                    // Helper to check if a file is rotated or compressed
                                    // These files inherit regex from the base file, so we don't show them
                                    const isRotatedOrCompressed = (filePath: string): boolean => {
                                        const filename = filePath.split('/').pop() || '';
                                        // Check for compression extensions
                                        if (filename.endsWith('.gz') || filename.endsWith('.bz2') || filename.endsWith('.xz')) {
                                            return true;
                                        }
                                        // Check for rotation numbers (.1, .2, .20240101, etc.)
                                        if (/\.\d+(\.(gz|bz2|xz))?$/.test(filename) || /\.\d{8}(\.(gz|bz2|xz))?$/.test(filename)) {
                                            return true;
                                        }
                                        return false;
                                    };
                                    
                                    // Filter out rotated and compressed files (they inherit regex from base file)
                                    let baseFilesOnly = detectedFiles.filter(file => !isRotatedOrCompressed(file.path));
                                    
                                    // For host-system: categorize files into 3 groups
                                    if (pluginId === 'host-system') {
                                        const systemFilePaths = systemDetectedFiles.map(f => f.path);
                                        const rotationFilePaths = logRotationInfo?.configuredLogFiles?.map(f => f.path) || [];
                                        
                                        // Normalize paths for comparison (remove trailing slashes, resolve relative paths)
                                        const normalizePath = (path: string) => path.replace(/\/$/, '').trim();
                                        const normalizedSystemPaths = systemFilePaths.map(normalizePath);
                                        const normalizedRotationPaths = rotationFilePaths.map(normalizePath);
                                        
                                        // Standard system log file names (common system logs)
                                        const standardSystemLogNames = [
                                            'syslog', 'messages', 'auth.log', 'secure', 'kern.log', 'daemon.log', 
                                            'mail.log', 'maillog', 'user.log', 'cron.log', 'boot.log'
                                        ];
                                        
                                        // Helper to check if a file is a standard system log
                                        const isStandardSystemLog = (filePath: string): boolean => {
                                            const filename = filePath.split('/').pop()?.toLowerCase() || '';
                                            return standardSystemLogNames.some(name => filename === name || filename.startsWith(name + '.'));
                                        };
                                        
                                        // Categorize files - System files have priority
                                        // 1. System: files detected by system OR standard system log files (even if also in rotation or manually added)
                                        const systemFiles = baseFilesOnly.filter(file => {
                                            const normalizedPath = normalizePath(file.path);
                                            return normalizedSystemPaths.includes(normalizedPath) || isStandardSystemLog(file.path);
                                        });
                                        
                                        // 2. Rotation: files in rotation config but NOT system files
                                        const rotationFiles = baseFilesOnly.filter(file => {
                                            const normalizedPath = normalizePath(file.path);
                                            return normalizedRotationPaths.includes(normalizedPath) && 
                                                   !normalizedSystemPaths.includes(normalizedPath);
                                        });
                                        
                                        // 3. Supplementary: every other detected file (app logs, files added by hand).
                                        // Before, only hand-added files landed here, so other detected files were hidden.
                                        const systemPathSet = new Set(systemFiles.map(f => normalizePath(f.path)));
                                        const rotationPathSet = new Set(rotationFiles.map(f => normalizePath(f.path)));
                                        const supplementaryFiles = baseFilesOnly.filter(file => {
                                            const normalizedPath = normalizePath(file.path);
                                            return !systemPathSet.has(normalizedPath) && !rotationPathSet.has(normalizedPath);
                                        });
                                        
                                        // Render function for a file card
                                        const renderFileCard = (file: typeof baseFilesOnly[0], idx: number) => {
                                            const isEditing = editingRegex?.filePath === file.path;
                                            const currentRegex = isEditing ? editingRegex.regex : file.regex;
                                            const isInRotationConfig = rotationFilePaths.includes(file.path);
                                            const rotationConfig = logRotationInfo?.configuredLogFiles?.find(f => f.path === file.path);
                                            
                                            return (
                                                <div key={idx} className={`p-3 bg-[#1a1a1a] rounded border ${
                                                    isInRotationConfig ? 'border-yellow-500/50' : 'border-gray-700'
                                                }`}>
                                                    <div className="flex items-start justify-between gap-2 mb-2">
                                                        <div className="flex-1 min-w-0">
                                                            <div className="flex items-center gap-2">
                                                            <div className="text-xs font-medium text-white break-all" title={file.path}>
                                                                {file.path.split('/').pop()}
                                                                </div>
                                                                {isInRotationConfig && (
                                                                    <span className="text-xs px-1.5 py-0.5 bg-yellow-500/20 text-yellow-400 rounded border border-yellow-500/30" title="Configuré dans logrotate">
                                                                        Rotation
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="text-xs text-gray-400 mt-0.5 flex items-center gap-2">
                                                                <span>Type: {file.type}</span>
                                                                <span className="text-gray-600">•</span>
                                                                <span className="text-yellow-200">{(file.size / 1024).toFixed(1)} KB</span>
                                                                {rotationConfig?.rotationPattern && (
                                                                    <>
                                                                        <span className="text-gray-600">•</span>
                                                                        <span className="text-blue-400">{rotationConfig.rotationPattern}</span>
                                                                    </>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div className="flex items-center gap-1 flex-shrink-0">
                                                            {file.isCustom && (
                                                                <span className="text-xs px-1.5 py-0.5 bg-purple-500/20 text-purple-400 rounded border border-purple-500/30">
                                                                    Custom
                                                                </span>
                                                            )}
                                                            {file.isDefaultOverride && (
                                                                <span className="text-xs px-1.5 py-0.5 bg-orange-500/20 text-orange-400 rounded border border-orange-500/30">
                                                                    Override
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    
                                                    <div className="mt-2">
                                                        <label className="block text-xs font-medium text-gray-400 mb-1">
                                                            Regex {file.isCustom && <span className="text-purple-400">(Custom)</span>}
                                                        </label>
                                                        {isEditing ? (
                                                            <div className="space-y-2">
                                                                <textarea
                                                                    value={currentRegex}
                                                                    onChange={(e) => setEditingRegex({ filePath: file.path, regex: e.target.value })}
                                                                    className="w-full px-2 py-1.5 bg-[#0a0a0a] border border-gray-600 rounded text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-cyan-500 break-all"
                                                                    rows={3}
                                                                />
                                                                <div className="flex items-center gap-2">
                                                                    <button
                                                                        type="button"
                                                                        onClick={async () => {
                                                                            try {
                                                                                await api.put(`/api/log-viewer/plugins/${pluginId}/regex-config`, {
                                                                                    filePath: file.path,
                                                                                    regex: currentRegex,
                                                                                    logType: file.type
                                                                                });
                                                                                setEditingRegex(null);
                                                                                await loadDetectedFiles();
                                                                                await loadCustomRegexes();
                                                                            } catch (error) {
                                                                                console.error('Failed to save regex:', error);
                                                                            }
                                                                        }}
                                                                        className="text-xs px-2 py-1 bg-green-500/20 hover:bg-green-500/30 text-green-400 rounded transition-colors"
                                                                    >
                                                                        <Save size={12} className="inline mr-1" />
                                                                        Sauvegarder
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setEditingRegex(null)}
                                                                        className="text-xs px-2 py-1 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded transition-colors"
                                                                    >
                                                                        Annuler
                                                                    </button>
                                                                    {(file.isCustom || file.regex !== file.defaultRegex) && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={async () => {
                                                                                try {
                                                                                    await api.delete(`/api/log-viewer/plugins/${pluginId}/regex-config?filePath=${encodeURIComponent(file.path)}`);
                                                                                    setEditingRegex(null);
                                                                                    await loadDetectedFiles();
                                                                                    await loadCustomRegexes();
                                                                                } catch (error) {
                                                                                    console.error('Failed to delete regex:', error);
                                                                                }
                                                                            }}
                                                                            className="text-xs px-2 py-1 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded transition-colors"
                                                                        >
                                                                            Réinitialiser
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <div className="space-y-1">
                                                                <div className="text-xs text-gray-500 font-mono break-all bg-[#0a0a0a] px-2 py-1.5 rounded border border-gray-800" title={currentRegex}>
                                                                    {currentRegex || t('pluginOptions.noRegex')}
                                                                </div>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setEditingRegex({ filePath: file.path, regex: currentRegex })}
                                                                    className="text-xs px-2 py-1 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-400 rounded transition-colors"
                                                                >
                                                                    <Code size={12} className="inline mr-1" />
                                                                    Éditer
                                                                </button>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        };
                                        
                                        // Render categorized sections
                                        return (
                                            <div className="space-y-4">
                                                {/* System Files Category - Collapsible */}
                                                {systemFiles.length > 0 && (
                                                    <div>
                                                        <button
                                                            type="button"
                                                            onClick={() => setIsSystemFilesExpanded(!isSystemFilesExpanded)}
                                                            className="w-full flex items-center justify-between p-2 bg-[#1a1a1a] rounded border border-gray-700 hover:bg-[#252525] transition-colors mb-2"
                                                        >
                                                            <div className="flex items-center gap-2">
                                                                <FileText size={14} className="text-cyan-400" />
                                                                <span className="text-xs font-semibold text-cyan-400">
                                                                    Système ({systemFiles.length})
                                                                </span>
                                                                    </div>
                                                            {isSystemFilesExpanded ? (
                                                                <ChevronUp size={14} className="text-gray-400" />
                                                            ) : (
                                                                <ChevronDown size={14} className="text-gray-400" />
                                                            )}
                                                        </button>
                                                        {isSystemFilesExpanded && (
                                                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                                                {systemFiles.map((file, idx) => renderFileCard(file, idx))}
                                                                    </div>
                                                        )}
                                                    </div>
                                                )}
                                                
                                                {/* Rotation Files Category - Collapsible */}
                                                {rotationFiles.length > 0 && (
                                                    <div>
                                                        <button
                                                            type="button"
                                                            onClick={() => setIsRotationDetectedFilesExpanded(!isRotationDetectedFilesExpanded)}
                                                            className="w-full flex items-center justify-between p-2 bg-[#1a1a1a] rounded border border-gray-700 hover:bg-[#252525] transition-colors mb-2"
                                                        >
                                                            <div className="flex items-center gap-2">
                                                                <RotateCw size={14} className="text-yellow-400" />
                                                                <span className="text-xs font-semibold text-yellow-400">
                                                                    Rotation ({rotationFiles.length})
                                                                </span>
                                                                    </div>
                                                            {isRotationDetectedFilesExpanded ? (
                                                                <ChevronUp size={14} className="text-gray-400" />
                                                            ) : (
                                                                <ChevronDown size={14} className="text-gray-400" />
                                                            )}
                                                        </button>
                                                        {isRotationDetectedFilesExpanded && (
                                                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                                                {rotationFiles.map((file, idx) => renderFileCard(file, idx))}
                                                                    </div>
                                                        )}
                                                    </div>
                                                )}
                                                
                                                {/* Supplementary Files Category - Collapsible */}
                                                {supplementaryFiles.length > 0 && (
                                                    <div>
                                                        <button
                                                            type="button"
                                                            onClick={() => setIsSupplementaryFilesExpanded(!isSupplementaryFilesExpanded)}
                                                            className="w-full flex items-center justify-between p-2 bg-[#1a1a1a] rounded border border-gray-700 hover:bg-[#252525] transition-colors mb-2"
                                                        >
                                                            <div className="flex items-center gap-2">
                                                                <Plus size={14} className="text-green-400" />
                                                                <span className="text-xs font-semibold text-green-400">
                                                                    Supplémentaires ({supplementaryFiles.length})
                                                                </span>
                                                                    </div>
                                                            {isSupplementaryFilesExpanded ? (
                                                                <ChevronUp size={14} className="text-gray-400" />
                                                            ) : (
                                                                <ChevronDown size={14} className="text-gray-400" />
                                                            )}
                                                        </button>
                                                        {isSupplementaryFilesExpanded && (
                                                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                                                {supplementaryFiles.map((file, idx) => renderFileCard(file, idx))}
                                                    </div>
                                                )}
                                                    </div>
                                                )}
                                                
                                                {systemFiles.length === 0 && rotationFiles.length === 0 && supplementaryFiles.length === 0 && (
                                                    <div className="text-center py-4 text-gray-500 text-xs">
                                                        {t('pluginOptions.noDetectedFiles')}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    } else {
                                        // For other plugins (Apache, Nginx, NPM), use the grid display
                                        return baseFilesOnly.length === 0 ? (
                                            <div className="text-center py-4 text-gray-500 text-xs">
                                                {t('pluginOptions.noDetectedFiles')}
                                            </div>
                                        ) : (
                                            <div className="space-y-3">
                                                {pluginId === 'apache' && (
                                                    <p className="text-xs text-gray-400 bg-gray-800/50 border border-gray-700 rounded px-3 py-2">
                                                        {t('pluginOptions.apacheRegexHint')}
                                                    </p>
                                                )}
                                                {pluginId === 'npm' && (
                                                    <p className="text-xs text-gray-400 bg-gray-800/50 border border-gray-700 rounded px-3 py-2">
                                                        {t('pluginOptions.npmRegexHint')}
                                                    </p>
                                                )}
                                                {pluginId === 'nginx' && (
                                                    <p className="text-xs text-gray-400 bg-gray-800/50 border border-gray-700 rounded px-3 py-2">
                                                        {t('pluginOptions.nginxRegexHint')}
                                                    </p>
                                                )}
                                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                                {baseFilesOnly.map((file, idx) => {
                                                    const isEditing = editingRegex?.filePath === file.path;
                                                    const currentRegex = isEditing ? editingRegex.regex : file.regex;
                                        
                                        return (
                                                        <div key={idx} className="p-3 bg-[#1a1a1a] rounded border border-gray-700">
                                                            <div className="flex items-start justify-between gap-2 mb-2">
                                                                <div className="flex-1 min-w-0">
                                                                    <div className="text-xs font-medium text-white break-all" title={file.path}>
                                                                        {file.path.split('/').pop()}
                                                                    </div>
                                                                    <div className="text-xs text-gray-400 mt-0.5 flex items-center gap-2">
                                                                        <span>Type: {file.type}</span>
                                                                        <span className="text-gray-600">•</span>
                                                                        <span className="text-yellow-200">{(file.size / 1024).toFixed(1)} KB</span>
                                                                    </div>
                                                                    </div>
                                                                <div className="flex items-center gap-1 flex-shrink-0">
                                                                    {file.isCustom && (
                                                                        <span className="text-xs px-1.5 py-0.5 bg-purple-500/20 text-purple-400 rounded border border-purple-500/30">
                                                                            Custom
                                                                        </span>
                                                                    )}
                                                                    {file.isDefaultOverride && (
                                                                        <span className="text-xs px-1.5 py-0.5 bg-orange-500/20 text-orange-400 rounded border border-orange-500/30">
                                                                            Override
                                                                        </span>
                                                                    )}
                                                                </div>
                                                        </div>
                                                            
                                                            <div className="mt-2">
                                                                <label className="block text-xs font-medium text-gray-400 mb-1">
                                                                    Regex {file.isCustom && <span className="text-purple-400">(Custom)</span>}
                                                        </label>
                                                                {isEditing ? (
                                                        <div className="space-y-2">
                                                                        <textarea
                                                                            value={currentRegex}
                                                                            onChange={(e) => setEditingRegex({ filePath: file.path, regex: e.target.value })}
                                                                            className="w-full px-2 py-1.5 bg-[#0a0a0a] border border-gray-600 rounded text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-cyan-500 break-all"
                                                                            rows={3}
                                                                        />
                                                                        <div className="flex items-center gap-2">
                                                                            <button
                                                                                type="button"
                                                                                onClick={async () => {
                                                                                    try {
                                                                                        await api.put(`/api/log-viewer/plugins/${pluginId}/regex-config`, {
                                                                                            filePath: file.path,
                                                                                            regex: currentRegex,
                                                                                            logType: file.type
                                                                                        });
                                                                                        setEditingRegex(null);
                                                                                        await loadDetectedFiles();
                                                                                        await loadCustomRegexes();
                                                                                    } catch (error) {
                                                                                        console.error('Failed to save regex:', error);
                                                                                    }
                                                                                }}
                                                                                className="text-xs px-2 py-1 bg-green-500/20 hover:bg-green-500/30 text-green-400 rounded transition-colors"
                                                                            >
                                                                                <Save size={12} className="inline mr-1" />
                                                                                Sauvegarder
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => setEditingRegex(null)}
                                                                                className="text-xs px-2 py-1 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded transition-colors"
                                                                            >
                                                                                Annuler
                                                                            </button>
                                                                            {(file.isCustom || file.regex !== file.defaultRegex) && (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={async () => {
                                                                                        try {
                                                                                            await api.delete(`/api/log-viewer/plugins/${pluginId}/regex-config?filePath=${encodeURIComponent(file.path)}`);
                                                                                            setEditingRegex(null);
                                                                                            await loadDetectedFiles();
                                                                                            await loadCustomRegexes();
                                                                                        } catch (error) {
                                                                                            console.error('Failed to delete regex:', error);
                                                                                        }
                                                                                    }}
                                                                                    className="text-xs px-2 py-1 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded transition-colors"
                                                                                >
                                                                                    Réinitialiser
                                                                                </button>
                                                                            )}
                                                                    </div>
                                                                    </div>
                                                                ) : (
                                                                    <div className="space-y-1">
                                                                        <div className="text-xs text-gray-500 font-mono break-all bg-[#0a0a0a] px-2 py-1.5 rounded border border-gray-800" title={currentRegex}>
                                                                            {currentRegex || t('pluginOptions.noRegex')}
                                                                    </div>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setEditingRegex({ filePath: file.path, regex: currentRegex })}
                                                                            className="text-xs px-2 py-1 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-400 rounded transition-colors"
                                                                        >
                                                                            <Code size={12} className="inline mr-1" />
                                                                            Éditer
                                                                        </button>
                                                                </div>
                                                                )}
                                                        </div>
                                                    </div>
                                                    );
                                                })}
                                                </div>
                                            </div>
                                        );
                                    }
                                })()}
                                    </>
                                )}
                            </div>
                        )}

                    </div>
                )}

                {/* Actions */}
                <div className="flex flex-col items-center gap-3 pt-6 border-t border-gray-800">
                    <div className="flex items-center justify-center gap-3">
                        {pluginId !== 'fail2ban' && (
                            <AutoSaveStatus status={saveStatus} />
                        )}
                        {/* Manual save only while a change is waiting (debounce) or failed */}
                        {pluginId !== 'fail2ban' && (saveStatus === 'pending' || saveStatus === 'error') && (
                            <button
                                type="button"
                                onClick={handleSave}
                                className="px-6 py-3 rounded-lg font-semibold text-base transition-all duration-200 flex items-center gap-2 bg-gradient-to-r from-purple-500 to-purple-600 hover:from-purple-600 hover:to-purple-700 text-white shadow-lg hover:shadow-xl transform hover:scale-105 active:scale-95"
                            >
                                <Save size={18} />
                                <span>{t('pluginConfig.saveButton')}</span>
                            </button>
                        )}
                        {(pluginId === 'host-system' || pluginId === 'fail2ban') && (
                            <button
                                type="button"
                                onClick={handleTest}
                                disabled={isTesting}
                                className={`px-8 py-3 rounded-lg font-semibold text-base transition-all duration-200 flex items-center gap-2 ${
                                    isTesting
                                        ? 'bg-gradient-to-r from-blue-600 to-blue-700 text-white cursor-not-allowed opacity-75'
                                        : 'bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white shadow-lg hover:shadow-xl transform hover:scale-105 active:scale-95'
                                }`}
                            >
                                {isTesting ? (
                                    <>
                                        <RefreshCw size={18} className="animate-spin" />
                                        <span>{t('pluginConfig.testRunning')}</span>
                                    </>
                                ) : (
                                    <>
                                        <RefreshCw size={18} />
                                        <span>{t('pluginConfig.testButton')}</span>
                                    </>
                                )}
                            </button>
                        )}
                    </div>
                    {/* Test Result — shown directly below the button */}
                    {testResult && (
                        <div className={`w-full max-w-lg p-3 rounded-lg border-2 flex items-center gap-2 animate-in fade-in slide-in-from-top-1 duration-200 ${
                            testResult.success
                                ? 'border-green-600 bg-green-900/40 text-green-100'
                                : 'border-red-600 bg-red-900/40 text-red-100'
                        }`}>
                            {testResult.success ? (
                                <CheckCircle size={18} className="text-green-400 flex-shrink-0" />
                            ) : (
                                <XCircle size={18} className="text-red-400 flex-shrink-0" />
                            )}
                            <div className="flex-1 text-sm">{testResult.message}</div>
                        </div>
                    )}
                </div>
            </form>
            
            {/* Inline Notification - Positioned near the modified element */}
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

            {/* Test Toast — fixed overlay, visible regardless of scroll */}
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

// ── Fail2ban Config Panel ──────────────────────────────────────────────────────

interface F2bCheck {
    ok: boolean;
    exists?: boolean;
    readable?: boolean;
    writable?: boolean;
    perms?: string;
    path?: string;
    fix?: string | null;
}

interface F2bCheckResult {
    ok: boolean;
    checks: {
        socket:  F2bCheck;
        client:  F2bCheck;
        daemon:  F2bCheck;
        sqlite:  F2bCheck;
        dropin:  F2bCheck;
    };
}

type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

const AutoSaveStatus: React.FC<{ status: SaveStatus }> = ({ status }) => {
    const { t } = useTranslation();
    if (status === 'saving' || status === 'pending') {
        return (
            <span className="flex items-center gap-1.5 text-sm text-gray-400">
                <RefreshCw size={14} className="animate-spin" />
                {t('pluginConfig.autoSaving')}
            </span>
        );
    }
    if (status === 'saved') {
        return (
            <span className="flex items-center gap-1.5 text-sm text-green-400">
                <CheckCircle size={14} />
                {t('pluginConfig.autoSaved')}
            </span>
        );
    }
    if (status === 'error') {
        return (
            <span className="flex items-center gap-1.5 text-sm text-red-400">
                <XCircle size={14} />
                {t('pluginConfig.autoSaveError')}
            </span>
        );
    }
    return <span className="text-xs text-gray-500">{t('pluginConfig.autoSaveHint')}</span>;
};

interface Fail2banConfigPanelProps {
    sqliteDbPath: string;
    onSqliteDbPathChange: (v: string) => void;
    onSqliteStatusChange?: (status: 'idle' | 'ok' | 'error') => void;
}

const FW_ITEMS = [
    { key: 'iptables', label: 'IPTables', Icon: Shield,  color: '#58a6ff', route: '/api/plugins/fail2ban/iptables',  detail: 'Règles netfilter (iptables-save)' },
    { key: 'ipset',    label: 'IPSet',    Icon: Layers,  color: '#bc8cff', route: '/api/plugins/fail2ban/ipset/info', detail: 'Sets netfilter (f2b-*, blacklist…)' },
    { key: 'nftables', label: 'NFTables', Icon: Network, color: '#39c5cf', route: '/api/plugins/fail2ban/nftables',  detail: 'Ruleset nftables du host' },
];

const Fail2banConfigPanel: React.FC<Fail2banConfigPanelProps> = ({ sqliteDbPath, onSqliteDbPathChange, onSqliteStatusChange }) => {
    const [checkResult, setCheckResult] = useState<F2bCheckResult | null>(null);
    const [sqliteCardStatus, setSqliteCardStatus] = useState<'idle' | 'ok' | 'error'>('idle');
    const [checking, setChecking] = useState(false);
    const [expandedFix, setExpandedFix] = useState<string | null>(null);

    // Firewall checks — optional (require NET_ADMIN + network_mode: host)
    const [fwOpen,     setFwOpen]     = useState(false);
    const [fwLoading,  setFwLoading]  = useState(false);
    const [fwStatuses, setFwStatuses] = useState<Record<string, 'idle'|'loading'|'ok'|'error'>>({});
    const [fwErrors,   setFwErrors]   = useState<Record<string, string>>({});

    const checkFirewall = useCallback(async () => {
        setFwLoading(true);
        setFwStatuses({ iptables: 'loading', ipset: 'loading', nftables: 'loading' });
        setFwErrors({});
        const results = await Promise.all(
            FW_ITEMS.map(async c => {
                try {
                    const res = await fetch(c.route, { headers: { Authorization: `Bearer ${localStorage.getItem('dashboard_user_token') ?? ''}` } });
                    const data = res.ok ? await res.json() : null;
                    const ok = data?.result?.ok === true || data?.ok === true;
                    return { key: c.key, status: ok ? 'ok' : 'error', error: data?.result?.error ?? data?.error ?? '' };
                } catch (e) {
                    return { key: c.key, status: 'error', error: e instanceof Error ? e.message : String(e) };
                }
            })
        );
        const st: Record<string, 'idle'|'loading'|'ok'|'error'> = {};
        const er: Record<string, string> = {};
        for (const r of results) { st[r.key] = r.status as 'ok'|'error'; if (r.error) er[r.key] = r.error as string; }
        setFwStatuses(st);
        setFwErrors(er);
        setFwLoading(false);
    }, []);

    const runCheck = useCallback(async () => {
        setChecking(true);
        try {
            const res = await fetch('/api/plugins/fail2ban/check', {
                headers: { Authorization: `Bearer ${localStorage.getItem('dashboard_user_token') ?? ''}` }
            });
            if (res.ok) {
                const data = await res.json();
                setCheckResult(data.result ?? data);
            }
        } catch {
            setCheckResult(null);
        } finally {
            setChecking(false);
        }
    }, []);

    // Auto-run on mount
    useEffect(() => { runCheck(); }, [runCheck]);

    const checks: { key: keyof F2bCheckResult['checks']; label: string; icon: React.ElementType }[] = [
        { key: 'socket',  label: 'Socket Unix',         icon: Shield      },
        { key: 'client',  label: 'fail2ban-client',     icon: Terminal    },
        { key: 'daemon',  label: 'Daemon fail2ban',      icon: Cpu         },
        { key: 'sqlite',  label: 'Base SQLite',          icon: Database    },
        { key: 'dropin',  label: 'Drop-in systemd host', icon: ShieldAlert },
    ];

    return (
        <div className="space-y-4">
            {/* Config fields — dynamic color based on SQLite check status */}
            <div className={`rounded-lg border p-4 space-y-3 transition-colors duration-500 ${
                sqliteCardStatus === 'ok'
                    ? 'bg-gradient-to-r from-green-500/10 to-emerald-500/10 border-green-500/30'
                    : sqliteCardStatus === 'error'
                    ? 'bg-gradient-to-r from-red-500/10 to-orange-500/10 border-red-500/30'
                    : 'bg-gradient-to-r from-gray-500/10 to-gray-600/10 border-gray-600/30'
            }`}>
                <h4 className={`text-base font-bold text-white flex items-center gap-2 pb-3 border-b transition-colors duration-500 ${
                    sqliteCardStatus === 'ok' ? 'border-green-500/20' : sqliteCardStatus === 'error' ? 'border-red-500/20' : 'border-gray-600/20'
                }`}>
                    <Settings size={18} className={
                        sqliteCardStatus === 'ok' ? 'text-green-400 flex-shrink-0' : sqliteCardStatus === 'error' ? 'text-red-400 flex-shrink-0' : 'text-gray-400 flex-shrink-0'
                    } />
                    Configuration Fail2ban
                </h4>
                <Fail2banPathConfig
                    sqliteDbPath={sqliteDbPath}
                    onSqliteDbPathChange={onSqliteDbPathChange}
                    onSqliteStatusChange={(s) => {
                        setSqliteCardStatus(s);
                        onSqliteStatusChange?.(s);
                    }}
                />
            </div>

            {/* Diagnostic */}
            <div className="rounded-lg border border-gray-700 overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 bg-gray-900/60 border-b border-gray-700">
                    <h4 className="text-sm font-semibold text-gray-200 flex items-center gap-2">
                        <Shield size={16} className="text-orange-400" />
                        Diagnostic permissions
                    </h4>
                    <button
                        type="button"
                        onClick={runCheck}
                        disabled={checking}
                        className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-orange-500/20 text-orange-300 hover:bg-orange-500/30 transition-colors disabled:opacity-50"
                    >
                        <RefreshCw size={12} className={checking ? 'animate-spin' : ''} />
                        {checking ? 'Vérification…' : checkResult ? 'Relancer' : 'Vérifier'}
                    </button>
                </div>

                {/* Setup command */}
                <div className="px-4 py-3 bg-[#0d1117] border-b border-gray-800">
                    <div className="flex items-center gap-1.5 mb-1.5">
                        <Terminal size={11} style={{ color: '#3fb950', flexShrink: 0 }} />
                        <span className="text-[11px] font-semibold text-gray-300">Setup rapide sur le host</span>
                        <span className="text-[10px] text-gray-500">(à exécuter une seule fois)</span>
                    </div>
                    <pre className="text-[11px] text-green-400 bg-[#161b22] border border-gray-700 rounded px-3 py-2 m-0 whitespace-pre-wrap break-all select-all leading-relaxed">
                        {'curl -fsSL https://raw.githubusercontent.com/Erreur32/LogviewR/main/scripts/setup-fail2ban-access.sh | sudo bash'}
                    </pre>
                </div>

                {!checkResult && checking && (
                    <div className="px-4 py-6 text-center text-xs text-gray-500 flex items-center justify-center gap-2">
                        <RefreshCw size={12} className="animate-spin" /> Analyse en cours…
                    </div>
                )}

                {checkResult && (
                    <div className="divide-y divide-gray-800">
                        {/* Global status */}
                        <div className={`px-4 py-3 flex items-center gap-2 text-sm font-medium ${checkResult.ok ? 'bg-green-900/20 text-green-300' : 'bg-red-900/20 text-red-300'}`}>
                            {checkResult.ok
                                ? <><CheckCircle size={16} className="text-green-400" /> Tout est OK — fail2ban prêt depuis Docker</>
                                : <><AlertCircle size={16} className="text-red-400" /> Des problèmes ont été détectés</>
                            }
                        </div>

                        {/* Individual checks */}
                        {checks.map(({ key, label, icon: Icon }) => {
                            const c = checkResult.checks[key];
                            const hasFix = !!c.fix;
                            const isExpanded = expandedFix === key;
                            return (
                                <div key={key} className="px-4 py-3">
                                    <div className="flex items-center gap-3">
                                        <Icon size={15} className={c.ok ? 'text-green-400' : 'text-red-400'} />
                                        <span className="text-sm flex-1">{label}</span>
                                        {c.perms && (() => {
                                            const m = c.perms.match(/^(\d+)\s+uid=(\d+)\s+gid=(\d+)$/);
                                            if (!m) return <code className="text-xs text-gray-600 flex-shrink-0">{c.perms}</code>;
                                            const [, mode, uid, gid] = m;
                                            const modeNum = Number.parseInt(mode, 8);
                                            const worldOk = (modeNum & 0o006) === 0o006;
                                            const groupRoot = gid === '0';
                                            const modeColor = worldOk ? '#3fb950' : groupRoot ? '#e86a65' : '#e3b341';
                                            return (
                                                <span className="flex items-center gap-1 flex-shrink-0">
                                                    <span style={{ fontSize: '.68rem', fontWeight: 700, fontFamily: 'monospace', padding: '1px 6px', borderRadius: 4, border: `1px solid ${modeColor}40`, background: `${modeColor}18`, color: modeColor }}>{mode}</span>
                                                    <span style={{ fontSize: '.68rem', padding: '1px 5px', borderRadius: 4, border: '1px solid #30363d', background: '#161b22', color: uid === '0' ? '#8b949e' : '#3fb950' }}>uid={uid}</span>
                                                    <span style={{ fontSize: '.68rem', padding: '1px 5px', borderRadius: 4, border: `1px solid ${groupRoot ? '#e86a6540' : '#30363d'}`, background: groupRoot ? '#e86a6518' : '#161b22', color: groupRoot ? '#e86a65' : '#3fb950' }}>gid={gid}{groupRoot ? ' ⚠' : ''}</span>
                                                </span>
                                            );
                                        })()}
                                        {c.ok
                                            ? <CheckCircle size={16} className="text-green-400 flex-shrink-0" />
                                            : <XCircle    size={16} className="text-red-400 flex-shrink-0" />
                                        }
                                    </div>
                                    {c.path && (
                                        <div className="mt-1 ml-6">
                                            <code className="text-xs text-gray-500 break-all">{c.path}</code>
                                        </div>
                                    )}

                                    {/* Fix instructions — only shown when check failed */}
                                    {hasFix && !c.ok && (
                                        <div className="mt-2 ml-6">
                                            <button
                                                type="button"
                                                onClick={() => setExpandedFix(isExpanded ? null : key)}
                                                className="text-xs text-orange-400 hover:text-orange-300 flex items-center gap-1"
                                            >
                                                <ChevronDown size={12} className={`transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                                                {isExpanded ? 'Masquer la solution' : 'Voir comment corriger'}
                                            </button>
                                            {isExpanded && (
                                                <pre className="mt-2 p-3 bg-[#0a0a0a] border border-orange-900/50 rounded-lg text-xs text-orange-200 whitespace-pre-wrap break-all font-mono leading-relaxed">
                                                    {c.fix}
                                                </pre>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* ── Pare-feu — optionnel ──────────────────────────────────────── */}
            <div className="rounded-lg border border-gray-700 overflow-hidden">
                <button
                    type="button"
                    onClick={() => { setFwOpen(o => !o); if (!fwOpen) checkFirewall(); }}
                    className="w-full flex items-center gap-2 px-4 py-3 bg-gray-900/60 hover:bg-gray-800/60 transition-colors text-left"
                >
                    <Layers size={15} className="text-cyan-400 flex-shrink-0" />
                    <span className="text-sm font-semibold text-gray-200 flex-1">Pare-feu Netfilter</span>
                    <span className="text-[10px] px-2 py-0.5 rounded border border-gray-600 text-gray-500 mr-2">Optionnel</span>
                    <span className="text-[10px] text-gray-500 mr-2">IPTables · IPSet · NFTables</span>
                    <ChevronDown size={13} className={`text-gray-500 transition-transform ${fwOpen ? 'rotate-180' : ''}`} />
                </button>

                {fwOpen && (
                    <div className="border-t border-gray-700">
                        {/* Info banner */}
                        <div className="px-4 py-2 bg-[#0d1117] border-b border-gray-800 text-[10px] text-gray-500 flex items-start gap-2">
                            <AlertCircle size={11} className="text-yellow-500 mt-0.5 flex-shrink-0" />
                            <span>Requiert <code className="text-yellow-400">NET_ADMIN</code> + <code className="text-yellow-400">network_mode: host</code> dans docker-compose.yml</span>
                        </div>

                        <div className="flex items-center justify-between px-4 py-2 border-b border-gray-800">
                            <span className="text-xs text-gray-500">Accès aux règles netfilter du host</span>
                            <button
                                type="button"
                                onClick={checkFirewall}
                                disabled={fwLoading}
                                className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 transition-colors disabled:opacity-50"
                            >
                                <RefreshCw size={11} className={fwLoading ? 'animate-spin' : ''} />
                                Relancer
                            </button>
                        </div>

                        <div className="divide-y divide-gray-800">
                            {FW_ITEMS.map(({ key, label, Icon, color, detail }) => {
                                const st  = fwStatuses[key] ?? 'idle';
                                const err = fwErrors[key] ?? '';
                                return (
                                    <div key={key} className="px-4 py-2.5">
                                        <div className="flex items-center gap-3">
                                            <Icon size={13} style={{ color, flexShrink: 0 }} />
                                            <span className="text-sm font-medium text-gray-300 w-20 flex-shrink-0">{label}</span>
                                            <span className="text-xs text-gray-500 flex-1">{detail}</span>
                                            {st === 'loading' && <RefreshCw size={13} className="animate-spin text-gray-500 flex-shrink-0" />}
                                            {st === 'ok'      && <CheckCircle size={14} className="text-green-400 flex-shrink-0" />}
                                            {st === 'error'   && <XCircle    size={14} className="text-red-400 flex-shrink-0" />}
                                        </div>
                                        {st === 'error' && err && (
                                            <div className="mt-1.5 ml-8 text-[10px] text-orange-400 font-mono bg-orange-900/10 border border-orange-900/30 rounded px-2 py-1 break-all">
                                                {err}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};
