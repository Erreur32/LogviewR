/**
 * Administration > Analysis (/settings/analysis)
 *
 * Settings of the Analysis page (/analysis): which logs are scanned, scan limits and the
 * suspicious-entry checks. Saved automatically 500 ms after each change.
 * Layout: one card per topic, every row = label + help on the left, control in a fixed
 * right column so all inputs line up.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BarChart3, Clock, Gauge, Loader2, ScanSearch, ShieldAlert, ShieldCheck } from 'lucide-react';
import { api } from '../api/client';
import { getPluginIcon } from '../utils/pluginIcons';
import { useAnalysisStore } from '../stores/analysisStore';
import { Section } from './SettingsSection';
import { Switch, NumberField, SettingRow, SettingsCard, SaveStatus, MasterBar, FIELD_CLASS, type SaveState } from './settings/SettingsUi';

type Depth = 'light' | 'normal' | 'deep';

interface AnalysisConfig {
    errorSummaryEnabled: boolean;
    enabledPlugins: string[];
    maxFilesPerPlugin: number;
    maxFileSizeBytes: number;
    securityCheckEnabled: boolean;
    securityCheckDepth: Depth;
    suspiciousDetect403: boolean;
    suspiciousDetectInjection: boolean;
    suspiciousDetectBruteforce: boolean;
    suspiciousBruteforceThreshold: number;
    suspiciousIpAllowlist: string[];
}

const DEFAULT_CONFIG: AnalysisConfig = {
    errorSummaryEnabled: false,
    enabledPlugins: ['host-system'],
    maxFilesPerPlugin: 30,
    maxFileSizeBytes: 200 * 1024 * 1024,
    securityCheckEnabled: true,
    securityCheckDepth: 'normal',
    suspiciousDetect403: true,
    suspiciousDetectInjection: true,
    suspiciousDetectBruteforce: true,
    suspiciousBruteforceThreshold: 5,
    suspiciousIpAllowlist: []
};

const PLUGINS: { id: string; label: string }[] = [
    { id: 'host-system', label: 'System' },
    { id: 'apache', label: 'Apache' },
    { id: 'npm', label: 'NPM' },
    { id: 'nginx', label: 'Nginx' }
];
const MB = 1024 * 1024;

export const AnalysisSettingsSection: React.FC = () => {
    const { t } = useTranslation();
    const [config, setConfig] = useState<AnalysisConfig>(DEFAULT_CONFIG);
    const [allowlistDraft, setAllowlistDraft] = useState('');
    const [logViewerMaxLines, setLogViewerMaxLines] = useState(50000);
    const [loading, setLoading] = useState(true);
    const [saveState, setSaveState] = useState<SaveState>('idle');
    const [saveError, setSaveError] = useState<string | null>(null);
    const justLoadedRef = useRef(false);
    const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const update = <K extends keyof AnalysisConfig>(key: K, value: AnalysisConfig[K]) => setConfig((prev) => ({ ...prev, [key]: value }));

    useEffect(() => {
        let cancelled = false;
        Promise.all([
            api.get<Partial<AnalysisConfig>>('/api/settings/analysis'),
            api.get<{ logViewerMaxLines?: number }>('/api/system/general')
        ])
            .then(([analysisRes, generalRes]) => {
                if (cancelled) return;
                if (analysisRes.success && analysisRes.result) {
                    const loaded = { ...DEFAULT_CONFIG, ...analysisRes.result };
                    setConfig(loaded);
                    setAllowlistDraft(loaded.suspiciousIpAllowlist.join('\n'));
                } else {
                    setSaveState('error');
                    setSaveError(t('analysis.loadFailed'));
                }
                if (generalRes.success && typeof generalRes.result?.logViewerMaxLines === 'number') {
                    setLogViewerMaxLines(generalRes.result.logViewerMaxLines);
                }
                justLoadedRef.current = true;
            })
            .catch(() => {
                if (!cancelled) { setSaveState('error'); setSaveError(t('analysis.loadFailed')); }
            })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [t]);

    // Auto-save 500 ms after the last change (not after the initial load)
    useEffect(() => {
        if (loading) return;
        if (justLoadedRef.current) { justLoadedRef.current = false; return; }
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => {
            setSaveState('saving');
            Promise.all([
                api.put('/api/settings/analysis', config),
                api.put('/api/system/general', { logViewerMaxLines })
            ])
                .then(([analysisRes, generalRes]) => {
                    if (analysisRes.success && generalRes.success) {
                        useAnalysisStore.getState().setEnabled(config.errorSummaryEnabled);
                        setSaveState('saved');
                        setSaveError(null);
                    } else {
                        setSaveState('error');
                        setSaveError(analysisRes.error?.message ?? generalRes.error?.message ?? t('analysis.saveFailed'));
                    }
                })
                .catch((err) => { setSaveState('error'); setSaveError(err?.message ?? t('analysis.saveFailed')); });
        }, 500);
        return () => { if (saveTimerRef.current) clearTimeout(saveTimerRef.current); };
    }, [config, logViewerMaxLines, loading, t]);

    const commitAllowlist = () => {
        const parsed = [...new Set(allowlistDraft.split(/[\n,]/).map((ip) => ip.trim()).filter(Boolean))];
        setAllowlistDraft(parsed.join('\n'));
        update('suspiciousIpAllowlist', parsed);
    };

    const togglePlugin = (id: string) => update('enabledPlugins', config.enabledPlugins.includes(id)
        ? config.enabledPlugins.filter((p) => p !== id)
        : [...config.enabledPlugins, id]);

    const off = !config.errorSummaryEnabled;
    const securityOff = off || !config.securityCheckEnabled;

    const statusLabels: Record<SaveState, string> = {
        saving: t('analysis.saving'),
        saved: t('analysis.savedNextScan'),
        error: saveError ?? t('analysis.saveFailed'),
        idle: t('analysis.autoSave')
    };

    return (
        <Section title={t('analysis.title')} icon={BarChart3} iconColor="cyan">
            {loading ? (
                <div className="flex items-center gap-2 py-6 text-gray-400">
                    <Loader2 size={18} className="animate-spin" />
                    <span>{t('admin.loading')}</span>
                </div>
            ) : (
                <div className="space-y-5">
                    {/* Master switch + save status */}
                    <MasterBar
                        title={t('analysis.enableErrorSummary')}
                        help={t('analysis.enableErrorSummaryDesc')}
                        switchProps={{ enabled: config.errorSummaryEnabled, onChange: (v) => update('errorSummaryEnabled', v) }}
                        right={<SaveStatus state={saveState} labels={statusLabels} />}
                    />

                    <p className="flex items-start gap-2 text-xs text-gray-400 px-1">
                        <Clock size={14} className="shrink-0 mt-0.5 text-cyan-400" />
                        {t('analysis.whenScanRuns')}
                    </p>

                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                        {/* What is scanned */}
                        <SettingsCard icon={ScanSearch} color="bg-cyan-500/15 text-cyan-400" title={t('analysis.cardScanTitle')} description={t('analysis.currentSearchWhatIsSearched')}>
                            <div className={`py-3.5 ${off ? 'opacity-50' : ''}`}>
                                <p className="text-sm font-medium text-gray-100">{t('analysis.pluginsToInclude')}</p>
                                <p className="text-xs text-gray-500 mt-0.5 mb-3">{t('analysis.pluginsMustBeEnabled')}</p>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                    {PLUGINS.map(({ id, label }) => {
                                        const on = config.enabledPlugins.includes(id);
                                        return (
                                            <button
                                                key={id}
                                                type="button"
                                                aria-pressed={on}
                                                disabled={off}
                                                onClick={() => togglePlugin(id)}
                                                className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-colors disabled:cursor-not-allowed ${on
                                                    ? 'border-cyan-500/50 bg-cyan-500/10 text-white'
                                                    : 'border-gray-700 bg-transparent text-gray-400 hover:border-gray-600 hover:text-gray-200'}`}
                                            >
                                                <img src={getPluginIcon(id)} alt="" className={`w-4 h-4 ${on ? '' : 'opacity-50 grayscale'}`} />
                                                <span className="flex-1 text-left">{label}</span>
                                                <span className={`h-2 w-2 rounded-full ${on ? 'bg-emerald-400' : 'bg-gray-600'}`} />
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                            <SettingRow label={t('analysis.maxFilesPerPlugin')} help={t('analysis.maxFilesPerPluginDesc')} disabled={off}>
                                <NumberField label={t('analysis.maxFilesPerPlugin')} value={config.maxFilesPerPlugin} min={1} max={100} unit={t('analysis.unitFiles')} onChange={(v) => update('maxFilesPerPlugin', v)} disabled={off} />
                            </SettingRow>
                            <SettingRow label={t('analysis.maxFileSizeMb')} help={t('analysis.maxFileSizeMbDesc')} disabled={off}>
                                <NumberField label={t('analysis.maxFileSizeMb')} value={Math.round(config.maxFileSizeBytes / MB)} min={1} max={512} unit={t('analysis.unitMb')} onChange={(v) => update('maxFileSizeBytes', v * MB)} disabled={off} />
                            </SettingRow>
                            <SettingRow label={t('analysis.securityCheckDepth')} help={t('analysis.securityCheckDepthDesc')} disabled={off}>
                                <select
                                    value={config.securityCheckDepth}
                                    disabled={off}
                                    aria-label={t('analysis.securityCheckDepth')}
                                    onChange={(e) => update('securityCheckDepth', e.target.value as Depth)}
                                    className={`w-48 ${FIELD_CLASS}`}
                                >
                                    <option value="light">{t('analysis.depthLight')}</option>
                                    <option value="normal">{t('analysis.depthNormal')}</option>
                                    <option value="deep">{t('analysis.depthDeep')}</option>
                                </select>
                            </SettingRow>
                            <SettingRow label={t('admin.general.defaultPageSection.logViewerMaxLinesTitle')} help={t('admin.general.defaultPageSection.logViewerMaxLinesDescription')}>
                                <NumberField
                                    label={t('admin.general.defaultPageSection.logViewerMaxLinesTitle')}
                                    value={logViewerMaxLines}
                                    min={1000}
                                    max={100000}
                                    step={1000}
                                    unit={t('admin.general.defaultPageSection.logViewerMaxLinesUnit')}
                                    onChange={setLogViewerMaxLines}
                                />
                            </SettingRow>
                        </SettingsCard>

                        {/* Suspicious entries */}
                        <SettingsCard icon={ShieldAlert} color="bg-red-500/15 text-red-400" title={t('analysis.securityCheckSection')} description={t('analysis.securityCheckSectionDesc')}>
                            <SettingRow label={t('analysis.suspiciousEnabled')} help={t('analysis.suspiciousEnabledDesc')} disabled={off}>
                                <Switch enabled={config.securityCheckEnabled} onChange={(v) => update('securityCheckEnabled', v)} disabled={off} label={t('analysis.suspiciousEnabled')} />
                            </SettingRow>
                            <SettingRow sub label={t('analysis.suspiciousOption403')} help={t('analysis.suspiciousOption403Desc')} disabled={securityOff}>
                                <Switch enabled={config.suspiciousDetect403} onChange={(v) => update('suspiciousDetect403', v)} disabled={securityOff} label={t('analysis.suspiciousOption403')} />
                            </SettingRow>
                            <SettingRow sub label={t('analysis.suspiciousOptionInjection')} help={t('analysis.suspiciousOptionInjectionDesc')} disabled={securityOff}>
                                <Switch enabled={config.suspiciousDetectInjection} onChange={(v) => update('suspiciousDetectInjection', v)} disabled={securityOff} label={t('analysis.suspiciousOptionInjection')} />
                            </SettingRow>
                            <SettingRow sub label={t('analysis.suspiciousOptionBruteforce')} help={t('analysis.suspiciousOptionBruteforceDesc')} disabled={securityOff}>
                                <Switch enabled={config.suspiciousDetectBruteforce} onChange={(v) => update('suspiciousDetectBruteforce', v)} disabled={securityOff} label={t('analysis.suspiciousOptionBruteforce')} />
                            </SettingRow>
                            <SettingRow sub label={t('analysis.suspiciousBruteforceThreshold')} help={t('analysis.suspiciousBruteforceThresholdDesc')} disabled={securityOff || !config.suspiciousDetectBruteforce}>
                                <NumberField
                                    label={t('analysis.suspiciousBruteforceThreshold')}
                                    value={config.suspiciousBruteforceThreshold}
                                    min={3}
                                    max={50}
                                    unit={t('analysis.unitAttempts')}
                                    onChange={(v) => update('suspiciousBruteforceThreshold', v)}
                                    disabled={securityOff || !config.suspiciousDetectBruteforce}
                                />
                            </SettingRow>
                            <div className={`py-3.5 ${securityOff ? 'opacity-50' : ''}`}>
                                <label htmlFor="analysis-ip-allowlist" className="flex items-center gap-2 text-sm font-medium text-gray-100">
                                    <ShieldCheck size={15} className="text-emerald-400" />
                                    {t('analysis.suspiciousIpAllowlist')}
                                </label>
                                <p className="text-xs text-gray-500 mt-0.5 mb-2">{t('analysis.suspiciousIpAllowlistDesc')}</p>
                                <textarea
                                    id="analysis-ip-allowlist"
                                    value={allowlistDraft}
                                    onChange={(e) => setAllowlistDraft(e.target.value)}
                                    onBlur={commitAllowlist}
                                    disabled={securityOff}
                                    placeholder={t('analysis.suspiciousIpAllowlistPlaceholder')}
                                    rows={4}
                                    className={`w-full font-mono ${FIELD_CLASS}`}
                                />
                                <p className="flex items-center gap-1.5 text-xs text-gray-500 mt-2">
                                    <Gauge size={13} />
                                    {t('analysis.webPluginsErrorsAlways')} {t('analysis.systemLogsLater')}
                                </p>
                            </div>
                        </SettingsCard>
                    </div>
                </div>
            )}
        </Section>
    );
};
