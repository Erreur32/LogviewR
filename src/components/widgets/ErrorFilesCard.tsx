/**
 * Error Files panel (body of the Analysis page, /analysis)
 *
 * Displays log files with the most errors (error logs only). The scan starts when the
 * card mounts, so it lives on its own page and no longer slows the dashboard down.
 * Fetches GET /api/log-viewer/error-summary and shows file name, path, error count,
 * and unique error samples grouped by severity.
 */

import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, RefreshCw, ChevronDown, ChevronRight, ExternalLink, X, Settings, Search, Server } from 'lucide-react';
import { api } from '../../api/client';
import { getPluginIcon } from '../../utils/pluginIcons';
import { DomainInitial } from '../ui/DomainInitial';
import { MachineBadge } from '../ui/MachineBadge';
import { ErrorFileDetailsModal } from './ErrorFileDetails';
import { formatBytes } from '../../utils/constants';
import { displayPath, logFileName } from '../../utils/logPath';
import { isOnMachine } from '../../stores/machinesStore';

/** One step of the scan, as the server names it (errorSummaryService) */
interface ErrorSummaryStep {
    step: string;
    pluginId: string;
    filePath?: string;
    size?: number;
    count?: number;
}

export interface UniqueErrorSample {
    message: string;
    level: string;
    count: number;
}

export interface ErrorFileSummary {
    pluginId: string;
    filePath: string;
    fileName: string;
    fileSizeBytes?: number;
    logType: string;
    errorCount: number;
    count4xx?: number;
    count5xx?: number;
    count3xx?: number;
    countErrorTag?: number;
    countWarnTag?: number;
    uniqueErrorsBySeverity: {
        error: UniqueErrorSample[];
        warn: UniqueErrorSample[];
        info: UniqueErrorSample[];
        debug: UniqueErrorSample[];
    };
    topErrors: UniqueErrorSample[];
    suspiciousFindings?: SuspiciousFinding[];
    /** Web logs: site domain (and Apache ServerAlias names) */
    domain?: string;
    aliases?: string[];
    /** System logs, and logs of another machine: name of the machine */
    machine?: string;
    /** Single-file analysis kept only the newest lines (their number) */
    analyzedLastLines?: number;
}

/** 403/401, injection-pattern, and bruteforce findings (access log plugins only, when securityCheckEnabled). */
export interface SuspiciousFinding {
    category: string;
    count: number;
    sample: string;
}

/** Reported when a file could not be read or parsed (I/O or parse error). */
export interface AnalysisErrorEntry {
    pluginId: string;
    filePath: string;
    fileName: string;
    errorMessage: string;
}

/** File excluded from batch analysis because too large (user can analyze individually). */
export interface SkippedLargeFile {
    pluginId: string;
    filePath: string;
    fileName: string;
    sizeBytes: number;
}

export interface ErrorSummaryResult {
    enabled: boolean;
    files: ErrorFileSummary[];
    analysisErrors?: AnalysisErrorEntry[];
    skippedLargeFiles?: SkippedLargeFile[];
    enabledPlugins?: string[];
    fromCache?: boolean;
    cacheAgeMs?: number;
    /** When the scan behind this result ran (client clock, from cacheAgeMs). */
    scannedAt?: number;
}

interface ErrorFilesCardProps {
    /** Machine whose logs are shown, or ALL_MACHINES; the scan covers them all */
    machineId: string;
    onOpenFile: (pluginId: string, filePath: string, logType: string) => void;
    onNavigateToAnalysis?: () => void;
    osType?: string;
}

const WEB_PLUGINS = ['apache', 'nginx', 'npm'];
const PLUGIN_ORDER = ['host-system', 'apache', 'npm', 'nginx'];
/** When progress list has more than this many steps, show collapsed with expand toggle (no scroll). */
const PROGRESS_COLLAPSE_THRESHOLD = 5;

export const ErrorFilesCard: React.FC<ErrorFilesCardProps> = ({ machineId, onOpenFile, onNavigateToAnalysis, osType }) => {
    const { t } = useTranslation();
    const [summary, setSummary] = useState<ErrorSummaryResult | null>(null);
    const data = useMemo(() => summary && {
        ...summary,
        files: summary.files.filter((f) => isOnMachine(f.filePath, machineId)),
        analysisErrors: summary.analysisErrors?.filter((f) => isOnMachine(f.filePath, machineId)),
        skippedLargeFiles: summary.skippedLargeFiles?.filter((f) => isOnMachine(f.filePath, machineId))
    }, [summary, machineId]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    /** File whose details modal is open (click on a row) */
    const [detailsFile, setDetailsFile] = useState<ErrorFileSummary | null>(null);
    const closeDetails = useCallback(() => setDetailsFile(null), []);
    const effectRunRef = useRef(0);
    const [progressSteps, setProgressSteps] = useState<ErrorSummaryStep[]>([]);
    const [progressListCollapsed, setProgressListCollapsed] = useState(true);
    const [enableMorePluginsDismissed, setEnableMorePluginsDismissed] = useState(() => !!sessionStorage.getItem('dashboard.enableMorePluginsDismissed'));
    const [analyzingFilePath, setAnalyzingFilePath] = useState<string | null>(null);
    const [allAnalyzedFiles, setManuallyAnalyzedFiles] = useState<ErrorFileSummary[]>([]);
    const manuallyAnalyzedFiles = useMemo(() => allAnalyzedFiles.filter((f) => isOnMachine(f.filePath, machineId)), [allAnalyzedFiles, machineId]);
    const [skippedLargeCollapsed, setSkippedLargeCollapsed] = useState(true);
    const [analyzeFeedback, setAnalyzeFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
    const [analyzingAllLarge, setAnalyzingAllLarge] = useState(false);

    const ERROR_SUMMARY_TIMEOUT_MS = 170000; // 2m50, under proxy 3min

    const fetchSummary = useCallback(async (forceRescan = false) => {
        const isDev = import.meta.env.DEV;
        if (isDev) {
            console.log('[ErrorFilesCard] Fetching GET /api/log-viewer/error-summary...', forceRescan ? '(cache invalidated first)' : '');
        }
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), ERROR_SUMMARY_TIMEOUT_MS);
        try {
            setIsLoading(true);
            setError(null);
            if (forceRescan) {
                await api.post('/api/log-viewer/error-summary/invalidate');
            }
            const response = await api.get<ErrorSummaryResult>('/api/log-viewer/error-summary', { signal: controller.signal });
            if (isDev) {
                console.log('[ErrorFilesCard] Response:', response?.success ? `success, files: ${(response.result?.files?.length ?? 0)}` : response);
            }
            if (response.success && response.result) {
                const res = response.result as ErrorSummaryResult;
                setSummary({
                enabled: res.enabled !== false,
                files: res.files ?? [],
                analysisErrors: res.analysisErrors ?? [],
                skippedLargeFiles: res.skippedLargeFiles ?? [],
                enabledPlugins: res.enabledPlugins ?? [],
                fromCache: res.fromCache,
                cacheAgeMs: res.cacheAgeMs ?? 0,
                scannedAt: Date.now() - (res.cacheAgeMs ?? 0)
            });
            } else {
                setError(response.error?.message ?? t('dashboard.errorSummaryFailed'));
            }
        } catch (err) {
            if (isDev) {
                console.warn('[ErrorFilesCard] Request failed:', err);
            }
            const isAbort = err instanceof Error && err.name === 'AbortError';
            setError(isAbort
                ? t('dashboard.errorSummaryTimeout')
                : (err instanceof Error ? err.message : t('dashboard.errorSummaryFailed')));
        } finally {
            clearTimeout(timeoutId);
            setIsLoading(false);
        }
    }, [t]);

    const analyzeSingleFile = useCallback(async (pluginId: string, filePath: string) => {
        setAnalyzingFilePath(filePath);
        setAnalyzeFeedback(null);
        try {
            const res = await api.post<ErrorFileSummary>('/api/log-viewer/error-summary/analyze-file', { pluginId, filePath });
            if (res.success && res.result) {
                setManuallyAnalyzedFiles((prev) => {
                    const filtered = prev.filter((f) => f.filePath !== filePath);
                    return [...filtered, res.result!];
                });
                setAnalyzeFeedback({ type: 'success', message: t('dashboard.errorSummaryAnalyzeSuccess') });
            } else {
                const raw = (res as { error?: string | { message?: string } }).error;
                const errMsg = typeof raw === 'string' ? raw : raw?.message ?? 'Unknown error';
                setAnalyzeFeedback({ type: 'error', message: t('dashboard.errorSummaryAnalyzeError', { message: errMsg }) });
            }
        } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err ?? 'Unknown error');
            setAnalyzeFeedback({ type: 'error', message: t('dashboard.errorSummaryAnalyzeError', { message: errMsg }) });
        } finally {
            setAnalyzingFilePath(null);
            setTimeout(() => setAnalyzeFeedback(null), 4500);
        }
    }, [t]);

    const analyzeAllSkippedLarge = useCallback(async () => {
        if (!data?.skippedLargeFiles || data.skippedLargeFiles.length === 0) {
            return;
        }
        const analyzedPaths = new Set(manuallyAnalyzedFiles.map((f) => `${f.pluginId}:${f.filePath}`));
        const targets = data.skippedLargeFiles.filter(
            (f) => !analyzedPaths.has(`${f.pluginId}:${f.filePath}`)
        );
        if (targets.length === 0) {
            return;
        }
        setAnalyzingAllLarge(true);
        setAnalyzeFeedback(null);
        let successCount = 0;
        let errorCount = 0;
        try {
            for (const f of targets) {
                setAnalyzingFilePath(f.filePath);
                try {
                    const res = await api.post<ErrorFileSummary>('/api/log-viewer/error-summary/analyze-file', {
                        pluginId: f.pluginId,
                        filePath: f.filePath
                    });
                    if (res.success && res.result) {
                        successCount++;
                        setManuallyAnalyzedFiles((prev) => {
                            const filtered = prev.filter((x) => x.filePath !== f.filePath);
                            return [...filtered, res.result!];
                        });
                    } else {
                        errorCount++;
                    }
                } catch {
                    errorCount++;
                }
            }
        } finally {
            setAnalyzingFilePath(null);
            setAnalyzingAllLarge(false);
        }
        if (successCount > 0 && errorCount === 0) {
            setAnalyzeFeedback({
                type: 'success',
                message: t('dashboard.errorSummaryAnalyzeAllLargeSuccess', { count: successCount })
            });
        } else if (successCount > 0 && errorCount > 0) {
            setAnalyzeFeedback({
                type: 'error',
                message: t('dashboard.errorSummaryAnalyzeAllLargePartial', { success: successCount, failed: errorCount })
            });
        } else {
            setAnalyzeFeedback({
                type: 'error',
                message: t('dashboard.errorSummaryAnalyzeAllLargeError')
            });
        }
        setTimeout(() => setAnalyzeFeedback(null), 4500);
    }, [data, manuallyAnalyzedFiles, t]);

    // Poll progress while loading so user sees which files are being scanned
    useEffect(() => {
        if (!isLoading || data !== null) return;
        setProgressSteps([]);
        const poll = () => {
            api.get<{ steps: ErrorSummaryStep[] }>('/api/log-viewer/error-summary/progress')
                .then((res) => {
                    if (res.success && res.result?.steps?.length) {
                        setProgressSteps(res.result.steps);
                    }
                })
                .catch(() => {});
        };
        poll();
        const intervalId = setInterval(poll, 800);
        return () => clearInterval(intervalId);
    }, [isLoading, data]);

    // Defer fetch so only the latest effect run actually fetches (avoids double GET in Strict Mode).
    useEffect(() => {
        const run = ++effectRunRef.current;
        const timeoutId = setTimeout(() => {
            if (effectRunRef.current !== run) return;
            fetchSummary();
        }, 0);
        return () => {
            effectRunRef.current = -1;
            clearTimeout(timeoutId);
        };
    }, [fetchSummary]);


    // When scan is disabled in settings, do not show the card at all (options kept in DB).
    if (data && data.enabled === false) {
        return null;
    }

    if (isLoading && !data) {
        return (
            <div className="bg-theme-tertiary rounded-xl border border-theme-border overflow-hidden">
                <div className="p-8 flex flex-col items-center justify-center gap-4">
                    <RefreshCw size={28} className="animate-spin text-cyan-500 shrink-0" />
                    {progressSteps.length > 0 ? (
                        <div className="w-full rounded-lg bg-theme-primary/50 border border-theme-border p-3 text-left">
                            <p className="text-xs text-gray-500 mb-2">{t('dashboard.errorSummaryProgressTitle')}</p>
                            {(() => {
                                const showCollapse = progressSteps.length > PROGRESS_COLLAPSE_THRESHOLD;
                                const visibleSteps = showCollapse && progressListCollapsed
                                    ? progressSteps.slice(0, PROGRESS_COLLAPSE_THRESHOLD)
                                    : progressSteps;
                                const hiddenCount = progressSteps.length - visibleSteps.length;
                                return (
                                    <>
                                        <ul className="space-y-1 text-sm text-gray-300 font-mono">
                                            {visibleSteps.map((step, i) => {
                                                const name = step.filePath ? logFileName(step.filePath) : step.pluginId;
                                                const details = [
                                                    step.size ? formatBytes(step.size) : '',
                                                    step.step === 'done' ? t('dashboard.errorSummarySteps.errors', { count: step.count }) : '',
                                                ].filter(Boolean).join(', ');
                                                return (
                                                    <li key={i} className="truncate" title={step.filePath ? displayPath(step.filePath) : undefined}>
                                                        {t(`dashboard.errorSummarySteps.${step.step}`, { name, count: step.count })}
                                                        {details && <span className="text-yellow-400"> ({details})</span>}
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                        {showCollapse && (
                                            <button
                                                type="button"
                                                onClick={() => setProgressListCollapsed((c) => !c)}
                                                className="mt-2 flex items-center gap-1 text-xs text-cyan-500 hover:text-cyan-400"
                                            >
                                                {progressListCollapsed ? (
                                                    <>
                                                        <ChevronRight size={14} />
                                                        {t('dashboard.errorSummaryExpand')}
                                                        {hiddenCount > 0 && ` (${hiddenCount})`}
                                                    </>
                                                ) : (
                                                    <>
                                                        <ChevronDown size={14} />
                                                        {t('dashboard.errorSummaryCollapse')}
                                                    </>
                                                )}
                                            </button>
                                        )}
                                        <p className="text-xs text-gray-500 mt-2">{t('dashboard.errorSummaryProgressHint')}</p>
                            <p className="text-xs text-cyan-400/80 mt-1">{t('dashboard.errorSummaryCountWhenDone')}</p>
                                    </>
                                );
                            })()}
                        </div>
                    ) : (
                        <p className="text-sm text-gray-400 text-center animate-pulse">
                            {t('dashboard.errorSummaryLoadingStep1')}
                        </p>
                    )}
                </div>
            </div>
        );
    }

    const totalErrors = (data?.files ?? []).reduce((s, f) => s + f.errorCount, 0) + manuallyAnalyzedFiles.reduce((s, f) => s + f.errorCount, 0);

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-gray-400">
                    {data?.files?.length || manuallyAnalyzedFiles.length
                        ? t('dashboard.errorSummaryErrorsFound', { count: totalErrors })
                        : t('dashboard.errorSummarySubtitle')}
                    {data?.scannedAt != null && (
                        <span className="ml-2 text-gray-500" title={t('dashboard.errorSummaryCacheHint')}>
                            · {t('dashboard.errorSummaryLastScan', { time: new Date(data.scannedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) })}
                        </span>
                    )}
                </p>
                <button
                    type="button"
                    onClick={() => fetchSummary(true)}
                    disabled={isLoading}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg border border-theme-border hover:bg-theme-secondary text-sm text-gray-300 hover:text-theme-primary transition-colors disabled:opacity-50 shrink-0"
                >
                    <RefreshCw size={16} className={isLoading ? 'animate-spin' : ''} />
                    {t('dashboard.refreshErrorSummary')}
                </button>
            </div>
            {/* Dismissible message: only system logs by default, link to enable Apache/Nginx/NPM */}
            {!enableMorePluginsDismissed && onNavigateToAnalysis && data?.enabledPlugins && (
                (() => {
                    const hasWebPlugins = data.enabledPlugins.some((id) => WEB_PLUGINS.includes(id));
                    if (hasWebPlugins) return null;
                    return (
                        <div className="relative text-xs text-cyan-400/90 bg-cyan-500/10 border border-cyan-500/30 rounded-lg px-3 py-2 pr-10">
                            <p>{t('dashboard.errorSummaryEnableMorePlugins')}</p>
                            <button
                                type="button"
                                onClick={onNavigateToAnalysis}
                                className="mt-2 flex items-center gap-1.5 text-cyan-400 hover:text-cyan-300 font-medium"
                            >
                                <Settings size={14} />
                                {t('dashboard.errorSummaryEnableMorePluginsLink')}
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    sessionStorage.setItem('dashboard.enableMorePluginsDismissed', '1');
                                    setEnableMorePluginsDismissed(true);
                                }}
                                className="absolute right-2 top-2 p-1 rounded hover:bg-cyan-500/20 text-cyan-400/80 hover:text-cyan-300 transition-colors"
                                title={t('common.close')}
                            >
                                <X size={16} />
                            </button>
                        </div>
                    );
                })()
            )}
            <div className="bg-theme-tertiary rounded-xl border border-theme-border p-4">
                {error && (
                    <div className="mb-4 py-2 px-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
                        {error}
                    </div>
                )}
                {analyzeFeedback && (
                    <div
                        className={`mb-4 py-2 px-3 rounded-lg text-sm ${
                            analyzeFeedback.type === 'success'
                                ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                                : 'bg-red-500/10 border border-red-500/30 text-red-400'
                        }`}
                    >
                        {analyzeFeedback.message}
                    </div>
                )}
                {data?.analysisErrors && data.analysisErrors.length > 0 && (
                    <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
                        <p className="text-xs font-semibold text-amber-400 mb-2">{t('dashboard.analysisErrorsTitle')}</p>
                        <ul className="space-y-2">
                            {data.analysisErrors.map((ae, i) => (
                                <li key={`${ae.filePath}-${i}`} className="text-sm">
                                    <span className="font-medium text-amber-300/90">{logFileName(ae.filePath)}</span>
                                    <span className="text-amber-400/80 text-xs block mt-0.5" title={displayPath(ae.filePath)}>{ae.errorMessage}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
                {data && data.files.length === 0 && manuallyAnalyzedFiles.length === 0 && !error && (
                    <div className="text-center py-8 text-gray-500">
                        <FileText size={40} className="mx-auto mb-3 text-gray-600" />
                        <p className="text-sm">{t('dashboard.errorSummaryEmpty')}</p>
                    </div>
                )}
                {data && (data.files.length > 0 || manuallyAnalyzedFiles.length > 0) && (() => {
                    const byPlugin = new Map<string, ErrorFileSummary[]>();
                    for (const f of data.files) {
                        const list = byPlugin.get(f.pluginId) ?? [];
                        list.push(f);
                        byPlugin.set(f.pluginId, list);
                    }
                    for (const f of manuallyAnalyzedFiles) {
                        if (!byPlugin.has(f.pluginId) || !byPlugin.get(f.pluginId)!.some((x) => x.filePath === f.filePath)) {
                            const list = byPlugin.get(f.pluginId) ?? [];
                            list.push(f);
                            byPlugin.set(f.pluginId, list);
                        }
                    }
                    const pluginsWithFiles = PLUGIN_ORDER.filter((id) => byPlugin.has(id));
                    return (
                        <div className="space-y-3">
                            <p className="text-sm font-semibold text-theme-primary">
                                {t('dashboard.errorSummaryResultsTitle')}
                                <span className="text-gray-500 font-normal ml-1">
                                    ({t('dashboard.errorSummaryByPlugin')}: {pluginsWithFiles.map((id) => id === 'host-system' ? 'Host' : id).join(', ')})
                                </span>
                            </p>
                            <div className={`grid gap-4 ${pluginsWithFiles.length === 1 ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'} ${pluginsWithFiles.length >= 3 ? 'lg:grid-cols-3' : ''} ${pluginsWithFiles.length >= 4 ? 'xl:grid-cols-4' : ''}`}>
                                    {pluginsWithFiles.map((pluginId) => {
                                        const files = byPlugin.get(pluginId) ?? [];
                                        const pluginLabel = pluginId === 'host-system' ? 'Host System' : pluginId;
                                        const sum4xx = files.reduce((s, f) => s + (f.count4xx ?? 0), 0);
                                        const sum5xx = files.reduce((s, f) => s + (f.count5xx ?? 0), 0);
                                        const sumErrorTag = files.reduce((s, f) => s + (f.countErrorTag ?? 0), 0);
                                        const sumWarnTag = files.reduce((s, f) => s + (f.countWarnTag ?? 0), 0);
                                        const hasStatusBadges = pluginId === 'apache' || pluginId === 'nginx' || pluginId === 'npm';
                                        const hasLevelBadges = pluginId === 'npm' || pluginId === 'nginx' || pluginId === 'host-system';
                                        return (
                                            <div
                                                key={pluginId}
                                                className="rounded-lg border border-theme-border bg-theme-secondary overflow-hidden flex flex-col min-w-0"
                                            >
                                                <div className="p-2 border-b border-theme-border flex flex-wrap items-center gap-2 shrink-0">
                                                    <img
                                                        src={getPluginIcon(pluginId, pluginId === 'host-system' ? osType : undefined)}
                                                        alt=""
                                                        className="w-5 h-5 opacity-80"
                                                    />
                                                    <span className="text-sm font-semibold text-theme-primary capitalize">{pluginLabel}</span>
                                                    {hasStatusBadges && (sum4xx > 0 || sum5xx > 0) && (
                                                        <span className="flex items-center gap-1.5 flex-wrap">
                                                            {sum4xx > 0 && (
                                                                <span className="text-xs font-medium text-amber-400 bg-amber-500/20 px-1.5 py-0.5 rounded" title={t('dashboard.badge4xx')}>
                                                                    {t('dashboard.badge4xx')}: {sum4xx}
                                                                </span>
                                                            )}
                                                            {sum5xx > 0 && (
                                                                <span className="text-xs font-medium text-red-400 bg-red-500/20 px-1.5 py-0.5 rounded" title={t('dashboard.badge5xx')}>
                                                                    {t('dashboard.badge5xx')}: {sum5xx}
                                                                </span>
                                                            )}
                                                        </span>
                                                    )}
                                                    {hasLevelBadges && (sumErrorTag > 0 || sumWarnTag > 0) && (
                                                        <span className="flex items-center gap-1.5 flex-wrap">
                                                            {sumErrorTag > 0 && (
                                                                <span className="text-xs font-medium text-red-400 bg-red-500/20 px-1.5 py-0.5 rounded" title={t('dashboard.badgeError')}>
                                                                    {t('dashboard.badgeError')}: {sumErrorTag}
                                                                </span>
                                                            )}
                                                            {sumWarnTag > 0 && (
                                                                <span className="text-xs font-medium text-amber-400 bg-amber-500/20 px-1.5 py-0.5 rounded" title={t('dashboard.badgeWarn')}>
                                                                    {t('dashboard.badgeWarn')}: {sumWarnTag}
                                                                </span>
                                                            )}
                                                        </span>
                                                    )}
                                                    <span className="text-xs text-gray-500 ml-auto">
                                                        {t('dashboard.errorSummaryFileCount', { count: files.length })} · {files.reduce((s, f) => s + f.errorCount, 0)} {t('dashboard.errorCount')}
                                                    </span>
                                                </div>
                                                <div className="p-2 flex-1 space-y-2">
                                                    {files.map((file) => (
                                                        <div
                                                            key={`${file.pluginId}:${file.filePath}`}
                                                            className="flex items-center gap-2 px-2 py-1.5 rounded border border-theme-border bg-theme-primary/20 hover:bg-theme-primary/40 hover:border-cyan-500/40 transition-colors"
                                                        >
                                                            <button
                                                                type="button"
                                                                onClick={() => setDetailsFile(file)}
                                                                className="flex items-center gap-2 flex-1 min-w-0 text-left"
                                                                title={t('dashboard.errorSummaryShowDetails')}
                                                            >
                                                            <span className="w-16 shrink-0 text-right text-xs text-yellow-400 tabular-nums">
                                                                {file.fileSizeBytes == null ? '-' : formatBytes(file.fileSizeBytes)}
                                                            </span>
                                                            <span className="text-xs font-medium text-theme-primary truncate min-w-0 flex-1">{logFileName(file.filePath)}</span>
                                                            {file.domain && (
                                                                <span className="flex items-center gap-1.5 min-w-0 max-w-[45%] shrink">
                                                                    <DomainInitial domain={file.domain} size={14} />
                                                                    <span className="text-xs text-gray-300 truncate">{file.domain}</span>
                                                                    {file.aliases && file.aliases.length > 0 && (
                                                                        <span className="text-[10px] text-gray-500 shrink-0">+{file.aliases.length}</span>
                                                                    )}
                                                                </span>
                                                            )}
                                                            {file.machine && (
                                                                <span className="flex items-center gap-1.5 min-w-0 max-w-[45%] shrink">
                                                                    <Server size={13} className="text-cyan-400 shrink-0" />
                                                                    <span className="text-xs text-gray-300 truncate">{file.machine}</span>
                                                                </span>
                                                            )}
                                                            <span className="shrink-0 text-xs font-semibold text-red-400 bg-red-500/10 px-1.5 py-0.5 rounded tabular-nums">
                                                                {file.errorCount}
                                                            </span>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => onOpenFile(file.pluginId, file.filePath, file.logType)}
                                                                className="shrink-0 p-1 rounded hover:bg-emerald-500/20 text-gray-400 hover:text-emerald-400"
                                                                title={t('dashboard.openInLogViewer')}
                                                            >
                                                                <ExternalLink size={14} />
                                                            </button>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                        </div>
                    );
                })()}
                {/* Fichiers non analysés (trop volumineux) - groupés par plugin, collapsible, replié par défaut */}
                {data?.skippedLargeFiles && data.skippedLargeFiles.length > 0 && (
                    <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 overflow-hidden">
                        <button
                            type="button"
                            onClick={() => setSkippedLargeCollapsed((c) => !c)}
                            className="w-full flex items-center justify-between gap-2 p-2 text-left hover:bg-amber-500/10 transition-colors"
                            aria-expanded={!skippedLargeCollapsed}
                        >
                            <span className="text-xs font-semibold text-amber-400 flex items-center gap-2">
                                {skippedLargeCollapsed ? (
                                    <ChevronRight size={16} className="shrink-0" />
                                ) : (
                                    <ChevronDown size={16} className="shrink-0" />
                                )}
                                {t('dashboard.errorSummarySkippedLargeTitle')}
                                <span className="text-amber-400/70 font-normal">({data.skippedLargeFiles.length})</span>
                            </span>
                        </button>
                        {!skippedLargeCollapsed && (
                            <div className="p-3 pt-0 border-t border-amber-500/20 space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-2 py-2">
                                    <p className="text-xs text-amber-200">
                                        {t('dashboard.errorSummarySkippedLargeHint')}
                                    </p>
                                    <button
                                        type="button"
                                        onClick={analyzeAllSkippedLarge}
                                        disabled={analyzingAllLarge || analyzingFilePath !== null}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-cyan-500/50 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 text-xs disabled:opacity-50"
                                        title={t('dashboard.errorSummaryAnalyzeAllLargeTooltip')}
                                    >
                                        {analyzingAllLarge ? (
                                            <>
                                                <RefreshCw size={12} className="animate-spin" />
                                                {t('dashboard.errorSummaryAnalyzing')}
                                            </>
                                        ) : (
                                            <>
                                                <Search size={12} />
                                                {t('dashboard.errorSummaryAnalyzeAllLarge')}
                                            </>
                                        )}
                                    </button>
                                </div>
                                {(() => {
                                    const analyzedPaths = new Set(manuallyAnalyzedFiles.map((f) => `${f.pluginId}:${f.filePath}`));
                                    const skippedFiltered = data.skippedLargeFiles.filter((f) => !analyzedPaths.has(`${f.pluginId}:${f.filePath}`));
                                    const byPlugin = new Map<string, SkippedLargeFile[]>();
                                    for (const f of skippedFiltered) {
                                        const list = byPlugin.get(f.pluginId) ?? [];
                                        list.push(f);
                                        byPlugin.set(f.pluginId, list);
                                    }
                                    const pluginsWithSkipped = PLUGIN_ORDER.filter((id) => byPlugin.has(id));
                                    if (skippedFiltered.length === 0) {
                                        return (
                                            <p key="all-analyzed" className="text-sm text-amber-400/80 py-2">
                                                {t('dashboard.errorSummaryAllAnalyzed')}
                                            </p>
                                        );
                                    }
                                    return pluginsWithSkipped.map((pluginId) => {
                                        const files = byPlugin.get(pluginId) ?? [];
                                        const pluginLabel = pluginId === 'host-system' ? 'Host System' : pluginId;
                                        return (
                                            <div key={pluginId} className="rounded border border-amber-500/20 bg-amber-500/5 overflow-hidden">
                                                <div className="p-2 border-b border-amber-500/20 flex items-center gap-2">
                                                    <img
                                                        src={getPluginIcon(pluginId, pluginId === 'host-system' ? osType : undefined)}
                                                        alt=""
                                                        className="w-4 h-4 opacity-80"
                                                    />
                                                    <span className="text-xs font-semibold text-amber-300 capitalize">{pluginLabel}</span>
                                                    <span className="text-amber-400/60 text-xs">
                                                        ({t('dashboard.errorSummaryFileCount', { count: files.length })})
                                                    </span>
                                                </div>
                                                <ul className="space-y-2 p-2">
                                                    {files.map((f) => (
                                                        <li key={`${f.pluginId}:${f.filePath}`} className="flex flex-col gap-1 rounded border border-amber-500/10 bg-theme-primary/20 p-2">
                                                            <div className="flex items-center justify-between gap-2">
                                                                <span className="text-sm font-medium text-amber-300/90 truncate" title={displayPath(f.filePath)}>
                                                                    {logFileName(f.filePath)}
                                                                </span>
                                                                <MachineBadge filePath={f.filePath} />
                                                                <span className="text-amber-400/80 text-xs shrink-0">{formatBytes(f.sizeBytes)}</span>
                                                            </div>
                                                            <p className="text-xs text-gray-500 truncate font-mono" title={displayPath(f.filePath)}>
                                                                {displayPath(f.filePath)}
                                                            </p>
                                                            <button
                                                                type="button"
                                                                onClick={() => analyzeSingleFile(f.pluginId, f.filePath)}
                                                                disabled={analyzingFilePath === f.filePath}
                                                                title={t('dashboard.errorSummaryAnalyzeFileTooltip')}
                                                                className="self-start flex items-center gap-1 px-2 py-1 rounded border border-cyan-500/50 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 text-xs disabled:opacity-50"
                                                            >
                                                                {analyzingFilePath === f.filePath ? (
                                                                    <>
                                                                        <RefreshCw size={12} className="animate-spin" />
                                                                        {t('dashboard.errorSummaryAnalyzing')}
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <Search size={12} />
                                                                        {t('dashboard.errorSummaryAnalyzeFile')}
                                                                    </>
                                                                )}
                                                            </button>
                                                        </li>
                                                    ))}
                                                </ul>
                                            </div>
                                        );
                                    });
                                })()}
                            </div>
                        )}
                    </div>
                )}
            </div>
            {detailsFile && (
                <ErrorFileDetailsModal file={detailsFile} onClose={closeDetails} onOpenFile={onOpenFile} />
            )}
        </div>
    );
};
