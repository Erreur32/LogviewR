/**
 * Administration > Database (/settings/database)
 *
 * SQLite overview, engine statistics, health checks and VACUUM, performance tuning
 * (PRAGMA settings, saved with an explicit button) and backups (logviewr.conf export/import,
 * Fail2ban snapshot counters, manual copy of the SQLite file).
 * Layout follows /settings/analysis: one card per topic, every row = label + help on the left,
 * value or control in the fixed right column.
 */

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    AlertCircle, Archive, BarChart3, CheckCircle, Database, Download, ExternalLink, FileText,
    HardDrive, HardDriveDownload, Loader2, RefreshCw, Save, Server, Shield, Table2, Upload
} from 'lucide-react';
import { api } from '../api/client';
import { formatBytes } from '../utils/constants';
import { getVersionString } from '../constants/version';
import { usePluginStore } from '../stores/pluginStore';
import { Section } from './SettingsSection';
import { Switch, NumberField, SettingRow, SettingBlock, SettingsCard, SaveStatus, MasterBar, FIELD_CLASS, type SaveState } from './settings/SettingsUi';

type NavigateTarget = 'plugins' | 'users' | 'fail2ban';

// Database stats from /api/database/stats (engine stats, not purge)
interface DbEngineStats {
    pageSize: number;
    pageCount: number;
    cacheSize: number;
    synchronous: number;
    journalMode: string;
    walSize: number;
    dbSize: number;
}

interface DbHealthResult {
    ok: boolean;
    full: boolean;
    checks: Record<string, string>[];
    freelistCount: number;
    pageCount: number;
    pageSize: number;
    fragmentation: number;
}

interface VacuumResult { ok: boolean; beforeSize: number; afterSize: number; saved: number }

type DatabaseConfig = {
    walMode: 'WAL' | 'DELETE' | 'TRUNCATE' | 'PERSIST' | 'MEMORY' | 'OFF';
    walCheckpointInterval: number;
    walAutoCheckpoint: boolean;
    synchronous: 0 | 1 | 2;
    cacheSize: number;
    busyTimeout: number;
    tempStore: 0 | 1 | 2;
    optimizeForDocker: boolean;
};

interface F2bCounts {
    configSnapshots: number;
    dbSnapshots: number;
    iptablesBackups: number;
    ipsetBackups: number;
}

/** Small outlined action button, tinted by `tone`. */
const TONES = {
    emerald: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20',
    blue: 'bg-blue-500/10 border-blue-500/30 text-blue-400 hover:bg-blue-500/20',
    amber: 'bg-amber-500/10 border-amber-500/30 text-amber-400 hover:bg-amber-500/20',
    gray: 'bg-gray-800/50 border-gray-700 text-gray-300 hover:bg-gray-700/50'
} as const;
const actionBtn = (tone: keyof typeof TONES) =>
    `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${TONES[tone]}`;

/** Read-only value shown in the right column of a SettingRow. */
const Value: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
    <span className={`font-mono text-sm tabular-nums ${className ?? 'text-gray-200'}`}>{children}</span>
);

const InlineError: React.FC<{ text: string }> = ({ text }) => (
    <p className="flex items-center gap-1.5 py-3 text-xs text-red-400"><AlertCircle size={13} />{text}</p>
);

const LoadingLine: React.FC<{ text: string }> = ({ text }) => (
    <div className="flex items-center gap-2 py-4 text-sm text-gray-400"><Loader2 size={14} className="animate-spin" />{text}</div>
);

// ── Performance card (PRAGMA settings) ──────────────────────────────────────

const PerformanceCard: React.FC = () => {
    const { t } = useTranslation();
    const [dbConfig, setDbConfig] = useState<DatabaseConfig>({
        walMode: 'WAL',
        walCheckpointInterval: 1000,
        walAutoCheckpoint: true,
        synchronous: 1,
        cacheSize: -64000,
        busyTimeout: 5000,
        tempStore: 0,
        optimizeForDocker: true
    });
    const [isLoading, setIsLoading] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    useEffect(() => {
        const loadDbConfig = async () => {
            setIsLoading(true);
            try {
                const response = await api.get<DatabaseConfig>('/api/database/config');
                if (response.success && response.result) {
                    setDbConfig(response.result);
                } else {
                    setMessage({ type: 'error', text: response.error?.message || t('common.errors.loadFailed') });
                }
            } catch (error: unknown) {
                console.error('Failed to load DB config:', error);
                setMessage({ type: 'error', text: t('common.errors.loadFailed') });
            } finally {
                setIsLoading(false);
            }
        };
        void loadDbConfig();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleSave = async () => {
        setIsSaving(true);
        setMessage(null);
        try {
            const response = await api.post<DatabaseConfig>('/api/database/config', dbConfig);
            if (response.success && response.result) {
                setDbConfig(response.result);
                setMessage({ type: 'success', text: t('common.savedSuccessfully') });
                setTimeout(() => setMessage(null), 3000);
            } else {
                setMessage({ type: 'error', text: response.error?.message || t('common.errors.saveFailed') });
            }
        } catch {
            setMessage({ type: 'error', text: t('common.errors.saveFailed') });
        } finally {
            setIsSaving(false);
        }
    };

    const update = <K extends keyof DatabaseConfig>(key: K, value: DatabaseConfig[K]) => setDbConfig((prev) => ({ ...prev, [key]: value }));

    const saveState: SaveState = isSaving ? 'saving' : message?.type === 'success' ? 'saved' : message?.type === 'error' ? 'error' : 'idle';
    const statusLabels: Record<SaveState, string> = {
        saving: t('admin.general.network.saving'),
        saved: message?.text ?? '',
        error: message?.text ?? '',
        idle: ''
    };

    return (
        <SettingsCard icon={HardDrive} color="bg-cyan-500/15 text-cyan-400" title={t('database.performanceTitle')}>
            {isLoading ? (
                <LoadingLine text={t('common.loadingConfig')} />
            ) : (
                <>
                    <SettingRow label={t('database.perf.dockerOpt')} help={t('database.perf.dockerOptDesc')}>
                        <Switch label={t('database.perf.dockerOpt')} enabled={dbConfig.optimizeForDocker} onChange={(v) => update('optimizeForDocker', v)} />
                    </SettingRow>
                    <SettingRow label={t('database.perf.walAutoCheckpoint')} help={t('database.perf.walAutoCheckpointDesc')}>
                        <Switch label={t('database.perf.walAutoCheckpoint')} enabled={dbConfig.walAutoCheckpoint} onChange={(v) => update('walAutoCheckpoint', v)} />
                    </SettingRow>
                    <SettingRow label={t('database.perf.walMode')} help={t('database.perf.walModeDesc')} htmlFor="db-wal-mode">
                        <select id="db-wal-mode" value={dbConfig.walMode} onChange={(e) => update('walMode', e.target.value as DatabaseConfig['walMode'])} className={`${FIELD_CLASS} w-48`}>
                            <option value="WAL">{t('database.perf.walRecommended')}</option>
                            <option value="DELETE">DELETE</option>
                            <option value="TRUNCATE">TRUNCATE</option>
                            <option value="PERSIST">PERSIST</option>
                            <option value="MEMORY">MEMORY</option>
                            <option value="OFF">OFF</option>
                        </select>
                    </SettingRow>
                    <SettingRow label={t('database.perf.syncMode')} help={t('database.perf.syncModeDesc')} htmlFor="db-sync-mode">
                        <select id="db-sync-mode" value={dbConfig.synchronous} onChange={(e) => update('synchronous', Number.parseInt(e.target.value) as 0 | 1 | 2)} className={`${FIELD_CLASS} w-48`}>
                            <option value="0">{t('database.perf.syncOff')}</option>
                            <option value="1">{t('database.perf.syncNormal')}</option>
                            <option value="2">{t('database.perf.syncFull')}</option>
                        </select>
                    </SettingRow>
                    <SettingRow label={t('database.perf.cacheSize')} help={t('database.perf.cacheSizeDesc')}>
                        {/* Negative values are allowed (KB), so NumberField (clamped, min fallback) does not fit: same look, own parsing */}
                        <div className="flex items-stretch w-48 rounded-lg border border-gray-700 overflow-hidden focus-within:border-cyan-500/60 focus-within:ring-1 focus-within:ring-cyan-500/30">
                            <input
                                type="number"
                                aria-label={t('database.perf.cacheSize')}
                                value={dbConfig.cacheSize}
                                onChange={(e) => update('cacheSize', Number.parseInt(e.target.value) || -64000)}
                                className="w-full min-w-0 border-0 rounded-none lv-inset px-3 py-1.5 text-sm text-right text-white tabular-nums focus:outline-none"
                            />
                            <span className="flex items-center justify-center shrink-0 w-20 border-l border-gray-700 lv-muted text-xs text-gray-400 whitespace-nowrap">
                                {formatBytes(Math.abs(dbConfig.cacheSize) * 1024)}
                            </span>
                        </div>
                    </SettingRow>
                    <SettingRow label={t('database.perf.lockTimeout')} help={t('database.perf.lockTimeoutDesc')}>
                        <NumberField label={t('database.perf.lockTimeout')} value={dbConfig.busyTimeout} min={1000} max={60000} step={1000} unit="ms" onChange={(v) => update('busyTimeout', v)} />
                    </SettingRow>
                    <div className="flex items-center justify-end gap-3 py-3.5">
                        {saveState !== 'idle' && <SaveStatus state={saveState} labels={statusLabels} />}
                        <button
                            type="button"
                            onClick={() => { void handleSave(); }}
                            disabled={isSaving}
                            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-sm font-medium text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                            {t('database.perf.save')}
                        </button>
                    </div>
                </>
            )}
        </SettingsCard>
    );
};

// ── Backups card ────────────────────────────────────────────────────────────

const BackupsCard: React.FC<{ fail2banEnabled: boolean; onNavigateToPage?: (page: NavigateTarget) => void }> = ({ fail2banEnabled, onNavigateToPage }) => {
    const { t } = useTranslation();
    const [isExporting, setIsExporting] = useState(false);
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [configMsg, setConfigMsg] = useState<{ ok: boolean; text: string } | null>(null);
    const [f2bCounts, setF2bCounts] = useState<F2bCounts | null>(null);
    const [f2bLoading, setF2bLoading] = useState(false);

    useEffect(() => {
        if (!fail2banEnabled) return;
        setF2bLoading(true);
        const base = '/api/plugins/fail2ban';
        Promise.all([
            api.get<{ snapshots: unknown[] }>(`${base}/backup/snapshots`),
            api.get<{ snapshots: unknown[] }>(`${base}/db-snapshots`),
            api.get<unknown[]>(`${base}/iptables/backups`),
            api.get<unknown[]>(`${base}/ipset/backups`),
        ]).then(([cfg, db, ipt, ips]) => {
            setF2bCounts({
                configSnapshots: (cfg.result?.snapshots ?? []).length,
                dbSnapshots: (db.result?.snapshots ?? []).length,
                iptablesBackups: Array.isArray(ipt.result) ? ipt.result.length : 0,
                ipsetBackups: Array.isArray(ips.result) ? ips.result.length : 0,
            });
        }).catch(() => setF2bCounts(null))
            .finally(() => setF2bLoading(false));
    }, [fail2banEnabled]);

    const handleExport = async () => {
        setIsExporting(true); setConfigMsg(null);
        try {
            const res = await api.get<{ content: string }>('/api/config/export');
            if (!res.result) throw new Error(t('database.backups.emptyResponse'));
            const blob = new Blob([res.result.content], { type: 'text/plain' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url; a.download = 'logviewr.conf';
            document.body.appendChild(a); a.click();
            document.body.removeChild(a); URL.revokeObjectURL(url);
            setConfigMsg({ ok: true, text: t('database.backups.exportSuccess') });
        } catch (e: any) {
            setConfigMsg({ ok: false, text: e?.message || t('database.backups.exportError') });
        } finally { setIsExporting(false); }
    };

    const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setSelectedFile(file); setConfigMsg(null);
        try {
            const content = await file.text();
            const res = await api.post<{ imported: number; message: string }>('/api/config/import', { content });
            if (!res.success) throw new Error(res.error?.message || t('database.backups.importErrorGeneric'));
            setConfigMsg({ ok: true, text: res.result?.message || t('database.backups.importSuccess', { count: res.result?.imported }) });
            setTimeout(() => window.location.reload(), 2000);
        } catch (err: any) {
            setConfigMsg({ ok: false, text: err?.message || t('database.backups.importError') });
            setSelectedFile(null);
        }
        e.target.value = '';
    };

    const counters: [number, string][] = f2bCounts ? [
        [f2bCounts.configSnapshots, t('database.backups.configSnapshots')],
        [f2bCounts.dbSnapshots, t('database.backups.dbSnapshots')],
        [f2bCounts.iptablesBackups, t('database.backups.iptablesBackups')],
        [f2bCounts.ipsetBackups, t('database.backups.ipsetBackups')],
    ] : [];

    return (
        <SettingsCard icon={Archive} color="bg-amber-500/15 text-amber-400" title={t('database.backups.title')}>
            {/* logviewr.conf export / import */}
            <SettingBlock icon={FileText} label={`${t('database.backups.appConfig')} (logviewr.conf)`} help={t('database.backups.appConfigDesc')}>
                <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => { void handleExport(); }} disabled={isExporting} className={actionBtn('amber')}>
                        {isExporting ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
                        {t('database.backups.exportConf')}
                    </button>
                    <label className={`${actionBtn('gray')} cursor-pointer`}>
                        <Upload size={12} />
                        {selectedFile ? selectedFile.name : t('database.backups.importConf')}
                        <input type="file" accept=".conf" onChange={handleImport} className="hidden" />
                    </label>
                </div>
                {configMsg && (
                    <p className={`flex items-center gap-1.5 mt-2 text-xs ${configMsg.ok ? 'text-emerald-400' : 'text-red-400'}`}>
                        {configMsg.ok ? <CheckCircle size={12} /> : <AlertCircle size={12} />}
                        {configMsg.text}
                    </p>
                )}
            </SettingBlock>

            {/* Fail2ban snapshots */}
            <SettingBlock
                icon={Shield}
                label="Fail2ban"
                help={fail2banEnabled
                    ? <>{t('database.backups.f2bManaged')} <strong className="text-gray-300">{t('database.backups.f2bManagedTab')}</strong>{t('database.backups.f2bManagedSuffix')}</>
                    : t('database.backups.f2bDisabledHint')}
            >
                <div className="flex flex-wrap items-center gap-3">
                    <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${fail2banEnabled ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}>
                        {fail2banEnabled ? t('database.backups.f2bActive') : t('database.backups.f2bInactive')}
                    </span>
                    {fail2banEnabled ? (
                        <button type="button" onClick={() => onNavigateToPage?.('fail2ban')} className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300 transition-colors">
                            {t('database.backups.open')} <ExternalLink size={11} />
                        </button>
                    ) : (
                        <button type="button" onClick={() => onNavigateToPage?.('plugins')} className="inline-flex items-center gap-1 text-xs text-amber-400 hover:text-amber-300 transition-colors">
                            {t('database.backups.enableInPlugins')} <ExternalLink size={11} />
                        </button>
                    )}
                </div>
                {fail2banEnabled && f2bLoading && (
                    <p className="flex items-center gap-1.5 mt-2 text-xs text-gray-500"><Loader2 size={11} className="animate-spin" /> {t('database.backups.loadingCounts')}</p>
                )}
                {fail2banEnabled && !f2bLoading && counters.length > 0 && (
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-6">
                        {counters.map(([n, label]) => (
                            <div key={label} className="flex items-center justify-between py-1.5 border-b lv-border">
                                <span className="text-xs text-gray-400">{label}</span>
                                <span className={`text-xs font-mono font-semibold px-1.5 py-0.5 rounded ${n > 0 ? 'bg-emerald-500/12 text-emerald-400' : 'bg-gray-700/40 text-gray-500'}`}>{n}</span>
                            </div>
                        ))}
                    </div>
                )}
            </SettingBlock>

            {/* Manual SQLite copy */}
            <SettingBlock icon={HardDriveDownload} label={`${t('database.backups.sqliteManual')} (${t('database.backups.sqliteManualSub')})`} help={t('database.backups.sqliteManualDesc')}>
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-gray-700 lv-inset">
                    <Server size={12} className="text-gray-500 shrink-0" />
                    <code className="text-xs text-gray-300 font-mono">/app/data/dashboard.db</code>
                    <span className="text-xs text-gray-600 ml-auto">{t('database.backups.dockerVolume')}</span>
                </div>
            </SettingBlock>
        </SettingsCard>
    );
};

// ── Screen ──────────────────────────────────────────────────────────────────

const TABLES: [string, string][] = [
    ['users', 'database.tableUsers'],
    ['plugin_configs', 'database.tablePluginConfigs'],
    ['log_sources', 'database.tableLogSources'],
    ['log_files', 'database.tableLogFiles'],
    ['logs', 'database.tableLogs'],
    ['user_plugin_permissions', 'database.tableUserPluginPermissions'],
    ['app_config', 'database.tableAppConfig'],
];

export const DatabaseSection: React.FC<{ onNavigateToPage?: (page: NavigateTarget) => void }> = ({ onNavigateToPage }) => {
    const { t } = useTranslation();
    const { plugins } = usePluginStore();

    const [dbStats, setDbStats] = useState<DbEngineStats | null>(null);
    const [statsLoading, setStatsLoading] = useState(false);
    const [health, setHealth] = useState<DbHealthResult | null>(null);
    const [healthLoading, setHealthLoading] = useState(false);
    const [healthErr, setHealthErr] = useState<string | null>(null);
    const [vacuuming, setVacuuming] = useState(false);
    const [vacuumResult, setVacuumResult] = useState<VacuumResult | null>(null);
    const [vacuumErr, setVacuumErr] = useState<string | null>(null);

    const fail2banEnabled = plugins.some(p => p.id === 'fail2ban' && p.enabled);

    useEffect(() => {
        let cancelled = false;
        const fetchStats = async () => {
            setStatsLoading(true);
            try {
                const r = await api.get<DbEngineStats>('/api/database/stats');
                if (!cancelled && r.success && r.result) setDbStats(r.result);
            } finally { if (!cancelled) setStatsLoading(false); }
        };
        const fetchHealth = async () => {
            setHealthLoading(true);
            try {
                const r = await api.get<DbHealthResult>('/api/database/health');
                if (!cancelled && r.success && r.result) setHealth(r.result);
                else if (!cancelled) setHealthErr(t('database.checkLaunchFailed'));
            } catch { if (!cancelled) setHealthErr(t('database.networkError')); }
            finally { if (!cancelled) setHealthLoading(false); }
        };
        void fetchStats();
        void fetchHealth();
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const runCheck = async (full = false) => {
        setHealthLoading(true); setHealthErr(null); setHealth(null);
        try {
            const r = await api.get<DbHealthResult>(`/api/database/health${full ? '?full=1' : ''}`);
            if (r.success && r.result) setHealth(r.result);
            else setHealthErr(t('database.serverError'));
        } catch { setHealthErr(t('database.networkError')); }
        finally { setHealthLoading(false); }
    };

    const runVacuum = async () => {
        if (!window.confirm(t('database.vacuumConfirm'))) return;
        setVacuuming(true); setVacuumResult(null); setVacuumErr(null);
        try {
            const r = await api.post<VacuumResult>('/api/database/vacuum', {});
            if (r.success && r.result) setVacuumResult(r.result);
            else setVacuumErr(t('database.serverError'));
        } catch { setVacuumErr(t('database.networkError')); }
        finally { setVacuuming(false); }
    };

    const syncLabel = dbStats?.synchronous === 0 ? 'OFF' : dbStats?.synchronous === 1 ? 'NORMAL' : dbStats?.synchronous === 2 ? 'FULL' : String(dbStats?.synchronous ?? '-');
    const hasHealthIssue = !!health && (!health.ok || health.fragmentation > 10);

    const healthBadge = health
        ? hasHealthIssue
            ? <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-400">{health.ok ? t('database.fragmentedBadge', { pct: health.fragmentation }) : t('database.healthError')}</span>
            : <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">OK</span>
        : null;

    const statRows: [string, string][] = dbStats ? [
        [t('database.type'), 'SQLite'],
        [t('database.sizeEstimate'), formatBytes(dbStats.dbSize)],
        [t('database.journalMode'), dbStats.journalMode.toUpperCase()],
        [t('database.pageSize'), `${dbStats.pageSize} B`],
        [t('database.pageCount'), dbStats.pageCount.toLocaleString()],
        [t('database.synchronous'), syncLabel],
        [t('database.cache'), dbStats.cacheSize < 0 ? formatBytes(Math.abs(dbStats.cacheSize) * 1024) : t('database.cachePages', { count: dbStats.cacheSize })],
    ] : [];

    // Overview chips at the right of the top bar (was the separate "Informations" card)
    const overview: [string, string][] = [
        [t('admin.general.version'), getVersionString()],
        [t('admin.general.database'), 'SQLite'],
        [t('admin.general.authentication'), 'JWT'],
    ];

    return (
        <Section title={t('database.title')} icon={Database} iconColor="purple">
            <div className="space-y-5">
                <MasterBar
                    title={t('database.defaultDbTitle')}
                    help={t('database.defaultDbDesc')}
                    right={
                        <div className="flex flex-wrap items-center gap-2">
                            {overview.map(([label, value]) => (
                                <span key={label} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border lv-border lv-inset text-xs">
                                    <span className="text-gray-500">{label}</span>
                                    <span className="font-mono text-gray-200">{value}</span>
                                </span>
                            ))}
                        </div>
                    }
                />

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                    {/* Engine statistics */}
                    <SettingsCard
                        icon={BarChart3}
                        color="bg-purple-500/15 text-purple-400"
                        title={t('database.statsTitle')}
                        actions={dbStats ? <span className="text-xs px-2 py-0.5 rounded-full bg-purple-500/15 border border-purple-500/30 text-purple-400 font-mono">{formatBytes(dbStats.dbSize)}</span> : undefined}
                    >
                        {statsLoading ? (
                            <LoadingLine text={t('database.loading')} />
                        ) : dbStats ? (
                            statRows.map(([label, value]) => (
                                <SettingRow key={label} label={label}><Value>{value}</Value></SettingRow>
                            ))
                        ) : (
                            <p className="py-4 text-sm text-gray-400">{t('database.statsNotAvailable')}</p>
                        )}
                    </SettingsCard>

                    {/* Health, integrity and VACUUM */}
                    <SettingsCard
                        icon={Shield}
                        color={hasHealthIssue ? 'bg-amber-500/15 text-amber-400' : 'bg-emerald-500/15 text-emerald-400'}
                        title={t('database.healthTitle')}
                        description={t('database.vacuumHint')}
                        actions={healthBadge}
                    >
                        <div className="flex flex-wrap gap-2 py-3.5">
                            <button type="button" onClick={() => { void runCheck(false); }} disabled={healthLoading} className={actionBtn('emerald')}>
                                {healthLoading ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle size={13} />}
                                {t('database.checkQuick')}
                            </button>
                            <button type="button" onClick={() => { void runCheck(true); }} disabled={healthLoading} className={actionBtn('blue')}>
                                {healthLoading ? <Loader2 size={13} className="animate-spin" /> : <Shield size={13} />}
                                {t('database.checkFull')}
                            </button>
                            <button type="button" onClick={() => { void runVacuum(); }} disabled={vacuuming || healthLoading} className={actionBtn('amber')}>
                                {vacuuming ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                                {t('database.vacuum')}
                            </button>
                        </div>

                        {healthErr && <InlineError text={healthErr} />}

                        {health && (
                            <>
                                <p className={`flex items-center gap-1.5 py-3 text-sm font-medium ${health.ok ? 'text-emerald-400' : 'text-red-400'}`}>
                                    {health.ok ? <CheckCircle size={14} /> : <AlertCircle size={14} />}
                                    {health.full ? t('database.checkFull') : t('database.checkQuick')}: {health.ok ? t('database.noIssuesDetected') : t('database.issuesDetected')}
                                </p>
                                <SettingRow label={t('database.freePages')}>
                                    <Value className={health.freelistCount > 0 ? 'text-amber-400' : 'text-gray-200'}>{health.freelistCount.toLocaleString()}</Value>
                                </SettingRow>
                                <SettingRow
                                    label={t('database.fragmentationLabel')}
                                    help={health.fragmentation > 10 ? <span className="text-amber-400/80">{t('database.highFragmentation', { size: formatBytes(health.freelistCount * health.pageSize) })}</span> : undefined}
                                >
                                    <Value className={health.fragmentation > 20 ? 'text-red-400' : health.fragmentation > 10 ? 'text-amber-400' : 'text-emerald-400'}>{health.fragmentation}%</Value>
                                </SettingRow>
                                <SettingRow label={t('database.totalPages')}>
                                    <Value>{health.pageCount.toLocaleString()}</Value>
                                </SettingRow>
                                {!health.ok && health.checks.length > 1 && (
                                    <div className="py-3">
                                        <div className="space-y-1 text-xs text-red-300 font-mono bg-red-900/20 rounded-lg px-3 py-2 max-h-32 overflow-y-auto">
                                            {health.checks.slice(0, 20).map((row, i) => <div key={i}>{Object.values(row)[0]}</div>)}
                                        </div>
                                    </div>
                                )}
                            </>
                        )}

                        {vacuumErr && <InlineError text={vacuumErr} />}
                        {vacuumResult && (
                            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-xs text-emerald-400">
                                <CheckCircle size={13} />
                                {t('database.vacuumDone')}: {vacuumResult.saved > 0 ? t('database.vacuumSaved', { size: formatBytes(vacuumResult.saved) }) : t('database.vacuumNoSpace')}
                                <span className="ml-auto font-mono text-gray-500">{formatBytes(vacuumResult.beforeSize)} {'->'} {formatBytes(vacuumResult.afterSize)}</span>
                            </p>
                        )}
                    </SettingsCard>

                    <PerformanceCard />

                    <BackupsCard fail2banEnabled={fail2banEnabled} onNavigateToPage={onNavigateToPage} />

                    {/* Tables used by LogviewR */}
                    <SettingsCard icon={Table2} color="bg-blue-500/15 text-blue-400" title={t('database.tablesTitle')} className="xl:col-span-2">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 py-2">
                            {TABLES.map(([name, key]) => (
                                <div key={name} className="flex items-baseline gap-3 py-1.5 border-b lv-border text-xs">
                                    <code className="text-cyan-400 shrink-0 w-44">{name}</code>
                                    {/* The translation starts with "<name> - ": drop that prefix, the name is already shown */}
                                    <span className="text-gray-400">{t(key).replace(/^\S+ - /, '')}</span>
                                </div>
                            ))}
                        </div>
                    </SettingsCard>
                </div>
            </div>
        </Section>
    );
};
