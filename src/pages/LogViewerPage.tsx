/**
 * Log Viewer Page
 * 
 * Page principale de visualisation des logs
 * Utilise les routes directes (bypass DB) pour tester sans configuration DB
 */

import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useLogViewerStore } from '../stores/logViewerStore.js';
import { usePluginStore } from '../stores/pluginStore.js';
import { api } from '../api/client.js';
import { LogTable } from '../components/log-viewer/LogTable.js';
import { LogFilters } from '../components/log-viewer/LogFilters.js';
import { OlderLinesBar } from '../components/log-viewer/OlderLinesBar.js';
import { useNotificationStore } from '../stores/notificationStore.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { useLogViewerWebSocket } from '../hooks/useLogViewerWebSocket.js';
import { parseExcludedIps, isLogExcludedByIp, getLogEntryIp } from '../utils/ipFilterUtils.js';
import { Play, Square, RefreshCw, FileText, X } from 'lucide-react';
import { AUTO_REFRESH_DEFAULT_MS, AUTO_REFRESH_STORAGE_KEY } from '../utils/constants.js';
import type { LogFileInfo, LogViewerResponse, LogEntry, LogFilters as LogFiltersType } from '../types/logViewer.js';
import { IpPanel } from './banviewr/IpPanel.js';
import { useBanviewrStore } from '../stores/banviewrStore.js';
import { findLog, logKey } from '../utils/logPath';
import { chosenMachineId, currentServerPath, LOCAL_MACHINE_ID, machineIdOf, useMachinesStore, viewToOpen } from '../stores/machinesStore';
import { fetchOsType } from '../utils/osType';

export type LiveMode = 'off' | 'live' | 'auto';

interface LogViewerPageProps {
    pluginId?: string;
    defaultLogFile?: string;
    onBack?: () => void;
    /** Opens another service: the machine chosen does not have the current one */
    onPluginChange?: (pluginId: string) => void;
    // Callbacks to expose data to parent (for Header)
    onPluginDataChange?: (data: {
        pluginId: string;
        pluginName: string;
        availableFiles: LogFileInfo[];
        selectedFilePath?: string;
        machineId: string;
        onMachineChange: (machineId: string) => void;
        onFileSelect: (filePath: string, logType: string) => void;
        filters?: LogFiltersType;
        onFiltersChange?: (filters: Partial<LogFiltersType>) => void;
        logType?: string;
        osType?: string;
        isConnected?: boolean;
        viewMode?: 'parsed' | 'raw';
        onRefresh?: () => void;
        onToggleViewMode?: () => void;
        logDateRange?: { min?: Date; max?: Date };
        liveMode?: LiveMode;
        onStop?: () => void;
        onToggleLive?: () => void;
        onToggleAutoRefresh?: (intervalMs: number) => void;
        autoRefreshIntervalMs?: number;
    }) => void;
}

/** Log to open once the files of its plugin are listed (also written by the header) */
const PENDING_FILE_KEY = 'logviewer_pending_file';

/** Machine of the log waiting to be opened for this plugin, null when there is none. */
function pendingMachineId(pluginId: string): string | null {
    const filePath = pendingFilePath(pluginId);
    return filePath === null ? null : machineIdOf(filePath);
}

function pendingFilePath(pluginId: string): string | null {
    try {
        const pending = JSON.parse(sessionStorage.getItem(PENDING_FILE_KEY) ?? 'null') as { pluginId?: string; filePath?: string } | null;
        return pending?.pluginId === pluginId && pending.filePath ? pending.filePath : null;
    } catch {
        return null;
    }
}

/** Lines loaded at once in the raw view (client-side pagination) */
const RAW_VIEW_MAX_LINES = 10_000;

const LOG_PLUGINS_WITH_IP_FILTER = ['apache', 'npm', 'nginx'];

export function LogViewerPage({ pluginId: initialPluginId, defaultLogFile: initialDefaultLogFile, onBack, onPluginChange, onPluginDataChange }: LogViewerPageProps) {
    const { t } = useTranslation();
    const { plugins, updatePluginConfig, fetchPlugins } = usePluginStore();
    const {
        selectedPluginId,
        selectedFilePath,
        selectedLogType,
        logs,
        columns,
        isLoading,
        error,
        filters,
        isConnected,
        isFollowing,
        currentPage,
        pageSize,
        setSelectedPlugin,
        setSelectedFile,
        setLogs,
        setColumns,
        setLoading,
        setError,
        setFilters,
        setFollowing,
        setPage,
        setPageSize,
        clearLogs
    } = useLogViewerStore();

    const [viewMode, setViewMode] = useState<'parsed' | 'raw'>('parsed');
    const [rawLogs, setRawLogs] = useState<string[]>([]);
    // Set when the log has lines before the loaded ones
    const [olderCursor, setOlderCursor] = useState<string | null>(null);
    const [isLoadingOlder, setIsLoadingOlder] = useState(false);
    const addNotification = useNotificationStore((st) => st.addAction);
    const [showExcludedIps, setShowExcludedIps] = useState(false);
    const [addIpModal, setAddIpModal] = useState<string | null>(null);
    const [detailIp, setDetailIp] = useState<string | null>(null);
    const [bannedIpsMap, setBannedIpsMap] = useState<Map<string, string[]>>(new Map());

    const banviewrStatus = useBanviewrStore((st) => st.status);
    const fetchBanviewrStatus = useBanviewrStore((st) => st.fetchStatus);
    useEffect(() => { void fetchBanviewrStatus(); }, [fetchBanviewrStatus]);

    // Banned-IP badges come from BanviewR (empty when it is not set up)
    const fetchBannedIps = useCallback(() => {
        api.get<{ ok: boolean; bans?: Record<string, string[]> }>('/api/banviewr/banned-ips')
            .then(res => {
                if (res.success && res.result?.ok && res.result.bans) {
                    setBannedIpsMap(new Map(Object.entries(res.result.bans)));
                }
            })
            .catch(() => { /* BanviewR not set up or unreachable */ });
    }, []);

    useEffect(() => { fetchBannedIps(); }, [fetchBannedIps]);

    // WebSocket hook
    const { subscribe, unsubscribe } = useLogViewerWebSocket();

    const [availableFiles, setAvailableFiles] = useState<LogFileInfo[]>([]);
    // Machine whose logs are listed: the last one chosen; a link to a log opens the one it belongs to
    const [machineId, setMachineId] = useState(() => initialDefaultLogFile ? machineIdOf(initialDefaultLogFile) : chosenMachineId());
    // Web server whose logs are listed, when the plugin has several on this machine
    const chosenServer = useMachinesStore((s) => selectedPluginId ? s.chosenServers[selectedPluginId] : undefined);
    const otherServersFilesRef = useRef<LogFileInfo[]>([]);
    // The link that already chose its server: another choice made since stays
    const servedLinkRef = useRef<string | null>(null);
    // True when the machine was just chosen: it stays, even if it does not have the service
    const keepMachineRef = useRef(false);
    const onPluginChangeRef = useRef(onPluginChange);
    useEffect(() => { onPluginChangeRef.current = onPluginChange; }, [onPluginChange]);
    const [osType, setOsType] = useState<string | undefined>(undefined);
    const [rememberLastFile, setRememberLastFile] = useState(true);

    // Auto-refresh mode (polling). Live mode is from store isFollowing.
    const [isAutoRefreshActive, setIsAutoRefreshActive] = useState(false);
    const [autoRefreshIntervalMs, setAutoRefreshIntervalMs] = useState<number>(() => {
        try {
            const stored = localStorage.getItem(AUTO_REFRESH_STORAGE_KEY);
            if (stored) {
                const n = Number.parseInt(stored, 10);
                if (Number.isFinite(n) && n > 0) return n;
            }
        } catch {
            // ignore
        }
        return AUTO_REFRESH_DEFAULT_MS;
    });

    const liveMode: LiveMode = isFollowing ? 'live' : isAutoRefreshActive ? 'auto' : 'off';

    // Persist auto-refresh interval when it changes
    useEffect(() => {
        try {
            localStorage.setItem(AUTO_REFRESH_STORAGE_KEY, String(autoRefreshIntervalMs));
        } catch {
            // ignore
        }
    }, [autoRefreshIntervalMs]);

    // Load remember last file setting
    useEffect(() => {
        api.get<{ rememberLastFile?: boolean }>('/api/system/general')
            .then(response => {
                if (response.success && response.result) {
                    setRememberLastFile(response.result.rememberLastFile !== undefined ? response.result.rememberLastFile : true);
                }
            })
            .catch(err => {
                console.warn('[LogViewerPage] Failed to get remember last file setting:', err);
                setRememberLastFile(true); // Default to true
            });
    }, []);

    // Helper functions for remembering last file
    const getLastFileKey = (pluginId: string) => {
        if (machineId !== LOCAL_MACHINE_ID) return `logviewer_last_file_${pluginId}_${machineId}`;
        const { servers } = useMachinesStore.getState();
        const server = currentServerPath(servers, pluginId, chosenServer);
        return !server || server === servers[pluginId][0].path ? `logviewer_last_file_${pluginId}` : `logviewer_last_file_${pluginId}_${server}`;
    };
    
    const saveLastFile = (pluginId: string, filePath: string, logType: string) => {
        if (!rememberLastFile) return;
        try {
            localStorage.setItem(getLastFileKey(pluginId), JSON.stringify({ filePath: logKey(filePath), logType }));
        } catch (err) {
            console.warn('[LogViewerPage] Failed to save last file:', err);
        }
    };

    const loadLastFile = (pluginId: string): { filePath: string; logType: string } | null => {
        if (!rememberLastFile) return null;
        try {
            const stored = localStorage.getItem(getLastFileKey(pluginId));
            if (stored) {
                return JSON.parse(stored);
            }
        } catch (err) {
            console.warn('[LogViewerPage] Failed to load last file:', err);
        }
        return null;
    };

    /**
     * Pick plugin-specific default access log for first-time use (when no last file, no settings default).
     * NPM: default-host_access.log, else first proxy-host-*_access.log. Nginx/Apache: access.log.
     */
    const getPluginDefaultAccessLog = useCallback((pluginId: string, files: LogFileInfo[]): { path: string; type: string } | null => {
        const valid = files.filter(f => f.readable !== false && (f.size ?? 0) > 0);
        if (valid.length === 0) return null;
        const basename = (p: string) => p.split('/').pop()?.toLowerCase() ?? '';
        if (pluginId === 'npm') {
            const defaultHost = valid.find(f => basename(f.path) === 'default-host_access.log');
            if (defaultHost) return { path: defaultHost.path, type: defaultHost.type };
            const proxyAccess = valid.filter(f => /^proxy-host-[^_]+_access\.log/.test(basename(f.path)));
            if (proxyAccess.length > 0) return { path: proxyAccess[0].path, type: proxyAccess[0].type };
            const anyAccess = valid.find(f => f.type === 'access' || basename(f.path).includes('access'));
            return anyAccess ? { path: anyAccess.path, type: anyAccess.type } : null;
        }
        if (pluginId === 'nginx' || pluginId === 'apache') {
            const exactAccess = valid.find(f => basename(f.path) === 'access.log');
            if (exactAccess) return { path: exactAccess.path, type: exactAccess.type };
            const accessLike = valid.find(f => basename(f.path).startsWith('access.log') || basename(f.path).includes('access'));
            return accessLike ? { path: accessLike.path, type: accessLike.type } : null;
        }
        return null;
    }, []);

    // Initialize plugin if provided or from sessionStorage
    // Force update when pluginId changes (from dashboard or footer)
    useEffect(() => {
        // Check sessionStorage first (from footer click)
        const storedPluginId = sessionStorage.getItem('selectedPluginId');
        const pluginToUse = storedPluginId || initialPluginId;
        
        // Always update if we have a pluginId and it's different from current
        if (pluginToUse && pluginToUse !== selectedPluginId) {
            console.log('[LogViewerPage] Setting plugin:', pluginToUse, '(was:', selectedPluginId, ')');
            // Clear current selection when changing plugin
            clearLogs();
            setSelectedFile(null, null, null);
            setAvailableFiles([]);
            setRawLogs([]);
            setPage(1);
            // Set new plugin
            setSelectedPlugin(pluginToUse);
            // Clear sessionStorage after reading ONLY if we actually used it
            // This prevents race conditions with multiple clicks
            if (storedPluginId && storedPluginId === pluginToUse) {
                // Use setTimeout to ensure state update happens first
                setTimeout(() => {
                    sessionStorage.removeItem('selectedPluginId');
                }, 100);
            }
        }
    }, [initialPluginId, selectedPluginId, setSelectedPlugin, clearLogs, setSelectedFile, setPage]);

    // Load OS type for host-system plugin
    useEffect(() => {
        if (selectedPluginId === 'host-system') {
            fetchOsType()
                .then(response => {
                    if (response.success && response.result) {
                        setOsType(response.result.type);
                    }
                })
                .catch(err => {
                    console.warn('[LogViewerPage] Failed to get OS type:', err);
                    setOsType(undefined);
                });
        } else {
            setOsType(undefined);
        }
    }, [selectedPluginId]);

    // Get plugin name from pluginId (moved before loadFiles to avoid lint errors)
    const pluginName = useMemo(() => {
        const pluginNames: Record<string, string> = {
            'host-system': 'Host System Logs',
            'nginx': 'Nginx Logs',
            'apache': 'Apache Logs',
            'npm': 'Nginx Proxy Manager Logs'
        };
        return pluginNames[selectedPluginId || ''] || selectedPluginId || 'Log Viewer';
    }, [selectedPluginId]);

    const changeMachine = useCallback((id: string) => {
        if (isFollowing && selectedFilePath && selectedPluginId) {
            unsubscribe(`${selectedPluginId}:${selectedFilePath}`);
            setFollowing(false);
        }
        // A log still waiting to be opened would bring its own machine back
        sessionStorage.removeItem(PENDING_FILE_KEY);
        clearLogs();
        setRawLogs([]);
        setOlderCursor(null);
        setSelectedFile(null, null, null);
        setPage(1);
        keepMachineRef.current = true;
        setMachineId(id);
    }, [isFollowing, selectedFilePath, selectedPluginId, unsubscribe, setFollowing, clearLogs, setSelectedFile, setPage]);

    // Handle file select from header (moved before loadFiles to avoid lint errors)
    const handleFileSelectFromHeader = useCallback((asked: string, logType: string) => {
        // A log of another machine (history): its list is loaded first, then the log is opened
        if (selectedPluginId && machineIdOf(asked) !== machineId) {
            changeMachine(machineIdOf(asked));
            sessionStorage.setItem(PENDING_FILE_KEY, JSON.stringify({ pluginId: selectedPluginId, filePath: asked, logType }));
            return;
        }
        // Same for a log of another web server of this machine
        const otherServer = otherServersFilesRef.current.find((file) => file.path === asked)?.server;
        if (selectedPluginId && otherServer) {
            useMachinesStore.getState().chooseServer(selectedPluginId, otherServer);
            changeMachine(machineId);
            sessionStorage.setItem(PENDING_FILE_KEY, JSON.stringify({ pluginId: selectedPluginId, filePath: asked, logType }));
            return;
        }
        const filePath = findLog(availableFiles, asked)?.path ?? asked;
        // Unsubscribe from previous file if following
        if (isFollowing && selectedFilePath && selectedPluginId) {
            const fileId = `${selectedPluginId}:${selectedFilePath}`;
            unsubscribe(fileId);
            setFollowing(false);
        }
        setPage(1);
        setSelectedFile(null, filePath, logType);
        // Save last file if remember is enabled
        if (selectedPluginId) {
            saveLastFile(selectedPluginId, filePath, logType);
        }
    }, [isFollowing, selectedFilePath, selectedPluginId, unsubscribe, setSelectedFile, setFollowing, saveLastFile, setPage, machineId, changeMachine, availableFiles]);

    // Load available files for selected plugin using direct route
    useEffect(() => {
        if (!selectedPluginId) {
            setAvailableFiles([]);
            return;
        }

        let isCancelled = false;

        const pendingMachine = pendingMachineId(selectedPluginId);
        if (pendingMachine !== null && pendingMachine !== machineId) {
            setMachineId(pendingMachine); // runs this effect again
            return;
        }
        // A log asked by name opens even if its service is stopped since
        const isLogAsked = pendingMachine !== null
            || (!keepMachineRef.current && !!initialDefaultLogFile && machineIdOf(initialDefaultLogFile) === machineId);

        const loadFiles = async () => {
            try {
                setLoading(true);
                setError(null);
                // Clear files immediately to show loading state
                setAvailableFiles([]);
                otherServersFilesRef.current = [];

                const [response, services] = await Promise.all([
                    api.get<{ files: Array<{ path: string; type: string; size: number; modified: string }> }>(
                        `/api/log-viewer/plugins/${selectedPluginId}/files-direct${machineId === LOCAL_MACHINE_ID ? '' : `?machine=${encodeURIComponent(machineId)}`}`
                    ),
                    useMachinesStore.getState().loadServices()
                ]);

                if (isCancelled) return;

                const isServerKept = keepMachineRef.current;
                const view = isLogAsked ? { machineId, pluginId: selectedPluginId } : viewToOpen(services, machineId, selectedPluginId, keepMachineRef.current);
                keepMachineRef.current = false;
                if (view.machineId !== machineId) {
                    setMachineId(view.machineId); // runs this effect again
                    return;
                }
                if (view.pluginId !== selectedPluginId) {
                    onPluginChangeRef.current?.(view.pluginId);
                    return;
                }

                if (response.success && response.result) {
                    const data = response.result as any;
                    // Handle both formats: { files: [...] } or direct array
                    const filesArray = data.files || (Array.isArray(data) ? data : []);
                    if (filesArray && filesArray.length > 0) {
                        const allFiles: LogFileInfo[] = filesArray.map((file: any) => ({
                            path: file.path,
                            originPath: file.originPath,
                            type: file.type,
                            size: file.size,
                            modified: new Date(file.modified),
                            enabled: true,
                            readable: file.readable !== false, // Default to true if not specified
                            access: file.access,
                            server: file.server
                        }));
                        const { servers, chooseServer } = useMachinesStore.getState();
                        const shownServer = currentServerPath(servers, selectedPluginId, chosenServer);
                        // A log asked by name (search, history, link) opens the server it belongs to
                        const link = !isServerKept && servedLinkRef.current !== initialDefaultLogFile ? initialDefaultLogFile : undefined;
                        const askedPath = pendingFilePath(selectedPluginId) ?? link;
                        servedLinkRef.current = initialDefaultLogFile ?? null;
                        const askedServer = askedPath && allFiles.find((file) => file.path === askedPath)?.server;
                        if (askedServer && shownServer && askedServer !== shownServer) {
                            chooseServer(selectedPluginId, askedServer); // runs this effect again
                            return;
                        }
                        // Servers not known (list not read, plugin turned off): every log is shown
                        const isShown = (file: LogFileInfo) => !file.server || !shownServer || file.server === shownServer;
                        const mappedFiles = allFiles.filter(isShown);
                        otherServersFilesRef.current = allFiles.filter((file) => !isShown(file));
                        if (!isCancelled) {
                            setAvailableFiles(mappedFiles);
                            
                            // Priority: 1. pending file (from history redirect when switching plugin), 2. initialDefaultLogFile, 3. last file
                            let fileToLoad: { path: string; type: string } | null = null;
                            
                            try {
                                const pending = sessionStorage.getItem(PENDING_FILE_KEY);
                                if (pending) {
                                    const parsed = JSON.parse(pending) as { pluginId: string; filePath: string; logType: string };
                                    if (parsed.pluginId === selectedPluginId && parsed.filePath && parsed.logType) {
                                        sessionStorage.removeItem(PENDING_FILE_KEY);
                                        const asked = findLog(mappedFiles, parsed.filePath);
                                        if (asked) fileToLoad = { path: asked.path, type: parsed.logType };
                                    }
                                }
                            } catch {
                                sessionStorage.removeItem(PENDING_FILE_KEY);
                            }
                            
                            if (!fileToLoad && initialDefaultLogFile) {
                                const fileExists = findLog(mappedFiles, initialDefaultLogFile);
                                if (fileExists && fileExists.readable !== false && fileExists.size > 0) {
                                    fileToLoad = { path: fileExists.path, type: fileExists.type };
                                }
                            }
                            
                            if (!fileToLoad) {
                                const lastFile = loadLastFile(selectedPluginId);
                                if (lastFile) {
                                    const fileExists = findLog(mappedFiles, logKey(lastFile.filePath));
                                    if (fileExists && fileExists.readable !== false && fileExists.size > 0) {
                                        fileToLoad = { path: fileExists.path, type: fileExists.type };
                                    }
                                }
                            }
                            // Fallback: plugin-specific default access log (first-time use)
                            if (!fileToLoad && (selectedPluginId === 'npm' || selectedPluginId === 'nginx' || selectedPluginId === 'apache')) {
                                fileToLoad = getPluginDefaultAccessLog(selectedPluginId, mappedFiles);
                            }
                            
                            if (fileToLoad) {
                                setSelectedFile(null, fileToLoad.path, fileToLoad.type);
                            }
                        }
                    } else {
                        if (!isCancelled) {
                            setAvailableFiles([]);
                        }
                    }
                } else {
                    if (!isCancelled) {
                        setError(response.error?.message || t('common.errors.loadFailed'));
                        setAvailableFiles([]);
                    }
                }
            } catch (err) {
                if (!isCancelled) {
                    const errorMessage = err instanceof Error ? err.message : t('common.errors.loadFailed');
                    setError(errorMessage);
                    console.error('[LogViewerPage] Error loading files:', err);
                    // Log more details for debugging
                    if (err instanceof Error) {
                        console.error('[LogViewerPage] Error details:', {
                            message: err.message,
                            stack: err.stack,
                            pluginId: selectedPluginId,
                            url: `/api/log-viewer/plugins/${selectedPluginId}/files-direct`
                        });
                    } else {
                        console.error('[LogViewerPage] Unknown error type:', typeof err, err);
                    }
                    setAvailableFiles([]);
                }
            } finally {
                if (!isCancelled) {
                    setLoading(false);
                }
            }
        };

        loadFiles();

        return () => {
            isCancelled = true;
        };
    }, [selectedPluginId, pluginName, setLoading, setError, setSelectedFile, initialDefaultLogFile, getPluginDefaultAccessLog, machineId, chosenServer]);

    /** False once another log (or another machine) was chosen: a late answer must not be shown under its name */
    const isStillOpen = useCallback((filePath: string): boolean => {
        const current = useLogViewerStore.getState();
        return current.selectedFilePath === filePath && current.selectedPluginId === selectedPluginId;
    }, [selectedPluginId]);

    // Load raw logs (without parsing)
    const loadRawLogs = useCallback(async (filePath: string) => {
        if (!selectedPluginId) {
            console.warn('[LogViewerPage] Cannot load raw logs: no plugin selected');
            return;
        }

        try {
            setLoading(true);
            setError(null);
            setRawLogs([]);

            const response = await api.post<{ lines: string[]; totalLines: number; olderCursor: string | null }>(
                `/api/log-viewer/plugins/${selectedPluginId}/read-raw`,
                {
                    filePath,
                    maxLines: RAW_VIEW_MAX_LINES
                }
            );
            if (!isStillOpen(filePath)) return;

            if (response.success && response.result?.lines) {
                setRawLogs(response.result.lines);
                setOlderCursor(response.result.olderCursor);
            } else {
                setError(response.error?.message || t('common.errors.loadFailed'));
            }
        } catch (err) {
            if (!isStillOpen(filePath)) return;
            const errorMessage = err instanceof Error ? err.message : t('common.errors.loadFailed');
            console.error('[LogViewerPage] Exception loading raw logs:', err);
            setError(errorMessage);
        } finally {
            if (isStillOpen(filePath)) setLoading(false);
        }
    }, [selectedPluginId, setLoading, setError, isStillOpen]);

    // Load logs for selected file using direct route
    const loadLogs = useCallback(async (filePath: string, logType: string) => {
        if (!selectedPluginId) {
            console.warn('[LogViewerPage] Cannot load logs: no plugin selected');
            return;
        }

        if (!isStillOpen(filePath)) return;

        console.log('[LogViewerPage] Loading logs:', { pluginId: selectedPluginId, filePath, logType, viewMode });

        // If raw mode, load raw logs
        if (viewMode === 'raw') {
            await loadRawLogs(filePath);
            return;
        }

        try {
            setLoading(true);
            setError(null);
            // Do not reset currentPage here: pagination is client-side. Reloading
            // (auto-refresh, view toggle, or a store update) must keep the user
            // on the page they selected. Page is reset only when plugin/file changes.

            console.log('[LogViewerPage] Sending POST request to /api/log-viewer/plugins/' + selectedPluginId + '/read-direct');

            const response = await api.post<LogViewerResponse>(
                `/api/log-viewer/plugins/${selectedPluginId}/read-direct`,
                {
                    filePath,
                    logType
                }
            );

            if (!isStillOpen(filePath)) return;

            console.log('[LogViewerPage] Response received:', { success: response.success, hasResult: !!response.result, error: response.error });

            if (response.success && response.result) {
                const data = response.result;
                console.log('[LogViewerPage] Response data:', { 
                    logsCount: data.logs?.length || 0, 
                    columnsCount: Array.isArray(data.columns) ? data.columns.length : 0,
                    columns: Array.isArray(data.columns) ? data.columns : []
                });
                
                if (data.logs) {
                    const parsedLogs = data.logs.map((log) => log.parsed);
                    console.log('[LogViewerPage] Setting logs:', parsedLogs.length, 'entries');
                    // Debug: log first entry to see structure
                    if (parsedLogs.length > 0) {
                        console.log('[LogViewerPage] First log entry sample:', {
                            timestamp: parsedLogs[0].timestamp,
                            timestampType: typeof parsedLogs[0].timestamp,
                            hostname: parsedLogs[0].hostname,
                            hostnameType: typeof parsedLogs[0].hostname,
                            keys: Object.keys(parsedLogs[0])
                        });
                    }
                    setLogs(parsedLogs);
                    setOlderCursor(data.olderCursor);
                } else {
                    console.warn('[LogViewerPage] No logs in response');
                }
                
                if (data.columns) {
                    console.log('[LogViewerPage] Setting columns:', data.columns.length, 'columns');
                    setColumns(data.columns);
                } else {
                    console.warn('[LogViewerPage] No columns in response');
                }
            } else {
                const errorMsg = response.error?.message || t('common.errors.loadFailed');
                console.error('[LogViewerPage] API error:', errorMsg, response.error);
                setError(errorMsg);
            }
        } catch (err) {
            if (!isStillOpen(filePath)) return;
            const errorMessage = err instanceof Error ? err.message : t('common.errors.loadFailed');
            console.error('[LogViewerPage] Exception loading logs:', err);
            setError(errorMessage);
        } finally {
            if (isStillOpen(filePath)) setLoading(false);
        }
    }, [selectedPluginId, viewMode, setLoading, setError, setLogs, setColumns, loadRawLogs, isStillOpen]);

    // Load the lines just before the loaded ones
    const loadOlder = useCallback(async () => {
        if (!selectedPluginId || !selectedFilePath || !selectedLogType || !olderCursor) return;
        // An auto-refresh reloads the latest lines only: it would drop the older ones
        setIsAutoRefreshActive(false);
        setIsLoadingOlder(true);
        try {
            const raw = viewMode === 'raw';
            const response = await api.post<Partial<LogViewerResponse> & { lines?: string[]; error?: string }>(
                `/api/log-viewer/plugins/${selectedPluginId}/${raw ? 'read-raw' : 'read-direct'}`,
                {
                    filePath: selectedFilePath,
                    logType: selectedLogType,
                    before: olderCursor,
                    ...(raw ? { maxLines: RAW_VIEW_MAX_LINES } : {})
                }
            );
            const current = useLogViewerStore.getState();
            if (current.selectedFilePath !== selectedFilePath || current.selectedPluginId !== selectedPluginId) return;
            const result = response.result;
            if (!response.success || !result) {
                addNotification(response.error?.message || t('logViewer.loadOlderFailed'), false);
            } else if (result.error === 'LOG_CHANGED') {
                addNotification(t('logViewer.logChanged'), false);
                await loadLogs(selectedFilePath, selectedLogType);
            } else {
                const { lines = [], logs: olderLogs = [] } = result;
                if (raw) setRawLogs((loaded) => [...lines, ...loaded]);
                else setLogs([...olderLogs.map((log) => log.parsed), ...current.logs]);
                setOlderCursor(result.olderCursor ?? null);
            }
        } catch (err) {
            addNotification(err instanceof Error ? err.message : t('logViewer.loadOlderFailed'), false);
        } finally {
            setIsLoadingOlder(false);
        }
    }, [selectedPluginId, selectedFilePath, selectedLogType, olderCursor, viewMode, addNotification, t, loadLogs, setLogs]);

    // Automatically load logs when file is selected
    useEffect(() => {
        if (selectedFilePath && selectedLogType && selectedPluginId) {
            const timer = setTimeout(() => {
                void loadLogs(selectedFilePath, selectedLogType);
            }, 100);
            return () => clearTimeout(timer);
        }
    }, [selectedFilePath, selectedLogType, selectedPluginId, loadLogs]);

    const handleFileSelect = (file: LogFileInfo) => {
        // Unsubscribe from previous file if following
        if (isFollowing && selectedFilePath && selectedPluginId) {
            const fileId = `${selectedPluginId}:${selectedFilePath}`;
            unsubscribe(fileId);
            setFollowing(false);
        }
        setPage(1);
        setSelectedFile(null, file.path, file.type);
        // Save last file if remember is enabled
        if (selectedPluginId) {
            saveLastFile(selectedPluginId, file.path, file.type);
        }
        // Automatically load logs when file is selected
        setTimeout(() => {
            loadLogs(file.path, file.type);
        }, 100);
    };

    // Column value filters (module, action) belong to one file's columns: drop them on file change
    useEffect(() => {
        if (useLogViewerStore.getState().filters.fields) setFilters({ fields: undefined });
    }, [selectedFilePath, setFilters]);

    // Stable reference so children don't see a new prop identity on every
    // unrelated re-render (e.g. page change).
    const handleLogTableFiltersChange = useCallback((next: Partial<LogFiltersType>) => {
        setPage(1);
        setFilters(next);
    }, [setPage, setFilters]);

    const handleLogTablePageSizeChange = useCallback((size: number) => {
        setPageSize(size);
        setPage(1);
    }, [setPageSize, setPage]);

    const handleRefresh = useCallback(() => {
        if (selectedFilePath && selectedLogType) {
            if (isFollowing && selectedPluginId) {
                const fileId = `${selectedPluginId}:${selectedFilePath}`;
                unsubscribe(fileId);
                setFollowing(false);
            }
            setIsAutoRefreshActive(false);
            loadLogs(selectedFilePath, selectedLogType);
        }
    }, [selectedFilePath, selectedLogType, isFollowing, selectedPluginId, unsubscribe, setFollowing, loadLogs]);

    const handleToggleFollow = useCallback(() => {
        if (!selectedPluginId || !selectedFilePath || !selectedLogType) {
            return;
        }

        const fileId = `${selectedPluginId}:${selectedFilePath}`;

        if (isFollowing) {
            unsubscribe(fileId);
            setFollowing(false);
        } else {
            setIsAutoRefreshActive(false);
            subscribe(selectedPluginId, selectedFilePath, selectedLogType, true);
            setFollowing(true);
        }
    }, [selectedPluginId, selectedFilePath, selectedLogType, isFollowing, subscribe, unsubscribe, setFollowing]);

    const handleStop = useCallback(() => {
        if (isFollowing && selectedPluginId && selectedFilePath) {
            unsubscribe(`${selectedPluginId}:${selectedFilePath}`);
            setFollowing(false);
        }
        setIsAutoRefreshActive(false);
    }, [isFollowing, selectedPluginId, selectedFilePath, unsubscribe, setFollowing]);

    const handleToggleLive = useCallback(() => {
        handleToggleFollow();
    }, [handleToggleFollow]);

    const handleToggleAutoRefresh = useCallback((intervalMs: number) => {
        setAutoRefreshIntervalMs(intervalMs);
        if (isFollowing && selectedPluginId && selectedFilePath) {
            unsubscribe(`${selectedPluginId}:${selectedFilePath}`);
            setFollowing(false);
        }
        setIsAutoRefreshActive(true);
    }, [isFollowing, selectedPluginId, selectedFilePath, unsubscribe, setFollowing]);

    // Polling when liveMode === 'auto': refresh logs at autoRefreshIntervalMs (supports raw and parsed)
    useEffect(() => {
        if (liveMode !== 'auto' || !selectedFilePath || !selectedLogType || !selectedPluginId) {
            return;
        }
        const path = selectedFilePath;
        const logType = selectedLogType;
        const intervalId = setInterval(() => {
            loadLogsRef.current(path, logType);
        }, autoRefreshIntervalMs);
        return () => clearInterval(intervalId);
    }, [liveMode, selectedFilePath, selectedLogType, selectedPluginId, autoRefreshIntervalMs]);

    // Calculate log date range from logs
    const logDateRange = useMemo(() => {
        if (!logs || logs.length === 0) {
            return undefined;
        }

        const timestamps = logs
            .map(log => {
                if (log.timestamp) {
                    const date = typeof log.timestamp === 'string' ? new Date(log.timestamp) : log.timestamp;
                    return Number.isNaN(date.getTime()) ? null : date;
                }
                return null;
            })
            .filter((date): date is Date => date !== null);

        if (timestamps.length === 0) {
            return undefined;
        }

        // Avoid Math.min/max with spread: stack overflow on huge logs (e.g. 45MB)
        let minTime = Infinity;
        let maxTime = -Infinity;
        for (const d of timestamps) {
            const t = d.getTime();
            if (t < minTime) minTime = t;
            if (t > maxTime) maxTime = t;
        }
        const min = new Date(minTime);
        const max = new Date(maxTime);

        return { min, max };
    }, [logs]);

    // Get file size for selected file
    const selectedFileSize = useMemo(() => {
        if (!selectedFilePath || !availableFiles.length) {
            return undefined;
        }
        const file = availableFiles.find(f => f.path === selectedFilePath);
        return file?.size;
    }, [selectedFilePath, availableFiles]);

    // Notify parent component of plugin data changes
    // Use refs to avoid infinite loops with callbacks
    const onPluginDataChangeRef = useRef(onPluginDataChange);
    const handleFileSelectFromHeaderRef = useRef(handleFileSelectFromHeader);
    const handleRefreshRef = useRef(handleRefresh);
    const handleToggleFollowRef = useRef(handleToggleFollow);
    const handleStopRef = useRef(handleStop);
    const handleToggleLiveRef = useRef(handleToggleLive);
    const handleToggleAutoRefreshRef = useRef(handleToggleAutoRefresh);
    const loadLogsRef = useRef(loadLogs);
    const viewModeRef = useRef(viewMode);
    const selectedFilePathRef = useRef(selectedFilePath);
    const selectedLogTypeRef = useRef(selectedLogType);

    // Update refs when values change
    useEffect(() => {
        onPluginDataChangeRef.current = onPluginDataChange;
        handleFileSelectFromHeaderRef.current = handleFileSelectFromHeader;
        handleRefreshRef.current = handleRefresh;
        handleToggleFollowRef.current = handleToggleFollow;
        handleStopRef.current = handleStop;
        handleToggleLiveRef.current = handleToggleLive;
        handleToggleAutoRefreshRef.current = handleToggleAutoRefresh;
        loadLogsRef.current = loadLogs;
        viewModeRef.current = viewMode;
        selectedFilePathRef.current = selectedFilePath;
        selectedLogTypeRef.current = selectedLogType;
    }, [onPluginDataChange, handleFileSelectFromHeader, handleRefresh, handleToggleFollow, handleStop, handleToggleLive, handleToggleAutoRefresh, loadLogs, viewMode, selectedFilePath, selectedLogType]);

    // Notify header when plugin data changes (separated from file loading to avoid loops)
    useEffect(() => {
        if (!onPluginDataChangeRef.current || !selectedPluginId) {
            return;
        }

        onPluginDataChangeRef.current({
            pluginId: selectedPluginId,
            pluginName,
            availableFiles,
            selectedFilePath: selectedFilePath || undefined,
            machineId,
            onMachineChange: changeMachine,
            onFileSelect: handleFileSelectFromHeaderRef.current,
            filters: filters as LogFiltersType,
            onFiltersChange: setFilters as (filters: Partial<LogFiltersType>) => void,
            logType: selectedLogType || undefined,
            osType: selectedPluginId === 'host-system' ? osType : undefined,
            isConnected,
            viewMode,
            onRefresh: handleRefreshRef.current,
            onToggleViewMode: () => {
                const newMode = viewModeRef.current === 'parsed' ? 'raw' : 'parsed';
                setViewMode(newMode);
                setPage(1);
                if (selectedFilePathRef.current && selectedLogTypeRef.current) {
                    setTimeout(() => {
                        loadLogsRef.current(selectedFilePathRef.current!, selectedLogTypeRef.current!);
                    }, 100);
                }
            },
            logDateRange,
            liveMode,
            onStop: handleStopRef.current,
            onToggleLive: handleToggleLiveRef.current,
            onToggleAutoRefresh: handleToggleAutoRefreshRef.current,
            autoRefreshIntervalMs
        });
    }, [selectedPluginId, pluginName, availableFiles, selectedFilePath, machineId, changeMachine, selectedLogType, filters, setFilters, osType, isFollowing, isAutoRefreshActive, isConnected, viewMode, logDateRange, setViewMode, liveMode, autoRefreshIntervalMs]);

    const excludedIpsList = useMemo(() => {
        if (!selectedPluginId || !LOG_PLUGINS_WITH_IP_FILTER.includes(selectedPluginId)) return [];
        const plugin = plugins.find((p) => p.id === selectedPluginId);
        return parseExcludedIps(plugin?.settings?.excludedIps);
    }, [selectedPluginId, plugins]);

    // Filter logs based on active filters and optional excluded IPs
    const filteredLogs = useMemo(() => {
        let result = logs;
        if (filters && Object.keys(filters).length > 0) {
            result = logs.filter((log) => {
            // Search filter
            if (filters.search) {
                const searchLower = filters.search.toLowerCase();
                const logString = JSON.stringify(log).toLowerCase();
                if (!logString.includes(searchLower)) {
                    return false;
                }
            }

            // Level filter
            if (filters.level) {
                const levels = Array.isArray(filters.level) ? filters.level : [filters.level];
                const logLevel = String(log.level || '').toLowerCase();
                if (!levels.some(l => logLevel === l.toLowerCase())) {
                    return false;
                }
            }

            // Date range filter
            if (filters.dateFrom || filters.dateTo) {
                const logDate = log.timestamp ? new Date(log.timestamp) : null;
                if (!logDate) return false;
                if (filters.dateFrom && logDate < filters.dateFrom) return false;
                if (filters.dateTo && logDate > filters.dateTo) return false;
            }

            // HTTP code filter
            if (filters.httpCode && filters.httpCode.length > 0) {
                const logCode = Number(log.status || log.statusCode || log.code || 0);
                if (!filters.httpCode.includes(logCode)) {
                    return false;
                }
            }

            // HTTP method filter
            if (filters.httpMethod && filters.httpMethod.length > 0) {
                const logMethod = String(log.method || log.httpMethod || '').toUpperCase();
                if (!filters.httpMethod.some(m => logMethod === m.toUpperCase())) {
                    return false;
                }
            }

            // Per-column value filters (module, action...)
            if (filters.fields) {
                for (const [col, values] of Object.entries(filters.fields)) {
                    if (values && values.length > 0 && !values.includes(String(log[col] ?? '').trim())) {
                        return false;
                    }
                }
            }

            // Unparsed logs filter (hide unparsed logs if showUnparsed is false)
            if (filters.showUnparsed === false) {
                if (log.isParsed === false) return false;
            }

            return true;
        });
        }

        if (excludedIpsList.length > 0 && !showExcludedIps) {
            result = result.filter((log) => !isLogExcludedByIp(log as Record<string, unknown>, excludedIpsList));
        }
        return result;
    }, [logs, filters, excludedIpsList, showExcludedIps]);

    const logsForLogTable = useMemo(() => filteredLogs as LogEntry[], [filteredLogs]);

    const logTableFilters = useMemo((): LogFiltersType | undefined => {
        if (!filters) return undefined;
        const level = filters.level;
        return {
            ...filters,
            level: level === undefined ? undefined : Array.isArray(level) ? level : [level],
        };
    }, [filters]);

    const hiddenByIpCount = useMemo(() => {
        if (excludedIpsList.length === 0) return 0;
        return logs.filter((log) => isLogExcludedByIp(log as Record<string, unknown>, excludedIpsList)).length;
    }, [logs, excludedIpsList]);

    // Count of unique IPs in the current logs that match the excluded list (for the badge label)
    const hiddenUniqueIpCount = useMemo(() => {
        if (excludedIpsList.length === 0) return 0;
        const seen = new Set<string>();
        for (const log of logs) {
            if (isLogExcludedByIp(log as Record<string, unknown>, excludedIpsList)) {
                const ip = getLogEntryIp(log as Record<string, unknown>);
                if (ip) seen.add(ip);
            }
        }
        return seen.size;
    }, [logs, excludedIpsList]);

    const handleAddIpToFilter = useCallback((ip: string) => {
        setAddIpModal(ip);
    }, []);

    const handleConfirmAddIpToFilter = useCallback(async () => {
        if (!addIpModal || !selectedPluginId || !LOG_PLUGINS_WITH_IP_FILTER.includes(selectedPluginId)) {
            setAddIpModal(null);
            return;
        }
        const plugin = plugins.find((p) => p.id === selectedPluginId);
        if (!plugin?.settings) {
            setAddIpModal(null);
            return;
        }
        const current = (plugin.settings as Record<string, unknown>).excludedIps;
        const list = Array.isArray(current) ? [...(current as string[])] : [];
        if (!list.includes(addIpModal)) list.push(addIpModal);
        const newSettings = { ...plugin.settings, excludedIps: list } as Record<string, unknown>;
        await updatePluginConfig(selectedPluginId, { settings: newSettings });
        await fetchPlugins();
        setAddIpModal(null);
    }, [addIpModal, selectedPluginId, plugins, updatePluginConfig, fetchPlugins]);

    // Remove an IP directly from the excluded list (no confirmation modal — quick toggle)
    const handleRemoveIpFromFilter = useCallback(async (ip: string) => {
        if (!selectedPluginId || !LOG_PLUGINS_WITH_IP_FILTER.includes(selectedPluginId)) return;
        const plugin = plugins.find((p) => p.id === selectedPluginId);
        if (!plugin?.settings) return;
        const current = (plugin.settings as Record<string, unknown>).excludedIps;
        // Normalize existing value to an array, then drop `ip`.
        // parseExcludedIps handles both string and array inputs.
        const existing = parseExcludedIps(current);
        const list = existing.filter((x) => x !== ip);
        const newSettings = { ...plugin.settings, excludedIps: list } as Record<string, unknown>;
        await updatePluginConfig(selectedPluginId, { settings: newSettings });
        await fetchPlugins();
    }, [selectedPluginId, plugins, updatePluginConfig, fetchPlugins]);

    const excludedIpsSet = useMemo(() => new Set(excludedIpsList), [excludedIpsList]);

    const totalRawPages = Math.max(1, Math.ceil(rawLogs.length / pageSize));
    const goToRawPage = (newPage: number) => {
        const clamped = Math.max(1, Math.min(totalRawPages, newPage));
        setPage(clamped);
    };
    const rawPagBtn = 'px-2 py-1 rounded border border-cyan-500/40 bg-[#0f1a1f] text-cyan-300 hover:bg-cyan-500/10 hover:border-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-xs font-semibold';
    const rawPagAccent = 'text-cyan-400 font-semibold';
    const rawPaginationControls = rawLogs.length > pageSize ? (
        <div className="flex items-center gap-1">
            <button
                onClick={() => goToRawPage(1)}
                disabled={currentPage === 1}
                className={rawPagBtn}
                title={t('logViewer.firstPage')}
            >
                «
            </button>
            <button
                onClick={() => goToRawPage(currentPage - 1)}
                disabled={currentPage === 1}
                className={rawPagBtn}
                title={t('logViewer.previousPage')}
            >
                ←
            </button>
            <span className="px-3 py-1 text-xs text-gray-200 bg-[#1a1a1a] border border-gray-700 rounded">
                Page <span className={rawPagAccent}>{currentPage}</span> / {totalRawPages}
            </span>
            <button
                onClick={() => goToRawPage(currentPage + 1)}
                disabled={currentPage >= totalRawPages}
                className={rawPagBtn}
                title={t('logViewer.nextPage')}
            >
                →
            </button>
            <button
                onClick={() => goToRawPage(totalRawPages)}
                disabled={currentPage >= totalRawPages}
                className={rawPagBtn}
                title={t('logViewer.lastPage')}
            >
                »
            </button>
        </div>
    ) : null;

    return (
        <div className="min-h-screen bg-[#050505] p-4 md:p-6 max-w-full">

            {/* Contenu principal (fichier sélectionné) */}
            {selectedPluginId && availableFiles.length > 0 && (
                <div className="mb-6">
                    {isLoading ? (
                        <div className="text-theme-secondary p-8 text-center">{t('common.loadingFiles')}</div>
                    ) : (
                        <div className="space-y-6">
                            {selectedFilePath ? (
                                <>
                                    {olderCursor && (
                                        <OlderLinesBar
                                            loadedCount={viewMode === 'raw' ? rawLogs.length : logs.length}
                                            isLoading={isLoadingOlder}
                                            onLoadOlder={() => { void loadOlder(); }}
                                        />
                                    )}
                                    {/* Raw View Mode */}
                                    {viewMode === 'raw' ? (
                                        <div className="bg-[#121212] border border-gray-800 rounded-xl overflow-hidden">
                                            {isLoading ? (
                                                <div className="p-12 text-center">
                                                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cyan-500 mx-auto mb-4"></div>
                                                    <div className="text-gray-400">{t('common.loading')}</div>
                                                </div>
                                            ) : rawLogs.length > 0 ? (
                                                <>
                                                    <div className="bg-[#0a0a0a] border-b border-gray-800 px-4 py-3 flex items-center justify-between flex-wrap gap-4">
                                                        <span className="text-xs text-gray-400">
                                                            {t('logViewer.rawLines', { count: rawLogs.length })} ({t('logViewer.pageOf', { current: currentPage, total: totalRawPages })})
                                                        </span>
                                                        <div className="flex items-center gap-3 text-xs text-gray-400 flex-wrap">
                                                            {rawPaginationControls}
                                                            <div className="flex items-center gap-2">
                                                                <span>{t('logViewer.perPage')}</span>
                                                                <select
                                                                    value={pageSize}
                                                                    onChange={(e) => {
                                                                        const newSize = Number.parseInt(e.target.value, 10);
                                                                        setPageSize(newSize);
                                                                        setPage(1);
                                                                    }}
                                                                    className="px-2 py-1 bg-[#121212] border border-gray-700 rounded text-gray-300 text-xs focus:outline-none focus:ring-2 focus:ring-cyan-500"
                                                                >
                                                                    <option value={50}>50</option>
                                                                    <option value={100}>100</option>
                                                                    <option value={250}>250</option>
                                                                    <option value={500}>500</option>
                                                                    <option value={1000}>1000</option>
                                                                </select>
                                                            </div>
                                                        </div>
                                                    </div>
                                                    {/* Scroll area: viewport minus margin (header + padding + bars ~15rem), min 400px for small screens */}
                                                    <div className="min-h-[400px] h-[calc(100vh-15rem)] overflow-y-auto">
                                                        <pre className="p-4 text-xs font-mono text-gray-300 whitespace-pre-wrap break-words">
                                                            {rawLogs.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((line, index) => (
                                                                <div key={index} className="mb-1">
                                                                    {/* The line number is only known once the start of the log is loaded */}
                                                                    {!olderCursor && (
                                                                        <span className="text-gray-500 mr-3 select-none">{((currentPage - 1) * pageSize + index + 1).toString().padStart(6, ' ')}</span>
                                                                    )}
                                                                    <span>{line}</span>
                                                                </div>
                                                            ))}
                                                        </pre>
                                                    </div>
                                                    {/* Pagination for raw logs (bottom — high visibility) */}
                                                    {rawLogs.length > pageSize && (
                                                        <div className="px-4 py-4 bg-[#0d1518] border-t-2 border-cyan-500/40 flex items-center justify-between flex-wrap gap-4 shadow-[0_-4px_12px_-4px_rgba(34,211,238,0.15)]">
                                                            <div className="text-xs text-gray-300">
                                                                <span className={rawPagAccent}>{t('logViewer.rawLines', { count: rawLogs.length })}</span> · {t('logViewer.pageOf', { current: currentPage, total: totalRawPages })}
                                                            </div>
                                                            {rawPaginationControls}
                                                        </div>
                                                    )}
                                                </>
                                            ) : (
                                                <div className="p-12 text-center">
                                                    <div className="text-gray-500 text-lg mb-2">{t('logViewer.noRaw')}</div>
                                                    <div className="text-gray-600 text-sm">{t('logViewer.rawHere')}</div>
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        /* Parsed View Mode */
                                        columns.length > 0 ? (
                                            <div className="bg-[#121212] border border-gray-800 rounded-xl overflow-hidden">
                                                <LogTable
                                                    logs={logsForLogTable}
                                                    columns={columns}
                                                    logType={selectedLogType || 'syslog'}
                                                    isLoading={isLoading}
                                                    filteredCount={logs.length - filteredLogs.length}
                                                    totalLogsCount={logs.length}
                                                    currentPage={currentPage}
                                                    selectedFilePath={selectedFilePath}
                                                    pageSize={pageSize}
                                                    onPageChange={setPage}
                                                    onPageSizeChange={handleLogTablePageSizeChange}
                                                    filters={logTableFilters}
                                                    onFiltersChange={handleLogTableFiltersChange}
                                                    logDateRange={logDateRange}
                                                    pluginId={selectedPluginId || undefined}
                                                    fileSize={selectedFileSize}
                                                    ipFilterHiddenCount={excludedIpsList.length > 0 ? hiddenUniqueIpCount : 0}
                                                    ipFilterHiddenLinesCount={excludedIpsList.length > 0 ? hiddenByIpCount : 0}
                                                    showExcludedIps={showExcludedIps}
                                                    onToggleIpFilter={excludedIpsList.length > 0 ? () => setShowExcludedIps((v) => !v) : undefined}
                                                    onAddIpToFilter={selectedPluginId && LOG_PLUGINS_WITH_IP_FILTER.includes(selectedPluginId) ? handleAddIpToFilter : undefined}
                                                    onRemoveIpFromFilter={selectedPluginId && LOG_PLUGINS_WITH_IP_FILTER.includes(selectedPluginId) ? handleRemoveIpFromFilter : undefined}
                                                    excludedIpsSet={excludedIpsSet}
                                                    onIpDetails={(ip: string) => setDetailIp(ip)}
                                                    bannedIpsMap={bannedIpsMap}
                                                    osType={selectedPluginId === 'host-system' ? osType : undefined}
                                                    allLogs={logs as LogEntry[]}
                                                />
                                            </div>
                                        ) : (
                                            <div className="bg-[#121212] border border-gray-800 rounded-xl p-12 text-center">
                                                <div className="text-gray-500 text-lg mb-2">{t('logViewer.noColumn')}</div>
                                                <div className="text-gray-600 text-sm">{t('logViewer.columnsLater')}</div>
                                                <button
                                                    onClick={() => setViewMode('raw')}
                                                    className="mt-4 px-4 py-2 bg-purple-500/20 border border-purple-500/50 text-purple-400 rounded-lg hover:bg-purple-500/30 transition-colors"
                                                >
                                                    {t('logViewer.showRaw')}
                                                </button>
                                            </div>
                                        )
                                    )}
                                </>
                            ) : (
                                <div className="flex items-center justify-center bg-[#121212] border border-gray-800 rounded-xl p-12">
                                    <div className="text-center">
                                        <div className="text-gray-500 text-lg mb-2">{t('logFiles.noneSelected')}</div>
                                        <div className="text-gray-600 text-sm">{t('logFiles.pickInHeader')}</div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Error Display */}
            {error && (
                <div className="mb-6 p-4 bg-red-500/10 border border-red-500/50 text-red-400 rounded-xl">
                    <div className="font-semibold mb-1">{t('common.error')}</div>
                    <div className="text-sm">{error}</div>
                </div>
            )}

            {/* Empty State */}
            {!selectedPluginId && (
                <div className="text-center p-12 bg-theme-tertiary rounded-lg border border-theme-border">
                    <p className="text-theme-secondary">
                        {t('logViewer.pickPlugin')}
                    </p>
                </div>
            )}

            {/* Modal: IP details */}
            {detailIp && (
                <IpPanel
                    ip={detailIp}
                    baseUrl={banviewrStatus?.configured ? banviewrStatus.url : null}
                    onClose={() => { setDetailIp(null); fetchBannedIps(); }}
                />
            )}

            {/* Modal: Add IP to excluded list */}
            {addIpModal && createPortal(
                <div
                    className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
                    onClick={(e) => { if (e.target === e.currentTarget) setAddIpModal(null); }}
                    onKeyDown={(e) => { if (e.key === 'Escape') setAddIpModal(null); }}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="add-ip-modal-title"
                    tabIndex={-1}
                >
                    <div
                        className="bg-[#121212] border border-gray-700 rounded-2xl shadow-2xl max-w-md w-full overflow-hidden"
                    >
                        <div className="px-6 py-4 border-b border-gray-800 flex items-center justify-between">
                            <h2 id="add-ip-modal-title" className="text-lg font-semibold text-white">
                                {t('logViewer.addIpToFilterTitle')}
                            </h2>
                            <button
                                type="button"
                                onClick={() => setAddIpModal(null)}
                                className="p-2 rounded-lg hover:bg-gray-700/50 text-gray-400 hover:text-white transition-colors"
                                aria-label={t('logViewer.addIpToFilterCancel')}
                            >
                                <X size={20} />
                            </button>
                        </div>
                        <div className="p-6">
                            <p className="text-sm text-gray-300 leading-relaxed">
                                {t('logViewer.addIpToFilterMessage', { ip: addIpModal })}
                            </p>
                        </div>
                        <div className="px-6 pb-6 flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setAddIpModal(null)}
                                className="px-4 py-2 rounded-lg border border-gray-600 text-gray-300 hover:bg-gray-800 transition-colors"
                            >
                                {t('logViewer.addIpToFilterCancel')}
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmAddIpToFilter}
                                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-medium transition-colors"
                            >
                                {t('logViewer.addIpToFilterConfirm')}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
}
