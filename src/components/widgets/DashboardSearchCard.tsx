/**
 * Dashboard Search Card
 *
 * Global search across all active log files from enabled plugins.
 * Supports plugin filters, case sensitivity, and regex options.
 */

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, Filter, ExternalLink, Loader2, Globe, X } from 'lucide-react';
import { api } from '../../api/client';
import { getPluginIcon } from '../../utils/pluginIcons';
import { DomainInitial } from '../ui/DomainInitial';
import { SettingsCard, Switch } from '../settings/SettingsUi';
import { fetchOsType } from '../../utils/osType';
import { ALL_MACHINES } from '../../stores/machinesStore';
import { MachineBadge } from '../ui/MachineBadge';
import { displayPath, logFileName } from '../../utils/logPath';

// KEEP IN SYNC with server/services/logSearchService.ts (LOG_SOURCE_PLUGINS)
const LOG_SOURCE_PLUGIN_IDS = ['host-system', 'apache', 'npm', 'nginx'] as const;

export interface LogSearchMatch {
    pluginId: string;
    filePath: string;
    fileName: string;
    logType: string;
    lineNumber: number;
    content: string;
    /** Domain/vhost extracted server-side (apache vhost, npm host). */
    domain?: string;
}

export interface LogSearchMatchCount {
    pluginId: string;
    filePath: string;
    fileName: string;
    count: number;
}

export interface LogSearchResult {
    matches: LogSearchMatch[];
    totalMatches: number;
    filesSearched: number;
    filesWithMatches: number;
    matchCountPerFile: LogSearchMatchCount[];
    matchesByPlugin: Record<string, LogSearchMatch[]>;
    pluginsSearched: string[];
    regexTimedOut?: boolean;
    regexBusy?: boolean;
}

/** Same shape as server/services/domainSearchService.ts DomainHit */
export interface DomainHit {
    domain: string;
    aliases: string[];
    ip: string | null;
    npm?: { id: number; forward: string; enabled: boolean; ssl: boolean };
    files: { pluginId: 'npm' | 'apache'; path: string; fileName: string; logType: 'access' | 'error' }[];
}

interface DashboardSearchCardProps {
    /** Machine whose logs are searched, or ALL_MACHINES */
    machineId: string;
    onOpenFile: (pluginId: string, filePath: string, logType: string) => void;
    osType?: string;
    /** Only show these plugins in the filter (enabled log-source plugins). If empty, show all. */
    enabledPluginIds?: string[];
}

/** Plugin filter pill, same look as the plugin buttons of /settings/analysis. */
const PILL = (on: boolean) => on
    ? 'border-cyan-500/50 bg-cyan-500/10 text-white'
    : 'border-gray-700 bg-transparent text-gray-400 hover:border-gray-600 hover:text-gray-200';

/** Search option: switch + label, clicking the label toggles the switch. */
const OptionSwitch: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string }> = ({ checked, onChange, label }) => (
    <label className="flex items-center gap-2 cursor-pointer select-none">
        <Switch enabled={checked} onChange={onChange} label={label} />
        <span className="text-sm text-gray-300">{label}</span>
    </label>
);

export const DashboardSearchCard: React.FC<DashboardSearchCardProps> = ({ onOpenFile, machineId, osType, enabledPluginIds }) => {
    const { t } = useTranslation();
    const [query, setQuery] = useState('');
    const [selectedPlugins, setSelectedPlugins] = useState<string[]>([]);
    const [caseSensitive, setCaseSensitive] = useState(false);
    const [useRegex, setUseRegex] = useState(false);
    const [includeCompressed, setIncludeCompressed] = useState(false);
    const [isSearching, setIsSearching] = useState(false);
    const [result, setResult] = useState<LogSearchResult | null>(null);
    const [domains, setDomains] = useState<DomainHit[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [optionsExpanded, setOptionsExpanded] = useState(false);
    const [resolvedOsType, setResolvedOsType] = useState<string | undefined>(osType);

    useEffect(() => {
        if (osType) { setResolvedOsType(osType); return; }
        fetchOsType()
            .then((res) => { if (res.success && res.result) setResolvedOsType(res.result.type); })
            .catch(() => {});
    }, [osType]);

    // Results of another machine would mislead: gone when the choice changes, and what was asked is dropped
    const searchNumber = useRef(0);
    useEffect(() => {
        searchNumber.current++;
        setIsSearching(false);
        setResult(null);
        setDomains([]);
        setError(null);
    }, [machineId]);

    const hasResultsToShow = Boolean(result || error || isSearching || domains.length > 0);

    const pluginOrder = enabledPluginIds && enabledPluginIds.length > 0
        ? LOG_SOURCE_PLUGIN_IDS.filter((id) => enabledPluginIds.includes(id))
        : [...LOG_SOURCE_PLUGIN_IDS];

    const handleSearch = useCallback(async () => {
        if (!query.trim()) return;
        const current = ++searchNumber.current;
        const isStale = () => current !== searchNumber.current;
        const machine = machineId === ALL_MACHINES ? undefined : machineId;
        setIsSearching(true);
        setError(null);
        setResult(null);
        setDomains([]);
        // Domains (NPM proxy hosts, Apache vhosts) in parallel with the log search; never blocks it
        if (!useRegex) {
            api.get<{ domains: DomainHit[] }>(`/api/log-viewer/domains?q=${encodeURIComponent(query.trim())}${machine ? `&machine=${encodeURIComponent(machine)}` : ''}`)
                .then((res) => { if (!isStale() && res.success && res.result) setDomains(res.result.domains); })
                .catch(() => { /* optional */ });
        }
        try {
            const res = await api.post<LogSearchResult>('/api/log-viewer/search-all', {
                query: query.trim(),
                pluginIds: selectedPlugins.length > 0 ? selectedPlugins : undefined,
                machineId: machine,
                caseSensitive,
                useRegex,
                includeCompressed,
                maxResults: 100
            });
            if (isStale()) return;
            if (res.success && res.result?.regexTimedOut) {
                setError(t('dashboard.searchRegexTimeout'));
            } else if (res.success && res.result?.regexBusy) {
                setError(t('dashboard.searchRegexBusy'));
            } else if (res.success && res.result) {
                setResult(res.result);
            } else {
                const errMsg = (res as { error?: string | { message?: string } }).error;
                setError(typeof errMsg === 'string' ? errMsg : errMsg?.message ?? t('dashboard.searchFailed'));
            }
        } catch (err) {
            if (!isStale()) setError(err instanceof Error ? err.message : t('dashboard.searchFailed'));
        } finally {
            if (!isStale()) setIsSearching(false);
        }
    }, [query, machineId, selectedPlugins, caseSensitive, useRegex, includeCompressed, t]);

    const togglePlugin = (pluginId: string) => {
        setSelectedPlugins((prev) =>
            prev.includes(pluginId) ? prev.filter((p) => p !== pluginId) : [...prev, pluginId]
        );
    };

    const pluginLabel = (id: string) => {
        if (id === 'host-system') return 'System';
        return id;
    };

    /** Color class for the count number only (low=green, medium=amber, high=red) */
    const getCountColor = (count: number) => {
        if (count <= 3) return 'text-emerald-400';
        if (count <= 10) return 'text-amber-400';
        return 'text-rose-400';
    };

    /** Deduplicate matches by file: keep first match per file as example */
    const getOneMatchPerFile = (matches: LogSearchMatch[]): LogSearchMatch[] => {
        const seen = new Set<string>();
        return matches.filter((m) => {
            const key = `${m.pluginId}:${m.filePath}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    };

    const getCountForFile = (pluginId: string, filePath: string): number => {
        const fc = result?.matchCountPerFile?.find((f) => f.pluginId === pluginId && f.filePath === filePath);
        return fc?.count ?? 1;
    };

    return (
        <SettingsCard
            icon={Search}
            color="bg-cyan-500/15 text-cyan-400"
            title={t('dashboard.searchTitle')}
            description={t('dashboard.searchSubtitle')}
            actions={
                <button
                    type="button"
                    onClick={() => setOptionsExpanded((e) => !e)}
                    aria-pressed={optionsExpanded}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${optionsExpanded
                        ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-300'
                        : 'border-gray-700 text-gray-400 hover:border-gray-600 hover:text-gray-200'}`}
                    title={t('dashboard.searchFilters')}
                >
                    <Filter size={14} />
                    <span className="hidden sm:inline">{t('dashboard.searchFilters')}</span>
                </button>
            }
        >
            {/* Search bar, always visible */}
            <div className="py-3.5 flex flex-col sm:flex-row gap-2 items-stretch">
                <div className="flex items-center gap-2 flex-1 rounded-lg border border-gray-700 lv-inset overflow-hidden focus-within:border-cyan-500/60 focus-within:ring-1 focus-within:ring-cyan-500/30">
                    <div className="pl-3 flex items-center shrink-0 text-gray-500">
                        <Search size={16} />
                    </div>
                    <input
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                        placeholder={t('dashboard.searchPlaceholder')}
                        aria-label={t('dashboard.searchTitle')}
                        className="flex-1 min-w-0 py-2 pr-2 bg-transparent border-0 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-0"
                        disabled={isSearching}
                    />
                    {query && (
                        <button
                            type="button"
                            onClick={() => { setQuery(''); setResult(null); setError(null); }}
                            className="pr-3 flex items-center shrink-0 text-gray-500 hover:text-gray-300"
                            title={t('common.clear')}
                            aria-label={t('common.clear')}
                        >
                            <X size={16} />
                        </button>
                    )}
                </div>
                <button
                    type="button"
                    onClick={handleSearch}
                    disabled={!query.trim() || isSearching}
                    className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-600 disabled:bg-gray-700 disabled:text-gray-400 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors"
                >
                    {isSearching ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
                    {isSearching ? t('dashboard.searching') : t('dashboard.searchButton')}
                </button>
            </div>

            {/* Contenu (filtres, résultats, erreur) affiché uniquement quand pertinent */}
            {optionsExpanded && (
                        <div className="py-3.5 space-y-4">
                            <div>
                                <p className="text-sm font-medium text-gray-100 mb-2">{t('dashboard.searchPluginFilter')}</p>
                                <div className="flex flex-wrap gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setSelectedPlugins([])}
                                        aria-pressed={selectedPlugins.length === 0}
                                        className={`px-3 py-1.5 rounded-lg border text-sm transition-colors ${PILL(selectedPlugins.length === 0)}`}
                                    >
                                        {t('dashboard.searchAllPlugins')}
                                    </button>
                                    {pluginOrder.map((id) => (
                                        <button
                                            key={id}
                                            type="button"
                                            onClick={() => togglePlugin(id)}
                                            aria-pressed={selectedPlugins.includes(id)}
                                            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm transition-colors ${PILL(selectedPlugins.includes(id))}`}
                                        >
                                            <img
                                                src={getPluginIcon(id, id === 'host-system' ? resolvedOsType : undefined)}
                                                alt=""
                                                className={`w-4 h-4 ${selectedPlugins.includes(id) ? '' : 'opacity-50 grayscale'}`}
                                            />
                                            {pluginLabel(id)}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-x-6 gap-y-2">
                                <OptionSwitch checked={caseSensitive} onChange={setCaseSensitive} label={t('dashboard.searchCaseSensitive')} />
                                <OptionSwitch checked={useRegex} onChange={setUseRegex} label={t('dashboard.searchRegex')} />
                                <OptionSwitch checked={includeCompressed} onChange={setIncludeCompressed} label={t('dashboard.searchIncludeGz')} />
                            </div>
                        </div>
            )}

            {/* Results, errors and progress, shown only when relevant */}
            {hasResultsToShow && (
                <div className="py-3.5 space-y-3">

                    {error && (
                        <div className="py-2 px-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
                            {error}
                        </div>
                    )}
                    {domains.length > 0 && (
                        <div className="space-y-2">
                            <p className="text-xs text-gray-500">{t('dashboard.searchDomains', { count: domains.length })}</p>
                            <div className="grid gap-2 sm:grid-cols-2 max-h-72 overflow-y-auto">
                                {domains.map((d) => (
                                    <div key={`${d.domain}:${d.files[0]?.path}`} className="rounded-lg border lv-border lv-inset p-2.5 space-y-1.5">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <DomainInitial domain={d.domain} size={16} />
                                            <span className="font-mono text-sm text-gray-200 truncate" title={d.domain}>{d.domain}</span>
                                            {d.files[0] && <MachineBadge filePath={d.files[0].path} />}
                                            {d.npm && !d.npm.enabled && (
                                                <span className="text-[10px] px-1.5 rounded bg-gray-700 text-gray-400">{t('dashboard.searchDomainDisabled')}</span>
                                            )}
                                            {d.npm?.ssl && <span className="text-[10px] px-1.5 rounded bg-emerald-500/15 text-emerald-400">SSL</span>}
                                        </div>
                                        {d.aliases.length > 0 && (
                                            <p className="text-[11px] text-gray-500 truncate" title={d.aliases.join(', ')}>+ {d.aliases.join(', ')}</p>
                                        )}
                                        <div className="text-[11px] text-gray-400 space-y-0.5 font-mono">
                                            <div>IP : {d.ip ?? <span className="text-gray-600">{t('dashboard.searchDomainNoIp')}</span>}</div>
                                            {d.npm?.forward && <div>NPM → {d.npm.forward}</div>}
                                        </div>
                                        <div className="flex flex-wrap gap-1">
                                            {d.files.length === 0 && <span className="text-[11px] text-gray-600">{t('dashboard.searchDomainNoLogs')}</span>}
                                            {d.files.map((f) => (
                                                <button
                                                    key={f.path}
                                                    type="button"
                                                    onClick={() => onOpenFile(f.pluginId, f.path, f.logType)}
                                                    title={displayPath(f.path)}
                                                    className="flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded border border-gray-700 text-gray-300 hover:border-cyan-500/50 hover:text-cyan-300"
                                                >
                                                    <img src={getPluginIcon(f.pluginId)} alt="" className="w-3 h-3 opacity-80" />
                                                    {f.pluginId === 'npm' ? 'NPM' : 'Apache'} {f.logType}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                    {result && (
                        <div className="space-y-3 max-h-80 overflow-y-auto">
                            <p className="text-xs text-gray-500">
                                {t('dashboard.searchResultsSummary', {
                                    count: result.totalMatches,
                                    files: result.filesWithMatches ?? result.filesSearched
                                })}
                                {result.filesSearched > 0 && (
                                    <span className="ml-1 text-gray-600">
                                        ({t('dashboard.searchFilesScanned', { count: result.filesSearched })})
                                    </span>
                                )}
                            </p>
                            {result.matchCountPerFile && result.matchCountPerFile.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                    {result.matchCountPerFile.slice(0, 8).map((fc) => (
                                        <span
                                            key={`${fc.pluginId}-${fc.filePath}`}
                                            className="text-xs px-2 py-0.5 rounded-full lv-inset border lv-border text-gray-400"
                                            title={displayPath(fc.filePath)}
                                        >
                                            {pluginLabel(fc.pluginId)} · {logFileName(fc.filePath)}: <span className={`font-semibold ${getCountColor(fc.count)}`}>{fc.count}</span>
                                        </span>
                                    ))}
                                    {result.matchCountPerFile.length > 8 && (
                                        <span className="text-xs text-gray-500">+{result.matchCountPerFile.length - 8}</span>
                                    )}
                                </div>
                            )}
                            <div className="space-y-3">
                                {(result.matchesByPlugin && Object.keys(result.matchesByPlugin).length > 0
                                    ? Object.entries(result.matchesByPlugin)
                                    : result.matches.length > 0
                                        ? [['', result.matches] as [string, LogSearchMatch[]]]
                                        : []
                                ).map(([pluginId, pluginMatches]) => {
                                    const ms = Array.isArray(pluginMatches) ? pluginMatches : [];
                                    if (ms.length === 0) return null;
                                    const pid = pluginId || ms[0]?.pluginId;
                                    const onePerFile = getOneMatchPerFile(ms);
                                    return (
                                        <div key={pid || 'default'} className="space-y-1.5">
                                            {pid && (
                                                <p className="text-xs font-medium text-cyan-400 flex items-center gap-1.5">
                                                    <img
                                                        src={getPluginIcon(pid, pid === 'host-system' ? resolvedOsType : undefined)}
                                                        alt=""
                                                        className="w-3.5 h-3.5 opacity-80"
                                                    />
                                                    {pluginLabel(pid)}
                                                </p>
                                            )}
                                            <div className="space-y-1.5 pl-5">
                                                {onePerFile.map((m) => {
                                                    const count = getCountForFile(m.pluginId, m.filePath);
                                                    return (
                                                        <div
                                                            key={`${m.pluginId}-${m.filePath}`}
                                                            className="rounded-lg border lv-border lv-inset p-2 hover:border-cyan-500/30 transition-colors"
                                                        >
                                                            <div className="flex items-start gap-2">
                                                                <div className="flex-1 min-w-0">
                                                                    <div className="flex items-center gap-2 flex-wrap">
                                                                        <img
                                                                            src={getPluginIcon(m.pluginId, m.pluginId === 'host-system' ? resolvedOsType : undefined)}
                                                                            alt=""
                                                                            className="w-3.5 h-3.5 opacity-80 shrink-0"
                                                                        />
                                                                        <span className="text-xs text-gray-400 truncate" title={displayPath(m.filePath)}>
                                                                            {logFileName(m.filePath)}
                                                                        </span>
                                                                        <MachineBadge filePath={m.filePath} />
                                                                        {m.domain && (
                                                                            <span
                                                                                className="flex items-center gap-1 text-xs px-1.5 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 shrink-0"
                                                                                title={m.domain}
                                                                            >
                                                                                <Globe size={10} />
                                                                                <span className="truncate max-w-[160px]">{m.domain}</span>
                                                                            </span>
                                                                        )}
                                                                        <span
                                                                            className="text-xs px-1.5 py-0.5 rounded-full lv-muted border lv-border shrink-0"
                                                                            title={t('dashboard.searchOccurrences', { count })}
                                                                        >
                                                                            <span className={`font-semibold ${getCountColor(count)}`}>{count}</span>
                                                                        </span>
                                                                        <span className="text-xs text-gray-600">L{m.lineNumber}</span>
                                                                    </div>
                                                                    <p className="text-xs font-mono text-gray-300 mt-1 break-all line-clamp-2" title={m.content}>
                                                                        {m.content}
                                                                    </p>
                                                                </div>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => onOpenFile(m.pluginId, m.filePath, m.logType)}
                                                                    className="p-1.5 rounded hover:bg-cyan-500/20 text-gray-400 hover:text-cyan-400 shrink-0"
                                                                    title={t('dashboard.openInLogViewer')}
                                                                >
                                                                    <ExternalLink size={14} />
                                                                </button>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                    {isSearching && !result && (
                        <div className="flex items-center gap-2 py-4 text-cyan-400">
                            <Loader2 size={20} className="animate-spin" />
                            <span className="text-sm">{t('dashboard.searching')}</span>
                        </div>
                    )}
                </div>
            )}
        </SettingsCard>
    );
};