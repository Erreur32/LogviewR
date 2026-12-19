/**
 * Administration > Info (/settings/info)
 *
 * Two sub-tabs:
 *  - LogviewR: identity bar (logo, version, license, GitHub) then topic cards
 *    (about, GitHub repository, changelog).
 *  - Application logs: log level settings (debug / verbose) then the in-memory log console.
 * Layout follows /settings/analysis: one card per topic, controls in the fixed right column.
 */

import { dateLocale } from '../utils/dateLocale';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    AlertCircle,
    Code,
    Download,
    ExternalLink,
    FileText,
    GitFork,
    Github,
    Info,
    Loader2,
    Monitor,
    RefreshCw,
    Sparkles,
    Star,
    Users
} from 'lucide-react';
import { api } from '../api/client';
import { ChangelogBlock } from './ChangelogBlock';
import { Section } from './SettingsSection';
import { SettingRow, SettingBlock, SettingsCard, Switch, RowValue, SubTabBar, type SubTabItem } from './settings/SettingsUi';
import logviewrLogo from '../icons/logviewr.svg';
import { getVersionString } from '../constants/version';

export type InfoSubTab = 'logviewr' | 'applogs';

// GitHub repo stats (public API)
const GITHUB_REPO = 'Erreur32/LogviewR';
const GITHUB_URL = `https://github.com/${GITHUB_REPO}`;

interface RepoStats {
    stargazers_count: number;
    forks_count: number;
    open_issues_count: number;
    watchers_count?: number;
}

const TECHNOLOGIES: { name: string; cls: string }[] = [
    { name: 'React', cls: 'bg-blue-500/10 border-blue-500/30 text-blue-300' },
    { name: 'TypeScript', cls: 'bg-blue-500/10 border-blue-500/30 text-blue-300' },
    { name: 'Node.js', cls: 'bg-green-500/10 border-green-500/30 text-green-300' },
    { name: 'Express', cls: 'bg-cyan-500/10 border-cyan-500/30 text-cyan-300' },
    { name: 'SQLite', cls: 'bg-purple-500/10 border-purple-500/30 text-purple-300' },
    { name: 'Docker', cls: 'bg-yellow-500/10 border-yellow-500/30 text-yellow-300' }
];

/** Repo stat link shown in the right column (stars, forks, issues). */
const StatLink: React.FC<{ href: string; icon?: React.ElementType; value: number; cls: string; suffix?: string }> = ({ href, icon: Icon, value, cls, suffix }) => (
    <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors ${cls}`}
    >
        {Icon && <Icon size={12} />}
        <span className="font-mono">{value.toLocaleString()}</span>
        {suffix && <span>{suffix}</span>}
        <ExternalLink size={10} className="opacity-60" />
    </a>
);

// Info Section Component (LogviewR sub-tab)
export const InfoSection: React.FC = () => {
    const { t } = useTranslation();
    const [repoStats, setRepoStats] = useState<RepoStats | null>(null);
    const [repoStatsLoading, setRepoStatsLoading] = useState(false);

    useEffect(() => {
        let cancelled = false;
        const fetchRepoStats = async () => {
            setRepoStatsLoading(true);
            try {
                const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}`, { headers: { Accept: 'application/vnd.github.v3+json' } });
                if (!cancelled && res.ok) {
                    const data = await res.json();
                    setRepoStats({
                        stargazers_count: data.stargazers_count ?? 0,
                        forks_count: data.forks_count ?? 0,
                        open_issues_count: data.open_issues_count ?? 0,
                        watchers_count: data.watchers_count
                    });
                }
            } catch {
                if (!cancelled) setRepoStats(null);
            } finally {
                if (!cancelled) setRepoStatsLoading(false);
            }
        };
        void fetchRepoStats();
        return () => { cancelled = true; };
    }, []);

    const statsPlaceholder = repoStatsLoading ? (
        <span className="flex items-center gap-2 text-xs text-gray-400">
            <Loader2 size={12} className="animate-spin" />
            {t('info.loading')}
        </span>
    ) : (
        <span className="text-xs text-gray-500">{t('info.statsNotAvailable')}</span>
    );

    return (
        <div className="space-y-5">
            {/* Identity bar: logo, name, tagline, version + GitHub link */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border lv-border lv-card px-5 py-4">
                <div className="flex items-center gap-4 min-w-0">
                    <img src={logviewrLogo} alt="LogviewR" className="h-12 w-auto shrink-0 object-contain" />
                    <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
                            LogviewR
                            <span className="px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-300 text-xs font-mono font-medium">{getVersionString()}</span>
                        </p>
                        <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{t('info.tagline')}</p>
                    </div>
                </div>
                <a
                    href={GITHUB_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-gray-700 lv-muted hover:bg-gray-800 text-sm text-gray-200 transition-colors"
                >
                    <Github size={14} />
                    <span>{t('info.viewOnGitHub')}</span>
                    <ExternalLink size={12} className="opacity-60" />
                </a>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                {/* About: description, version, license, author, technologies */}
                <SettingsCard icon={FileText} color="bg-cyan-500/15 text-cyan-400" title={t('info.about')}>
                    <div className="py-3.5 space-y-1.5">
                        <p className="text-sm text-gray-300 leading-relaxed">{t('info.aboutDescription')}</p>
                        <p className="text-xs text-gray-500">
                            {t('info.aboutReadmeBefore')}
                            <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="text-cyan-400 hover:underline">{t('info.aboutReadmeLink')}</a>
                            {t('info.aboutReadmeAfter')}
                        </p>
                    </div>
                    <SettingRow label={t('info.version')}>
                        <RowValue mono>{getVersionString()}</RowValue>
                    </SettingRow>
                    <SettingRow label={t('info.license')}>
                        <RowValue>{t('info.licenseValue')}</RowValue>
                    </SettingRow>
                    <SettingRow label={t('info.author')}>
                        <span className="flex items-center gap-1.5 text-sm text-gray-200">
                            <Users size={14} className="text-blue-400" />
                            Erreur32
                        </span>
                    </SettingRow>
                    <SettingBlock label={t('info.technologies')} icon={Code}>
                        <div className="flex flex-wrap gap-2 mt-2">
                            {TECHNOLOGIES.map(({ name, cls }) => (
                                <span key={name} className={`px-2.5 py-1 rounded-md border text-xs ${cls}`}>{name}</span>
                            ))}
                        </div>
                    </SettingBlock>
                </SettingsCard>

                {/* GitHub repository stats */}
                <SettingsCard icon={Github} color="bg-gray-500/15 text-gray-300" title={t('info.repoStats')} description={GITHUB_REPO}>
                    <SettingRow label={t('info.stars')}>
                        {repoStats
                            ? <StatLink href={`${GITHUB_URL}/stargazers`} icon={Star} value={repoStats.stargazers_count} cls="bg-amber-500/10 border-amber-500/30 text-amber-400 hover:bg-amber-500/20" />
                            : statsPlaceholder}
                    </SettingRow>
                    <SettingRow label={t('info.forks')}>
                        {repoStats
                            ? <StatLink href={`${GITHUB_URL}/forks`} icon={GitFork} value={repoStats.forks_count} cls="bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20" />
                            : statsPlaceholder}
                    </SettingRow>
                    <SettingRow label={t('info.openIssues')}>
                        {repoStats
                            ? <StatLink href={`${GITHUB_URL}/issues`} value={repoStats.open_issues_count} suffix={t('info.issues')} cls="bg-gray-600/20 border-gray-500/40 text-gray-300 hover:bg-gray-600/40" />
                            : statsPlaceholder}
                    </SettingRow>
                </SettingsCard>
            </div>

            {/* Changelog: shared component with version dropdown */}
            <SettingsCard icon={Download} color="bg-amber-500/15 text-amber-400" title={t('info.changelog')}>
                <div className="py-3.5">
                    <ChangelogBlock />
                </div>
            </SettingsCard>
        </div>
    );
};

type LogLevel = 'error' | 'warn' | 'info' | 'debug' | 'verbose';
type LogFilter = 'all' | LogLevel;

interface AppLogEntry {
    timestamp: string;
    level: LogLevel;
    prefix: string;
    message: string;
    args?: any[];
}

/** Filter pills: label/title keys and active/idle classes per level. */
const FILTERS: { id: LogFilter; label: string; title: string; active: string; idle: string }[] = [
    { id: 'all', label: 'debug.filterAll', title: 'debug.filterAllTitle', active: 'bg-gray-500/20 border-gray-400/60 text-white', idle: 'border-gray-700 text-gray-400 hover:text-gray-200 hover:bg-white/5' },
    { id: 'error', label: 'debug.filterError', title: 'debug.filterErrorTitle', active: 'bg-red-500/15 border-red-500/50 text-red-300', idle: 'border-red-900/50 text-red-400/80 hover:bg-red-500/10' },
    { id: 'warn', label: 'debug.filterWarn', title: 'debug.filterWarnTitle', active: 'bg-yellow-500/15 border-yellow-500/50 text-yellow-300', idle: 'border-yellow-900/50 text-yellow-400/80 hover:bg-yellow-500/10' },
    { id: 'info', label: 'debug.filterInfo', title: 'debug.filterInfoTitle', active: 'bg-cyan-500/15 border-cyan-500/50 text-cyan-300', idle: 'border-cyan-900/50 text-cyan-400/80 hover:bg-cyan-500/10' },
    { id: 'debug', label: 'debug.filterDebug', title: 'debug.filterDebugTitle', active: 'bg-blue-500/15 border-blue-500/50 text-blue-300', idle: 'border-blue-900/50 text-blue-400/80 hover:bg-blue-500/10' },
    { id: 'verbose', label: 'debug.filterVerbose', title: 'debug.filterVerboseTitle', active: 'bg-purple-500/15 border-purple-500/50 text-purple-300', idle: 'border-purple-900/50 text-purple-400/80 hover:bg-purple-500/10' }
];

const LEVEL_COLOR: Record<string, string> = {
    error: 'text-red-400',
    warn: 'text-yellow-400',
    info: 'text-cyan-400',
    debug: 'text-blue-400',
    verbose: 'text-purple-400'
};

const ACTION_BTN = 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-colors disabled:opacity-50';

// App Logs Section Component (application logs sub-tab)
export const AppLogsSection: React.FC = () => {
    const { t } = useTranslation();
    const [logs, setLogs] = useState<AppLogEntry[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [filter, setFilter] = useState<LogFilter>('all');
    const [showAllLogs, setShowAllLogs] = useState(false);
    const [totalLogs, setTotalLogs] = useState(0);
    const logsContainerRef = useRef<HTMLDivElement | null>(null);

    // Load logs when the component mounts or the filter changes
    useEffect(() => {
        void loadLogs();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filter, showAllLogs]);

    // Scroll to bottom when logs are updated
    useEffect(() => {
        if (logs.length > 0 && logsContainerRef.current) {
            setTimeout(() => {
                if (logsContainerRef.current) {
                    logsContainerRef.current.scrollTop = logsContainerRef.current.scrollHeight;
                }
            }, 100);
        }
    }, [logs]);

    const loadLogs = async () => {
        setIsLoading(true);
        try {
            // Load all logs if showAllLogs is true, otherwise limit to 500 (max 10000 for performance)
            const limit = showAllLogs ? '10000' : '500';
            const params = new URLSearchParams({ limit });
            if (filter !== 'all') {
                params.append('level', filter);
            }
            const response = await api.get<{ logs: any[]; total: number }>(`/api/debug/logs?${params}`);
            if (response.success && response.result) {
                setLogs(response.result.logs);
                setTotalLogs(response.result.total || 0);
                setTimeout(() => {
                    if (logsContainerRef.current) {
                        logsContainerRef.current.scrollTop = logsContainerRef.current.scrollHeight;
                    }
                }, 100);
            }
        } catch (error) {
            console.error('[AppLogsSection] Error loading logs:', error);
        } finally {
            setIsLoading(false);
        }
    };

    const clearLogs = async () => {
        if (!confirm(t('debug.clearConfirm'))) return;
        try {
            await api.delete('/api/debug/logs');
            setLogs([]);
            setTotalLogs(0);
        } catch (error) {
            console.error('[AppLogsSection] Error clearing logs:', error);
        }
    };

    const formatTimestamp = (timestamp: string) => {
        const date = new Date(timestamp);
        return date.toLocaleTimeString(dateLocale(), { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    };

    const filteredLogs = useMemo(() => {
        if (filter === 'all') return logs;
        return logs.filter(log => log.level === filter);
    }, [logs, filter]);

    const countLabel = totalLogs > filteredLogs.length
        ? t('debug.logsCountTotal', { shown: filteredLogs.length, total: totalLogs })
        : t('debug.logsCount', { count: filteredLogs.length });

    const actions = (
        <>
            <button
                type="button"
                onClick={() => setShowAllLogs(!showAllLogs)}
                className={`${ACTION_BTN} ${showAllLogs
                    ? 'bg-purple-500/15 border-purple-500/50 text-purple-300'
                    : 'border-gray-700 lv-muted text-gray-300 hover:bg-gray-800'}`}
                title={showAllLogs ? t('debug.showLast500') : t('debug.showAllTitle', { total: totalLogs })}
            >
                <FileText size={13} />
                <span>{showAllLogs ? t('debug.showLast500Short') : t('debug.showAllShort')}</span>
            </button>
            <button
                type="button"
                onClick={loadLogs}
                disabled={isLoading}
                className={`${ACTION_BTN} border-gray-700 lv-muted text-gray-300 hover:bg-gray-800`}
                title={t('debug.refreshTitle')}
                aria-label={t('debug.refreshTitle')}
            >
                <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />
            </button>
            <button
                type="button"
                onClick={clearLogs}
                className={`${ACTION_BTN} border-orange-500/40 bg-orange-500/10 text-orange-300 hover:bg-orange-500/20`}
                title={t('debug.clearTitle')}
            >
                <Sparkles size={13} />
                <span>{t('debug.clearButton')}</span>
            </button>
        </>
    );

    return (
        <SettingsCard icon={FileText} color="bg-cyan-500/15 text-cyan-400" title={t('debug.appLogsTitle')} description={countLabel} actions={actions}>
            <div className="py-3.5 space-y-3">
                {/* Level filter pills */}
                <div className="flex flex-wrap items-center gap-2">
                    {FILTERS.map(f => (
                        <button
                            key={f.id}
                            type="button"
                            aria-pressed={filter === f.id}
                            onClick={() => setFilter(f.id)}
                            title={t(f.title)}
                            className={`px-3 py-1 rounded-full border text-xs font-medium transition-colors ${filter === f.id ? f.active : f.idle}`}
                        >
                            {t(f.label)}
                        </button>
                    ))}
                </div>

                {showAllLogs && filteredLogs.length > 1000 && (
                    <p className="flex items-center gap-2 text-xs text-yellow-400">
                        <AlertCircle size={14} className="shrink-0" />
                        {t('debug.warningManyLogs', { count: filteredLogs.length })}
                    </p>
                )}

                {/* Log console */}
                <div className="bg-[#0a0a0a] border lv-border rounded-lg overflow-hidden">
                    <div ref={logsContainerRef} className="h-96 overflow-y-auto p-4 font-mono text-xs">
                        {filteredLogs.length === 0 ? (
                            <div className="text-center text-gray-500 py-8">
                                <FileText size={32} className="mx-auto mb-2 opacity-50" />
                                <p>{t('debug.noLogsAvailable')}</p>
                                <p className="text-xs text-gray-400 mt-2">{t('debug.noLogsHint')}</p>
                            </div>
                        ) : (
                            filteredLogs.map((log, index) => (
                                <div
                                    key={`${log.timestamp}-${index}`}
                                    className={`mb-1 flex items-start gap-2 ${LEVEL_COLOR[log.level] ?? 'text-gray-400'}`}
                                >
                                    <span className="text-gray-600 min-w-[80px]">{formatTimestamp(log.timestamp)}</span>
                                    <span className="text-gray-500 min-w-[80px]">[{log.prefix}]</span>
                                    <span className="flex-1">{log.message}</span>
                                    {log.args && log.args.length > 0 && (
                                        <span className="text-gray-600 text-[10px]">
                                            {JSON.stringify(log.args).substring(0, 100)}
                                        </span>
                                    )}
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>
        </SettingsCard>
    );
};

// Debug Log Section Component (log levels card of the application logs sub-tab)
export const DebugLogSection: React.FC = () => {
    const { t } = useTranslation();
    const [debugConfig, setDebugConfig] = useState<{ debug: boolean; verbose: boolean } | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        void loadConfig();
    }, []);

    const loadConfig = async () => {
        setIsLoading(true);
        try {
            const response = await api.get<{ debug: boolean; verbose: boolean }>('/api/debug/config');
            if (response.success && response.result) {
                setDebugConfig(response.result);
            }
        } catch (error) {
            console.error('[DebugLogSection] Error loading config:', error);
        } finally {
            setIsLoading(false);
        }
    };

    const handleToggle = async (field: 'debug' | 'verbose', enabled: boolean) => {
        if (!debugConfig) return;
        setIsSaving(true);
        try {
            const newConfig = { ...debugConfig, [field]: enabled };
            const response = await api.post<{ debug: boolean; verbose: boolean }>('/api/debug/config', newConfig);
            if (response.success && response.result) {
                setDebugConfig(response.result);
            }
        } catch (error) {
            console.error('[DebugLogSection] Error setting config:', error);
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <SettingsCard icon={Monitor} color="bg-violet-500/15 text-violet-300" title={t('debug.logLevelsTitle')}>
            {isLoading || !debugConfig ? (
                <div className="flex items-center gap-2 py-4 text-sm text-gray-500">
                    <Loader2 size={16} className="animate-spin" />
                    {t('debug.loading')}
                </div>
            ) : (
                <>
                    <SettingRow label={t('debug.debugLogsLabel')} help={t('debug.debugLogsDesc')}>
                        <Switch
                            enabled={debugConfig.debug}
                            onChange={(enabled) => handleToggle('debug', enabled)}
                            disabled={isSaving}
                            label={t('debug.debugLogsLabel')}
                        />
                    </SettingRow>
                    <SettingRow sub label={t('debug.verboseLogsLabel')} help={t('debug.verboseLogsDesc')} disabled={!debugConfig.debug}>
                        <Switch
                            enabled={debugConfig.verbose}
                            onChange={(enabled) => handleToggle('verbose', enabled)}
                            disabled={isSaving || !debugConfig.debug}
                            label={t('debug.verboseLogsLabel')}
                        />
                    </SettingRow>
                    <p className={`flex items-start gap-2 py-3 text-xs ${debugConfig.debug ? 'text-amber-400' : 'text-blue-400'}`}>
                        <Info size={14} className="shrink-0 mt-0.5" />
                        {debugConfig.debug ? t('debug.debugEnabledMessage') : t('debug.debugDisabledMessage')}
                    </p>
                </>
            )}
        </SettingsCard>
    );
};

/** Whole Info screen: frame, sub-tab pill bar (same look as the MCP screen) and the active sub-tab. */
export const InfoSettingsSection: React.FC<{ subTab: InfoSubTab; onSubTabChange: (tab: InfoSubTab) => void }> = ({ subTab, onSubTabChange }) => {
    const { t } = useTranslation();
    const tabs: SubTabItem<InfoSubTab>[] = [
        { id: 'logviewr', label: 'LogviewR', icon: Info },
        { id: 'applogs', label: t('debug.appLogsTitle'), icon: FileText }
    ];

    return (
        <Section title={t('info.title')} icon={Info} iconColor="teal">
            <div className="space-y-5">
                <SubTabBar
                    tabs={tabs}
                    active={subTab}
                    onChange={onSubTabChange}
                    activeClass="bg-teal-500/15 border-teal-500/40 text-teal-300"
                />

                {subTab === 'logviewr' && <InfoSection />}

                {subTab === 'applogs' && (
                    <div className="space-y-5">
                        <DebugLogSection />
                        <AppLogsSection />
                    </div>
                )}
            </div>
        </Section>
    );
};
