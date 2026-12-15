/**
 * Exporter Section Component
 *
 * Administration > Metrics (/settings/exporter): MQTT / Home Assistant, Prometheus and InfluxDB export.
 * Layout: one tab per exporter; each tab = master bar (enable switch + save) then topic cards,
 * every row = label + help on the left, control in the fixed right column (settings/SettingsUi).
 */

import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Share2, Server, Database, Save, Loader2, ExternalLink, AlertCircle, CheckCircle, Wifi, RefreshCw, Send, KeyRound, Copy, FileCode, Home } from 'lucide-react';
import { Section } from './SettingsSection';
import { Switch, SettingRow, SettingBlock, SettingsCard, MasterBar, FIELD_CLASS } from './settings/SettingsUi';
import { api } from '../api/client';

interface MetricsConfig {
    prometheus: {
        enabled: boolean;
        port?: number; // Port réel du serveur (3005 en dev, 7500 en prod)
        path?: string;
        token?: string; // Jeton de collecte (lvr_metrics_...), généré par le serveur à l'enregistrement
    };
    influxdb: {
        enabled: boolean;
        url?: string;
        database?: string;
        username?: string;
        password?: string;
        retention?: string;
    };
}

export const ExporterSection: React.FC = () => {
    // Get default port based on environment
    // Dev backend listens on 3005, the compose files use PORT=7500 (network_mode: host)
    const getDefaultPort = () => {
        const isDev = import.meta.env.DEV;
        return isDev ? 3005 : 7500;
    };
    
    const [config, setConfig] = useState<MetricsConfig>({
        prometheus: { enabled: false, port: getDefaultPort(), path: '/metrics' },
        influxdb: { enabled: false, url: 'http://localhost:8086', database: 'logviewr', username: '', password: '', retention: '30d' }
    });
    const [activeTab, setActiveTab] = useState<'prometheus' | 'influxdb' | 'mqtt'>('mqtt');
    const [isLoading, setIsLoading] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [prometheusUrl, setPrometheusUrl] = useState('');
    const [isAuditing, setIsAuditing] = useState(false);
    const [auditResult, setAuditResult] = useState<{ summary: { total: number; success: number; errors: number }; results: any[] } | null>(null);
    const [initialConfig, setInitialConfig] = useState<MetricsConfig | null>(null);
    const [publicUrl, setPublicUrl] = useState<string>('');

    const { t } = useTranslation();

    useEffect(() => {
        // Load config first
        loadConfig();
        // Load public URL from system settings
        loadPublicUrl();
    }, []);

    // Load public URL from system settings
    const loadPublicUrl = async () => {
        try {
            const response = await api.get<{ publicUrl: string }>('/api/system/general');
            if (response.success && response.result) {
                setPublicUrl(response.result.publicUrl || '');
            }
        } catch (error) {
            console.error('Failed to load public URL:', error);
        }
    };

    // Check if there are unsaved changes
    const hasUnsavedChanges = initialConfig && JSON.stringify(config) !== JSON.stringify(initialConfig);

    // Update Prometheus URL when config changes
    useEffect(() => {
        if (!config.prometheus.enabled) {
            setPrometheusUrl('');
            return;
        }
        
        const configuredPort = config.prometheus.port || getDefaultPort();
        
        // If public URL (domain) is configured, use HTTPS + domain without port
        if (publicUrl && publicUrl.trim()) {
            try {
                const url = new URL(publicUrl.trim());
                // Remove port from domain URL (use standard HTTPS port 443)
                const domain = url.hostname;
                const prometheusUrl = `https://${domain}/api/metrics/prometheus`;
                setPrometheusUrl(prometheusUrl);
                return;
            } catch {
                // Invalid URL, fallback to IP + port
            }
        }
        
        // No public URL configured: use HTTP + IP + port
        const hostname = window.location.hostname;
        const isIpAddress = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname) || /^([0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}$/.test(hostname);
        
        const url = `http://${hostname}:${configuredPort}/api/metrics/prometheus`;
        setPrometheusUrl(url);
    }, [config.prometheus.port, config.prometheus.enabled, publicUrl]);

    const loadConfig = async () => {
        setIsLoading(true);
        try {
            const response = await api.get<MetricsConfig>('/api/metrics/config');
            if (response.success && response.result) {
                const loadedConfig = response.result;
                // If port is 9090 (old default) or undefined, replace with current default
                // Update port to Docker default (7505) if not set or using old defaults
                if (loadedConfig.prometheus && (!loadedConfig.prometheus.port || loadedConfig.prometheus.port === 9090 || loadedConfig.prometheus.port === 3000)) {
                    loadedConfig.prometheus.port = getDefaultPort();
                }
                setConfig(loadedConfig);
                // Store initial config (deep copy)
                setInitialConfig(JSON.parse(JSON.stringify(loadedConfig)));
            }
        } catch (error) {
            console.error('Failed to load metrics config:', error);
            setMessage({ type: 'error', text: t('exporter.loadError') });
        } finally {
            setIsLoading(false);
        }
    };

    const saveConfig = async () => {
        setIsSaving(true);
        setMessage(null);
        try {
            const response = await api.post('/api/metrics/config', { config });
            if (response.success) {
                setMessage({ type: 'success', text: t('exporter.saveSuccess') });
                // The server may have generated the scrape token: keep its copy of the config
                const saved = (response.result as { config?: MetricsConfig } | undefined)?.config ?? config;
                setConfig(saved);
                setInitialConfig(JSON.parse(JSON.stringify(saved)));
            } else {
                setMessage({ type: 'error', text: response.error?.message || t('exporter.saveError') });
            }
        } catch (error) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : t('exporter.saveError') });
        } finally {
            setIsSaving(false);
        }
    };

    // The endpoint needs the scrape token: fetch it with the token instead of opening a tab
    const testPrometheus = async () => {
        setMessage(null);
        try {
            const res = await fetch('/api/metrics/prometheus', {
                headers: { Authorization: `Bearer ${config.prometheus.token ?? ''}` },
            });
            const text = await res.text();
            if (res.ok) {
                const count = text.split('\n').filter(line => line.trim() !== '' && !line.startsWith('#')).length;
                setMessage({ type: 'success', text: t('exporter.testOk', { count }) });
            } else {
                setMessage({ type: 'error', text: t('exporter.testFailed', { status: res.status }) });
            }
        } catch (error) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : t('exporter.testFailed', { status: 0 }) });
        }
    };

    const copyToken = async () => {
        if (!config.prometheus.token) return;
        await navigator.clipboard.writeText(config.prometheus.token);
        setMessage({ type: 'success', text: t('exporter.tokenCopied') });
    };

    // Empty token + save = the server issues a new one (the old one stops working)
    const regenerateToken = () => {
        setConfig({ ...config, prometheus: { ...config.prometheus, token: '' } });
        setMessage({ type: 'success', text: t('exporter.tokenRegenerateHint') });
    };

    const auditPrometheus = async () => {
        setIsAuditing(true);
        setAuditResult(null);
        setMessage(null);
        
        try {
            const response = await api.get<{
                auditDate: string;
                results: Array<{
                    endpoint: string;
                    status: 'success' | 'error';
                    message: string;
                    metricsCount?: number;
                    sampleMetrics?: string[];
                    errors?: string[];
                }>;
                summary: {
                    total: number;
                    success: number;
                    errors: number;
                };
            }>('/api/metrics/prometheus/audit');
            
            if (response.success && response.result) {
                setAuditResult(response.result);
                if (response.result.summary.errors === 0) {
                    setMessage({ 
                        type: 'success', 
                        text: t('exporter.auditSuccess', { success: response.result.summary.success, total: response.result.summary.total }) 
                    });
                } else {
                    setMessage({ 
                        type: 'error', 
                        text: t('exporter.auditPartial', { count: response.result.summary.errors }) 
                    });
                }
            } else {
                throw new Error(response.error?.message || t('exporter.auditError'));
            }
        } catch (error) {
            setMessage({ 
                type: 'error', 
                text: error instanceof Error ? error.message : t('exporter.auditErrorGeneric') 
            });
        } finally {
            setIsAuditing(false);
        }
    };

    const testInfluxDB = async () => {
        try {
            const response = await api.get('/api/metrics/influxdb');
            if (response.success) {
                // Show success message
                setMessage({ type: 'success', text: t('exporter.influxTestSuccess') });
            }
        } catch (error) {
            setMessage({ type: 'error', text: t('exporter.influxTestError') });
        }
    };

    if (isLoading) {
        return (
            <div className="flex items-center justify-center py-16">
                <Loader2 size={32} className="text-gray-400 animate-spin" />
            </div>
        );
    }

    // ── Tab definitions ────────────────────────────────────────────────────────
    const TABS = [
        { id: 'mqtt'       as const, label: 'MQTT / HA',  icon: Wifi,      activeColor: 'bg-teal-500/20 text-teal-300 border-teal-500/40' },
        { id: 'prometheus' as const, label: 'Prometheus', icon: Server,    activeColor: 'bg-orange-500/20 text-orange-300 border-orange-500/40' },
        { id: 'influxdb'   as const, label: 'InfluxDB',   icon: Database,  activeColor: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' },
    ] as const;

    const defaultPort = getDefaultPort();
    const port = config.prometheus.port || defaultPort;

    // Save button + unsaved state, shown at the right of the Prometheus and InfluxDB master bars
    const saveControls = (
        <div className="flex items-center gap-3">
            {hasUnsavedChanges && (
                <span className="flex items-center gap-1.5 text-xs text-amber-400" title={t('exporter.unsavedHint')}>
                    <AlertCircle size={14} />
                    {t('exporter.unsavedTitle')}
                </span>
            )}
            <button
                type="button"
                onClick={saveConfig}
                disabled={isSaving}
                className={PRIMARY_BUTTON}
            >
                {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                {t('exporter.saveConfig')}
            </button>
        </div>
    );

    const feedback = message && <Feedback ok={message.type === 'success'} text={message.text} />;

    return (
        <Section title={t('admin.tabs.exporter')} icon={Share2} iconColor="amber">
            <div className="space-y-5">
                {/* Tab bar */}
                <div className="flex gap-1 p-1 lv-inset border lv-border rounded-lg w-fit">
                    {TABS.map(tab => {
                        const Icon = tab.icon;
                        const isActive = activeTab === tab.id;
                        return (
                            <button key={tab.id} type="button" onClick={() => setActiveTab(tab.id)}
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-all ${
                                    isActive
                                        ? tab.activeColor
                                        : 'border-transparent text-gray-400 hover:text-gray-200'
                                }`}>
                                <Icon size={12} />
                                {tab.label}
                            </button>
                        );
                    })}
                </div>

                {/* MQTT tab */}
                {activeTab === 'mqtt' && <MqttSection />}

                {/* Prometheus tab */}
                {activeTab === 'prometheus' && (
                    <div className="space-y-5">
                        <MasterBar
                            title={t('exporter.enablePrometheus')}
                            help={t('exporter.prometheusDesc')}
                            switchProps={{
                                enabled: config.prometheus.enabled,
                                onChange: (v) => setConfig({ ...config, prometheus: { ...config.prometheus, enabled: v } })
                            }}
                            right={saveControls}
                        />
                        {hasUnsavedChanges && <p className="text-xs text-amber-300/80 px-1">{t('exporter.unsavedHint')}</p>}
                        {feedback}

                        {config.prometheus.enabled && (
                            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                                {/* Endpoint and scrape token */}
                                <SettingsCard icon={Server} color="bg-orange-500/15 text-orange-400" title={t('exporter.prometheusTitle')} description={t('exporter.endpointUrlDesc')}>
                                    <SettingRow
                                        label={t('exporter.serverPort')}
                                        help={<>{t('exporter.serverPortDesc')} {t('exporter.defaultPort', { port: defaultPort })}</>}
                                    >
                                        <PortField
                                            label={t('exporter.serverPort')}
                                            value={port}
                                            unit={t('exporter.port')}
                                            onChange={(value) => {
                                                const newPort = Number.parseInt(value) || getDefaultPort();
                                                setConfig({ ...config, prometheus: { ...config.prometheus, port: newPort } });
                                            }}
                                        />
                                    </SettingRow>
                                    <SettingRow label={t('exporter.endpointPath')} help={t('exporter.endpointPathDesc')} htmlFor="exporter-prom-path">
                                        <input
                                            id="exporter-prom-path"
                                            type="text"
                                            value={config.prometheus.path || '/metrics'}
                                            onChange={(e) => setConfig({ ...config, prometheus: { ...config.prometheus, path: e.target.value } })}
                                            placeholder="/metrics"
                                            className={`w-48 font-mono ${FIELD_CLASS}`}
                                        />
                                    </SettingRow>
                                    <SettingBlock label={t('exporter.endpointUrl')} help={t('exporter.endpointUrlDesc')}>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <input
                                                type="text"
                                                value={prometheusUrl}
                                                readOnly
                                                aria-label={t('exporter.endpointUrl')}
                                                className={`flex-1 min-w-0 font-mono text-gray-300 ${FIELD_CLASS}`}
                                            />
                                            <button type="button" onClick={testPrometheus} className={SECONDARY_BUTTON}>
                                                <ExternalLink size={14} />
                                                {t('exporter.test')}
                                            </button>
                                            <button type="button" onClick={auditPrometheus} disabled={isAuditing} className={SECONDARY_BUTTON}>
                                                {isAuditing ? <Loader2 size={14} className="animate-spin" /> : <AlertCircle size={14} />}
                                                {t('exporter.audit')}
                                            </button>
                                        </div>
                                    </SettingBlock>
                                    <SettingBlock label={t('exporter.scrapeToken')} help={t('exporter.scrapeTokenDesc')} icon={KeyRound}>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <input
                                                type="text"
                                                value={config.prometheus.token || t('exporter.scrapeTokenPending')}
                                                readOnly
                                                aria-label={t('exporter.scrapeToken')}
                                                className={`flex-1 min-w-0 font-mono text-gray-300 ${FIELD_CLASS}`}
                                            />
                                            <button type="button" onClick={copyToken} disabled={!config.prometheus.token} className={SECONDARY_BUTTON}>
                                                <Copy size={14} />
                                                {t('exporter.copy')}
                                            </button>
                                            <button type="button" onClick={regenerateToken} disabled={!config.prometheus.token} className={SECONDARY_BUTTON}>
                                                <RefreshCw size={14} />
                                                {t('exporter.regenerate')}
                                            </button>
                                        </div>
                                    </SettingBlock>
                                    {auditResult && (
                                        <SettingBlock label={t('exporter.auditResultsTitle')}>
                                            <div className="space-y-2">
                                                <span className={`inline-block text-xs px-2 py-0.5 rounded ${
                                                    auditResult.summary.errors === 0
                                                        ? 'bg-emerald-500/15 text-emerald-400'
                                                        : 'bg-orange-500/15 text-orange-400'
                                                }`}>
                                                    {t('exporter.auditPassed', { success: auditResult.summary.success, total: auditResult.summary.total })}
                                                </span>
                                                {auditResult.results.map((result, index) => (
                                                    <div key={index} className={`p-2.5 rounded-lg border text-xs ${
                                                        result.status === 'success'
                                                            ? 'border-emerald-700/40 bg-emerald-500/5'
                                                            : 'border-red-700/40 bg-red-500/5'
                                                    }`}>
                                                        <div className="flex items-center justify-between mb-1">
                                                            <span className="font-medium text-gray-200">{result.endpoint}</span>
                                                            <span className={`px-2 py-0.5 rounded text-[10px] ${
                                                                result.status === 'success'
                                                                    ? 'bg-emerald-500/20 text-emerald-300'
                                                                    : 'bg-red-500/20 text-red-300'
                                                            }`}>
                                                                {result.status === 'success' ? t('exporter.ok') : t('exporter.error')}
                                                            </span>
                                                        </div>
                                                        <p className="text-gray-400">{result.message}</p>
                                                        {result.metricsCount !== undefined && (
                                                            <p className="text-gray-500 mt-1">{t('exporter.metricsCount', { count: result.metricsCount })}</p>
                                                        )}
                                                        {result.sampleMetrics && result.sampleMetrics.length > 0 && (
                                                            <p className="text-gray-500 text-[10px] mt-1">{t('exporter.samples')} {result.sampleMetrics.slice(0, 5).join(', ')}</p>
                                                        )}
                                                        {result.errors && result.errors.length > 0 && (
                                                            <div className="mt-1 text-red-400 text-[10px]">
                                                                {result.errors.map((err: string, i: number) => (
                                                                    <div key={i}>{err}</div>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </SettingBlock>
                                    )}
                                </SettingsCard>

                                {/* Ready-to-paste scrape config */}
                                <SettingsCard
                                    icon={FileCode}
                                    color="bg-blue-500/15 text-blue-400"
                                    title={t('exporter.prometheusConfigTitle').replace(/\s*:\s*$/, '')}
                                    description={t('exporter.prometheusNote', { port })}
                                >
                                    <div className="py-3.5">
                                        <pre className="text-xs text-gray-300 font-mono overflow-x-auto rounded-lg border lv-border lv-inset p-3">
{`scrape_configs:
  - job_name: 'logviewr'
    scrape_interval: 30s
    static_configs:
      - targets: ['${window.location.hostname}:${port}']
    metrics_path: '/api/metrics/prometheus'
    authorization:
      type: Bearer
      credentials: '${config.prometheus.token || '<scrape token>'}'`}
                                        </pre>
                                    </div>
                                </SettingsCard>
                            </div>
                        )}
                    </div>
                )}

                {/* InfluxDB tab */}
                {activeTab === 'influxdb' && (
                    <div className="space-y-5">
                        <MasterBar
                            title={t('exporter.enableInflux')}
                            help={t('exporter.influxDesc')}
                            switchProps={{
                                enabled: config.influxdb.enabled,
                                onChange: (v) => setConfig({ ...config, influxdb: { ...config.influxdb, enabled: v } })
                            }}
                            right={saveControls}
                        />
                        {hasUnsavedChanges && <p className="text-xs text-amber-300/80 px-1">{t('exporter.unsavedHint')}</p>}
                        {feedback}

                        {config.influxdb.enabled && (
                            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                                <SettingsCard
                                    icon={Database}
                                    color="bg-cyan-500/15 text-cyan-400"
                                    title={t('exporter.influxTitle')}
                                    description={t('exporter.influxNote')}
                                    actions={
                                        <button type="button" onClick={testInfluxDB} className={SECONDARY_BUTTON}>
                                            <ExternalLink size={14} />
                                            {t('exporter.testExport')}
                                        </button>
                                    }
                                >
                                    {INFLUX_FIELDS.map(f => (
                                        <SettingRow key={f.key} label={t(f.labelKey)} help={t(f.descKey)} htmlFor={`exporter-influx-${f.key}`}>
                                            <input
                                                id={`exporter-influx-${f.key}`}
                                                type={f.key === 'password' ? 'password' : 'text'}
                                                value={config.influxdb[f.key] || ''}
                                                onChange={(e) => setConfig({ ...config, influxdb: { ...config.influxdb, [f.key]: e.target.value } })}
                                                placeholder={f.placeholder}
                                                className={`w-48 placeholder-gray-600 ${FIELD_CLASS}`}
                                            />
                                        </SettingRow>
                                    ))}
                                </SettingsCard>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </Section>
    );
};

// ── Local presentation helpers ────────────────────────────────────────────────────

const PRIMARY_BUTTON = 'flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-medium bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors';
const SECONDARY_BUTTON = 'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-700 text-gray-200 lv-muted hover:border-gray-600 hover:bg-[#21262d] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0';

const INFLUX_FIELDS: { key: 'url' | 'database' | 'username' | 'password' | 'retention'; labelKey: string; descKey: string; placeholder: string }[] = [
    { key: 'url',       labelKey: 'exporter.influxUrl',      descKey: 'exporter.influxUrlDesc',      placeholder: 'http://localhost:8086' },
    { key: 'database',  labelKey: 'exporter.influxDatabase', descKey: 'exporter.influxDatabaseDesc', placeholder: 'logviewr' },
    { key: 'username',  labelKey: 'exporter.influxUsername', descKey: 'exporter.influxUsernameDesc', placeholder: 'admin' },
    { key: 'password',  labelKey: 'exporter.influxPassword', descKey: 'exporter.influxPasswordDesc', placeholder: '••••••••' },
    { key: 'retention', labelKey: 'exporter.retention',      descKey: 'exporter.retentionDesc',      placeholder: '30d' },
];

/** Result line of an action (save, test, audit): small colored text with an icon. */
const Feedback: React.FC<{ ok: boolean; text: string }> = ({ ok, text }) => (
    <p className={`flex items-center gap-1.5 text-xs px-1 ${ok ? 'text-emerald-400' : 'text-red-400'}`} aria-live="polite">
        {ok ? <CheckCircle size={14} /> : <AlertCircle size={14} />}
        {text}
    </p>
);

/**
 * Port input with its unit attached, same look as NumberField. Kept local because NumberField
 * clamps every keystroke to [min, max], while this field must keep the raw parse behavior.
 */
const PortField: React.FC<{ value: number; unit: string; label: string; onChange: (raw: string) => void }> = ({ value, unit, label, onChange }) => (
    <div className="flex items-stretch w-48 rounded-lg border border-gray-700 overflow-hidden focus-within:border-cyan-500/60 focus-within:ring-1 focus-within:ring-cyan-500/30">
        <input
            type="number"
            min="1024"
            max="65535"
            value={value}
            aria-label={label}
            onChange={(e) => onChange(e.target.value)}
            className="w-full min-w-0 border-0 rounded-none lv-inset px-3 py-1.5 text-sm text-right text-white tabular-nums focus:outline-none"
        />
        <span className="flex items-center justify-center shrink-0 w-16 border-l border-gray-700 lv-muted text-xs text-gray-400">{unit}</span>
    </div>
);

// ── MQTT Section ──────────────────────────────────────────────────────────────────

interface MqttStatSelection {
    bansToday:   boolean;
    uniqueIps:   boolean;
    activeBans:  boolean;
    jailDetails: boolean;
    dbSizeMb:    boolean;
    systemLoad:  boolean;
}

interface MqttConfig {
    enabled:         boolean;
    broker:          string;
    username?:       string;
    password?:       string;
    topicPrefix:     string;
    intervalMinutes: number;
    discovery:       boolean;
    stats:           MqttStatSelection;
}

const STAT_LABEL_KEYS: { key: keyof MqttStatSelection; labelKey: string; descKey: string }[] = [
    { key: 'bansToday',   labelKey: 'exporter.mqtt.statBansToday',   descKey: 'exporter.mqtt.statBansTodayDesc' },
    { key: 'uniqueIps',   labelKey: 'exporter.mqtt.statUniqueIps',   descKey: 'exporter.mqtt.statUniqueIpsDesc' },
    { key: 'activeBans',  labelKey: 'exporter.mqtt.statActiveBans',  descKey: 'exporter.mqtt.statActiveBansDesc' },
    { key: 'jailDetails', labelKey: 'exporter.mqtt.statJailDetails', descKey: 'exporter.mqtt.statJailDetailsDesc' },
    { key: 'dbSizeMb',    labelKey: 'exporter.mqtt.statDbSize',      descKey: 'exporter.mqtt.statDbSizeDesc' },
    { key: 'systemLoad',  labelKey: 'exporter.mqtt.statSystemLoad',  descKey: 'exporter.mqtt.statSystemLoadDesc' },
];

const INTERVAL_OPTIONS = [
    { value: 1,  label: '1 minute' },
    { value: 5,  label: '5 minutes' },
    { value: 10, label: '10 minutes' },
    { value: 30, label: '30 minutes' },
];

const DEFAULT_MQTT: MqttConfig = {
    enabled: false, broker: 'mqtt://localhost:1883', topicPrefix: 'logviewr',
    intervalMinutes: 5, discovery: true,
    stats: { bansToday: true, uniqueIps: true, activeBans: true, jailDetails: false, dbSizeMb: true, systemLoad: false },
};

const MqttSection: React.FC = () => {
    const { t } = useTranslation();
    const [config, setConfig] = useState<MqttConfig>(DEFAULT_MQTT);
    const [loading, setLoading]       = useState(true);
    const [saving, setSaving]         = useState(false);
    const [testing, setTesting]       = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [connected, setConnected]   = useState(false);
    const [msg, setMsg]               = useState<{ ok: boolean; text: string } | null>(null);
    const [showPass, setShowPass]     = useState(false);

    const loadConfig = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get<MqttConfig>('/api/metrics/mqtt/config');
            if (res.result) setConfig(res.result);
            const st = await api.get<{ connected: boolean }>('/api/metrics/mqtt/status');
            if (st.result) setConnected(st.result.connected);
        } catch { /* ignore */ }
        finally { setLoading(false); }
    }, []);

    useEffect(() => { loadConfig(); }, [loadConfig]);

    const save = async () => {
        setSaving(true); setMsg(null);
        try {
            await api.post('/api/metrics/mqtt/config', config);
            setMsg({ ok: true, text: t('exporter.mqtt.saveSuccess') });
            setTimeout(async () => {
                const st = await api.get<{ connected: boolean }>('/api/metrics/mqtt/status');
                if (st.result) setConnected(st.result.connected);
            }, 2000);
        } catch (e: unknown) {
            setMsg({ ok: false, text: e instanceof Error ? e.message : t('exporter.mqtt.genericError') });
        } finally { setSaving(false); }
    };

    const test = async () => {
        setTesting(true); setMsg(null);
        try {
            await api.post('/api/metrics/mqtt/test', { broker: config.broker, username: config.username, password: config.password });
            setMsg({ ok: true, text: t('exporter.mqtt.testSuccess') });
            setConnected(true);
        } catch (e: unknown) {
            setMsg({ ok: false, text: e instanceof Error ? e.message : t('exporter.mqtt.testError') });
            setConnected(false);
        } finally { setTesting(false); }
    };

    const publishNow = async () => {
        setPublishing(true); setMsg(null);
        try {
            await api.post('/api/metrics/mqtt/publish', {});
            setMsg({ ok: true, text: t('exporter.mqtt.publishSuccess') });
        } catch (e: unknown) {
            setMsg({ ok: false, text: e instanceof Error ? e.message : t('exporter.mqtt.publishError') });
        } finally { setPublishing(false); }
    };

    const setStat = (key: keyof MqttStatSelection, val: boolean) =>
        setConfig(c => ({ ...c, stats: { ...c.stats, [key]: val } }));

    if (loading) return (
        <div className="flex items-center gap-2 text-gray-500 text-sm py-3">
            <Loader2 size={14} className="animate-spin" /> {t('exporter.mqtt.loading')}
        </div>
    );

    const off = !config.enabled;

    return (
        <div className="space-y-5">
            {/* Master switch + connection status + actions */}
            <MasterBar
                title={t('exporter.mqtt.enablePublish')}
                switchProps={{ enabled: config.enabled, onChange: (v) => setConfig(c => ({ ...c, enabled: v })) }}
                right={
                    <div className="flex flex-wrap items-center gap-2">
                        <span className={`flex items-center gap-1.5 text-xs px-2 py-1 rounded-full font-medium ${
                            connected ? 'bg-emerald-500/15 text-emerald-400' : 'bg-gray-700/40 text-gray-500'
                        }`}>
                            <Wifi size={11} />
                            {connected ? t('exporter.mqtt.connected') : t('exporter.mqtt.disconnected')}
                        </span>
                        <button type="button" onClick={test} disabled={testing || !config.broker} className={SECONDARY_BUTTON}>
                            {testing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                            {t('exporter.mqtt.testConnection')}
                        </button>
                        <button type="button" onClick={publishNow} disabled={publishing || !connected} className={SECONDARY_BUTTON}>
                            {publishing ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                            {t('exporter.mqtt.publishNow')}
                        </button>
                        <button type="button" onClick={save} disabled={saving} className={PRIMARY_BUTTON}>
                            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                            {t('exporter.mqtt.save')}
                        </button>
                    </div>
                }
            />

            {msg && <Feedback ok={msg.ok} text={msg.text} />}

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                {/* Broker connection */}
                <SettingsCard icon={Wifi} color="bg-teal-500/15 text-teal-300" title={t('exporter.mqtt.connectionTitle')}>
                    <SettingRow
                        label={t('exporter.mqtt.brokerUrl')}
                        help={<>{t('exporter.mqtt.formatsLabel')} <code>mqtt://</code> · <code>mqtts://</code> · <code>ws://</code></>}
                        htmlFor="mqtt-broker-url"
                        disabled={off}
                    >
                        <input id="mqtt-broker-url" type="text" value={config.broker}
                            onChange={e => setConfig(c => ({ ...c, broker: e.target.value }))}
                            placeholder="mqtt://192.168.1.1:1883"
                            className={`w-48 font-mono placeholder-gray-600 ${FIELD_CLASS}`} />
                    </SettingRow>
                    <SettingRow label={t('exporter.mqtt.username')} htmlFor="mqtt-username" disabled={off}>
                        <input id="mqtt-username" type="text" value={config.username ?? ''}
                            onChange={e => setConfig(c => ({ ...c, username: e.target.value }))}
                            placeholder="user"
                            className={`w-48 placeholder-gray-600 ${FIELD_CLASS}`} />
                    </SettingRow>
                    <SettingRow label={t('exporter.mqtt.password')} htmlFor="mqtt-password" disabled={off}>
                        <div className="relative w-48">
                            <input id="mqtt-password" type={showPass ? 'text' : 'password'} value={config.password ?? ''}
                                onChange={e => setConfig(c => ({ ...c, password: e.target.value }))}
                                placeholder="••••••••"
                                className={`w-full pr-16 placeholder-gray-600 ${FIELD_CLASS}`} />
                            <button type="button" onClick={() => setShowPass(v => !v)}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300 text-xs">
                                {showPass ? t('exporter.mqtt.hidePassword') : t('exporter.mqtt.showPassword')}
                            </button>
                        </div>
                    </SettingRow>
                    <SettingRow
                        label={t('exporter.mqtt.topicPrefix')}
                        help={<>{t('exporter.mqtt.topicStateLabel')} <code className="text-gray-400 break-all">{config.topicPrefix || 'logviewr'}/sensor/bans_today/state</code></>}
                        htmlFor="mqtt-topic-prefix"
                        disabled={off}
                    >
                        <input id="mqtt-topic-prefix" type="text" value={config.topicPrefix}
                            onChange={e => setConfig(c => ({ ...c, topicPrefix: e.target.value }))}
                            placeholder="logviewr"
                            className={`w-48 font-mono placeholder-gray-600 ${FIELD_CLASS}`} />
                    </SettingRow>
                    <SettingRow label={t('exporter.mqtt.interval')} htmlFor="mqtt-interval" disabled={off}>
                        <select id="mqtt-interval" value={config.intervalMinutes}
                            onChange={e => setConfig(c => ({ ...c, intervalMinutes: Number(e.target.value) }))}
                            className={`w-48 ${FIELD_CLASS}`}>
                            {INTERVAL_OPTIONS.map(o => (
                                <option key={o.value} value={o.value}>{o.label}</option>
                            ))}
                        </select>
                    </SettingRow>
                </SettingsCard>

                {/* Home Assistant: auto-discovery + published sensors */}
                <SettingsCard icon={Home} color="bg-cyan-500/15 text-cyan-400" title="Home Assistant">
                    <SettingRow
                        label={t('exporter.mqtt.haDiscoveryTitle')}
                        help={<>{t('exporter.mqtt.haDiscoveryIntro')} <code className="text-gray-400 break-all">homeassistant/sensor/logviewr_*/config</code> {t('exporter.mqtt.haDiscoveryOnStartup')} {t('exporter.mqtt.haDiscoverySensors')}</>}
                        disabled={off}
                    >
                        <Switch enabled={config.discovery} onChange={(v) => setConfig(c => ({ ...c, discovery: v }))} label={t('exporter.mqtt.haDiscoveryTitle')} />
                    </SettingRow>
                    <div className={`pt-3.5 pb-1 ${off ? 'opacity-50' : ''}`}>
                        <p className="text-sm font-medium text-gray-100">{t('exporter.mqtt.statsToPublish')}</p>
                    </div>
                    {STAT_LABEL_KEYS.map(s => (
                        <SettingRow key={s.key} sub label={t(s.labelKey)} help={t(s.descKey)} disabled={off}>
                            <Switch enabled={config.stats[s.key]} onChange={(v) => setStat(s.key, v)} label={t(s.labelKey)} />
                        </SettingRow>
                    ))}
                </SettingsCard>
            </div>
        </div>
    );
};
