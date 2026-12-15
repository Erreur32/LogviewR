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
import { BarChart3, CheckCircle2, Clock, Gauge, Loader2, ScanSearch, ShieldAlert, ShieldCheck, AlertCircle } from 'lucide-react';
import { api } from '../api/client';
import { getPluginIcon } from '../utils/pluginIcons';
import { useAnalysisStore } from '../stores/analysisStore';
import { Section } from './SettingsSection';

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

const clamp = (value: string, min: number, max: number) => Math.max(min, Math.min(max, Number.parseInt(value, 10) || min));

const Switch: React.FC<{ enabled: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }> = ({ enabled, onChange, disabled, label }) => (
    <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!enabled)}
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/60 disabled:opacity-40 disabled:cursor-not-allowed ${enabled ? 'bg-emerald-500' : 'bg-gray-600'}`}
    >
        <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-5' : ''}`} />
    </button>
);

/** Number field with its unit, right-aligned digits, same width everywhere. */
const NumberField: React.FC<{ value: number; min: number; max: number; step?: number; unit: string; onChange: (v: number) => void; disabled?: boolean; label: string }> = ({ value, min, max, step, unit, onChange, disabled, label }) => (
    <div className={`flex items-center w-48 rounded-lg border border-gray-700 bg-[#0d1117] focus-within:border-cyan-500/60 focus-within:ring-1 focus-within:ring-cyan-500/30 ${disabled ? 'opacity-40' : ''}`}>
        <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={value}
            disabled={disabled}
            aria-label={label}
            onChange={(e) => onChange(clamp(e.target.value, min, max))}
            className="w-full min-w-0 bg-transparent px-3 py-1.5 text-sm text-right text-white tabular-nums focus:outline-none disabled:cursor-not-allowed"
        />
        <span className="shrink-0 px-2.5 py-1.5 border-l border-gray-700 text-xs text-gray-400 w-16 text-center">{unit}</span>
    </div>
);

/** One setting: label and help on the left, control in the fixed right column. */
const Row: React.FC<{ label: string; help?: string; children: React.ReactNode; sub?: boolean; disabled?: boolean; htmlFor?: string }> = ({ label, help, children, sub, disabled, htmlFor }) => (
    <div className={`grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_12rem] items-center gap-x-6 gap-y-2 py-3.5 ${sub ? 'sm:pl-5' : ''} ${disabled ? 'opacity-50' : ''}`}>
        <div className={`min-w-0 ${sub ? 'border-l-2 border-gray-800 pl-3' : ''}`}>
            <label htmlFor={htmlFor} className="block text-sm font-medium text-gray-100">{label}</label>
            {help && <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{help}</p>}
        </div>
        <div className="flex sm:justify-end">{children}</div>
    </div>
);

const Card: React.FC<{ icon: React.ElementType; color: string; title: string; description?: string; children: React.ReactNode; className?: string }> = ({ icon: Icon, color, title, description, children, className }) => (
    <section className={`rounded-xl border border-gray-800 bg-[#0f1115]/80 ${className ?? ''}`}>
        <header className="flex items-start gap-3 px-5 pt-4 pb-3 border-b border-gray-800">
            <span className={`p-2 rounded-lg ${color}`}><Icon size={18} /></span>
            <div className="min-w-0">
                <h3 className="text-sm font-semibold text-white">{title}</h3>
                {description && <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{description}</p>}
            </div>
        </header>
        <div className="px-5 divide-y divide-gray-800/80">{children}</div>
    </section>
);

export const AnalysisSettingsSection: React.FC = () => {
    const { t } = useTranslation();
    const [config, setConfig] = useState<AnalysisConfig>(DEFAULT_CONFIG);
    const [allowlistDraft, setAllowlistDraft] = useState('');
    const [logViewerMaxLines, setLogViewerMaxLines] = useState(50000);
    const [loading, setLoading] = useState(true);
    const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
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

    const status = {
        saving: { icon: <Loader2 size={14} className="animate-spin" />, text: t('analysis.saving'), cls: 'text-cyan-400' },
        saved: { icon: <CheckCircle2 size={14} />, text: t('analysis.savedNextScan'), cls: 'text-emerald-400' },
        error: { icon: <AlertCircle size={14} />, text: saveError ?? t('analysis.saveFailed'), cls: 'text-red-400' },
        idle: { icon: <CheckCircle2 size={14} />, text: t('analysis.autoSave'), cls: 'text-gray-500' }
    }[saveState];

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
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gray-800 bg-[#0f1115]/80 px-5 py-4">
                        <div className="flex items-center gap-4 min-w-0">
                            <Switch enabled={config.errorSummaryEnabled} onChange={(v) => update('errorSummaryEnabled', v)} label={t('analysis.enableErrorSummary')} />
                            <div className="min-w-0">
                                <p className="text-sm font-semibold text-white">{t('analysis.enableErrorSummary')}</p>
                                <p className="text-xs text-gray-500 mt-0.5">{t('analysis.enableErrorSummaryDesc')}</p>
                            </div>
                        </div>
                        <span className={`flex items-center gap-1.5 text-xs ${status.cls}`} aria-live="polite">{status.icon}{status.text}</span>
                    </div>

                    <p className="flex items-start gap-2 text-xs text-gray-400 px-1">
                        <Clock size={14} className="shrink-0 mt-0.5 text-cyan-400" />
                        {t('analysis.whenScanRuns')}
                    </p>

                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                        {/* What is scanned */}
                        <Card icon={ScanSearch} color="bg-cyan-500/15 text-cyan-400" title={t('analysis.cardScanTitle')} description={t('analysis.currentSearchWhatIsSearched')}>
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
                            <Row label={t('analysis.maxFilesPerPlugin')} help={t('analysis.maxFilesPerPluginDesc')} disabled={off}>
                                <NumberField label={t('analysis.maxFilesPerPlugin')} value={config.maxFilesPerPlugin} min={1} max={100} unit={t('analysis.unitFiles')} onChange={(v) => update('maxFilesPerPlugin', v)} disabled={off} />
                            </Row>
                            <Row label={t('analysis.maxFileSizeMb')} help={t('analysis.maxFileSizeMbDesc')} disabled={off}>
                                <NumberField label={t('analysis.maxFileSizeMb')} value={Math.round(config.maxFileSizeBytes / MB)} min={1} max={512} unit={t('analysis.unitMb')} onChange={(v) => update('maxFileSizeBytes', v * MB)} disabled={off} />
                            </Row>
                            <Row label={t('analysis.securityCheckDepth')} help={t('analysis.securityCheckDepthDesc')} disabled={off}>
                                <select
                                    value={config.securityCheckDepth}
                                    disabled={off}
                                    aria-label={t('analysis.securityCheckDepth')}
                                    onChange={(e) => update('securityCheckDepth', e.target.value as Depth)}
                                    className="w-48 px-3 py-1.5 rounded-lg border border-gray-700 bg-[#0d1117] text-sm text-white focus:outline-none focus:border-cyan-500/60 disabled:cursor-not-allowed"
                                >
                                    <option value="light">{t('analysis.depthLight')}</option>
                                    <option value="normal">{t('analysis.depthNormal')}</option>
                                    <option value="deep">{t('analysis.depthDeep')}</option>
                                </select>
                            </Row>
                            <Row label={t('admin.general.defaultPageSection.logViewerMaxLinesTitle')} help={t('admin.general.defaultPageSection.logViewerMaxLinesDescription')}>
                                <NumberField
                                    label={t('admin.general.defaultPageSection.logViewerMaxLinesTitle')}
                                    value={logViewerMaxLines}
                                    min={1000}
                                    max={100000}
                                    step={1000}
                                    unit={t('admin.general.defaultPageSection.logViewerMaxLinesUnit')}
                                    onChange={setLogViewerMaxLines}
                                />
                            </Row>
                        </Card>

                        {/* Suspicious entries */}
                        <Card icon={ShieldAlert} color="bg-red-500/15 text-red-400" title={t('analysis.securityCheckSection')} description={t('analysis.securityCheckSectionDesc')}>
                            <Row label={t('analysis.suspiciousEnabled')} help={t('analysis.suspiciousEnabledDesc')} disabled={off}>
                                <Switch enabled={config.securityCheckEnabled} onChange={(v) => update('securityCheckEnabled', v)} disabled={off} label={t('analysis.suspiciousEnabled')} />
                            </Row>
                            <Row sub label={t('analysis.suspiciousOption403')} help={t('analysis.suspiciousOption403Desc')} disabled={securityOff}>
                                <Switch enabled={config.suspiciousDetect403} onChange={(v) => update('suspiciousDetect403', v)} disabled={securityOff} label={t('analysis.suspiciousOption403')} />
                            </Row>
                            <Row sub label={t('analysis.suspiciousOptionInjection')} help={t('analysis.suspiciousOptionInjectionDesc')} disabled={securityOff}>
                                <Switch enabled={config.suspiciousDetectInjection} onChange={(v) => update('suspiciousDetectInjection', v)} disabled={securityOff} label={t('analysis.suspiciousOptionInjection')} />
                            </Row>
                            <Row sub label={t('analysis.suspiciousOptionBruteforce')} help={t('analysis.suspiciousOptionBruteforceDesc')} disabled={securityOff}>
                                <Switch enabled={config.suspiciousDetectBruteforce} onChange={(v) => update('suspiciousDetectBruteforce', v)} disabled={securityOff} label={t('analysis.suspiciousOptionBruteforce')} />
                            </Row>
                            <Row sub label={t('analysis.suspiciousBruteforceThreshold')} help={t('analysis.suspiciousBruteforceThresholdDesc')} disabled={securityOff || !config.suspiciousDetectBruteforce}>
                                <NumberField
                                    label={t('analysis.suspiciousBruteforceThreshold')}
                                    value={config.suspiciousBruteforceThreshold}
                                    min={3}
                                    max={50}
                                    unit={t('analysis.unitAttempts')}
                                    onChange={(v) => update('suspiciousBruteforceThreshold', v)}
                                    disabled={securityOff || !config.suspiciousDetectBruteforce}
                                />
                            </Row>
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
                                    className="w-full px-3 py-2 rounded-lg border border-gray-700 bg-[#0d1117] text-sm text-white font-mono focus:outline-none focus:border-cyan-500/60 disabled:cursor-not-allowed"
                                />
                                <p className="flex items-center gap-1.5 text-xs text-gray-500 mt-2">
                                    <Gauge size={13} />
                                    {t('analysis.webPluginsErrorsAlways')} {t('analysis.systemLogsLater')}
                                </p>
                            </div>
                        </Card>
                    </div>
                </div>
            )}
        </Section>
    );
};
