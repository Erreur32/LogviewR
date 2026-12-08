/**
 * Plugins Management Section
 * 
 * Component for managing plugins within Administration settings
 */

import React, { useEffect, useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Settings, CheckCircle, XCircle, AlertCircle, Archive, Loader2, ArrowRightLeft, ChevronUp } from 'lucide-react';
import { usePluginStore, type Plugin } from '../stores/pluginStore';
import { Section } from './SettingsSection';
import { PluginOptionsPanel } from './PluginOptionsPanel';
import { getPluginIcon } from '../utils/pluginIcons';
import { api } from '../api/client';
import { Tooltip } from './ui/Tooltip';
import { useNotificationStore } from '../stores/notificationStore';
import { useBanviewrMigrationStore } from '../stores/banviewrStore';
import { BanviewrSection } from './BanviewrSection';

interface F2bWarnState {
    errors: { label: string; fix: string | null }[];
}

/** Plugins whose card shows their own SVG icon */
const ICON_PLUGINS = new Set(['host-system', 'nginx', 'apache', 'npm', 'fail2ban', 'banviewr']);

export const PluginsManagementSection: React.FC<{ initialExpandedId?: string | null }> = ({ initialExpandedId = null }) => {
    const { t } = useTranslation();
    const { plugins, isLoading, fetchPlugins, updatePluginConfig } = usePluginStore();
    const showMigration = useBanviewrMigrationStore(s => s.show);
    // Done once BanviewR runs and the old plugin is off: the card keeps its badge, not the button
    const migrated = plugins.some(p => p.id === 'banviewr' && p.enabled) && !plugins.some(p => p.id === 'fail2ban' && p.enabled);
    const [expandedPluginId, setExpandedPluginId] = useState<string | null>(initialExpandedId);
    const [osType, setOsType] = useState<string | undefined>(undefined);
    const [f2bWarn, setF2bWarn] = useState<F2bWarnState | null>(null);
    const [testingId, setTestingId]         = useState<string | null>(null);
    const [togglingId, setTogglingId]       = useState<string | null>(null);
    const [notConfiguredId, setNotConfiguredId] = useState<string | null>(null);
    const addAction = useNotificationStore(s => s.addAction);
    const { testPluginConnection } = usePluginStore();

    // Load OS type for host-system plugin
    useEffect(() => {
        api.get<{ type: string }>('/api/log-viewer/os-type')
            .then(response => {
                if (response.success && response.result) {
                    setOsType(response.result.type);
                }
            })
            .catch(err => {
                console.warn('[PluginsManagementSection] Failed to get OS type:', err);
            });
    }, []);

    // Load plugins once on mount (with cache check)
    useEffect(() => {
        fetchPlugins();
    }, []); // Empty deps - load once only

    // Open the panel asked for by the URL (/settings/plugins/banviewr)
    useEffect(() => {
        if (initialExpandedId) setExpandedPluginId(initialExpandedId);
    }, [initialExpandedId]);

    // Sort plugins: host-system, apache, npm, nginx, banviewr, then others (fail2ban, deprecated)
    const sortedPlugins = useMemo(() => {
        const order = ['host-system', 'apache', 'npm', 'nginx', 'banviewr'];
        const sorted = [...plugins].sort((a, b) => {
            const aIndex = order.indexOf(a.id);
            const bIndex = order.indexOf(b.id);
            
            // If both are in the order array, sort by their position
            if (aIndex !== -1 && bIndex !== -1) {
                return aIndex - bIndex;
            }
            // If only a is in the order array, it comes first
            if (aIndex !== -1) return -1;
            // If only b is in the order array, it comes first
            if (bIndex !== -1) return 1;
            // If neither is in the order array, maintain original order
            return 0;
        });
        return sorted;
    }, [plugins]);

    const handleToggle = async (pluginId: string, enabled: boolean) => {
        const plugin = plugins.find(p => p.id === pluginId);
        if (!plugin) return;

        if (!enabled) {
            // Disabling: no test needed
            setTogglingId(pluginId);
            const ok = await updatePluginConfig(pluginId, { enabled: false });
            setTogglingId(null);
            addAction(ok ? t('admin.pluginsSection.toastDisabled', { name: plugin.name }) : t('admin.pluginsSection.toastDisableError', { name: plugin.name }), ok);
            return;
        }

        // ── Enabling ─────────────────────────────────────────────────────────

        // Block if no config at all, and open its options so it can be filled in
        if (!plugin.configured) {
            setExpandedPluginId(pluginId);
            setNotConfiguredId(pluginId);
            setTimeout(() => setNotConfiguredId(null), 3000);
            addAction(t('admin.pluginsSection.toastConfigureFirst', { name: plugin.name }), false);
            return;
        }

        setTogglingId(pluginId);

        // Fail2ban: detailed permission check first
        if (pluginId === 'fail2ban') {
            try {
                const token = localStorage.getItem('dashboard_user_token') ?? '';
                const res = await fetch('/api/plugins/fail2ban/check', {
                    headers: { Authorization: `Bearer ${token}` }
                });
                if (res.ok) {
                    const data = await res.json();
                    const result = data.result ?? data;
                    if (!result.ok && result.checks) {
                        const CHECK_LABELS: Record<string, string> = {
                            socket: t('admin.pluginsSection.checkLabels.socket'), client: t('admin.pluginsSection.checkLabels.client'),
                            daemon: t('admin.pluginsSection.checkLabels.daemon'), sqlite: t('admin.pluginsSection.checkLabels.sqlite'), dropin: t('admin.pluginsSection.checkLabels.dropin'),
                        };
                        const errors = Object.entries(result.checks as Record<string, { ok: boolean; fix?: string | null }>)
                            .filter(([, c]) => !c.ok)
                            .map(([key, c]) => ({ label: CHECK_LABELS[key] ?? key, fix: c.fix ?? null }));
                        setTogglingId(null);
                        setF2bWarn({ errors });
                        return; // Block — modal shown
                    }
                }
            } catch { /* ignore network errors — fall through to connection test */ }
        }

        // Test connection before enabling — blocks activation on failure
        try {
            const result = await testPluginConnection(pluginId);
            if (!result?.connected) {
                setTogglingId(null);
                addAction(t('admin.pluginsSection.toastConnectionFailed', { name: plugin.name, message: result?.message || t('admin.pluginsSection.toastConnectionFailedDefault') }), false);
                return;
            }
        } catch {
            setTogglingId(null);
            addAction(t('admin.pluginsSection.toastTestConnectionFailed', { name: plugin.name }), false);
            return;
        }

        // Connection OK → enable
        const ok = await updatePluginConfig(pluginId, { enabled: true });
        setTogglingId(null);
        addAction(ok ? t('admin.pluginsSection.toastEnabledSuccess', { name: plugin.name }) : t('admin.pluginsSection.toastEnableError', { name: plugin.name }), ok);
    };

    const handleTestPlugin = async (e: React.MouseEvent, pluginId: string) => {
        e.stopPropagation();
        setTestingId(pluginId);
        try {
            const result = await testPluginConnection(pluginId);
            if (result) {
                addAction(
                    result.connected
                        ? t('admin.pluginsSection.toastTestOk', { name: pluginId })
                        : t('admin.pluginsSection.toastConnectionFailed', { name: pluginId, message: result.message }),
                    result.connected
                );
            } else {
                addAction(t('admin.pluginsSection.toastTestImpossible', { name: pluginId }), false);
            }
        } catch {
            addAction(t('admin.pluginsSection.toastTestError', { name: pluginId }), false);
        } finally {
            setTestingId(null);
        }
    };

    const handleToggleCompressed = async (pluginId: string, e: React.MouseEvent) => {
        e.stopPropagation();
        const plugin = plugins.find(p => p.id === pluginId);
        if (!plugin) return;
        
        const currentValue = (plugin.settings?.readCompressed as boolean) ?? false;
        const newValue = !currentValue;
        
        await updatePluginConfig(pluginId, {
            enabled: plugin.enabled,
            settings: {
                ...plugin.settings,
                readCompressed: newValue
            }
        });
    };


    const handleToggleOptions = (pluginId: string) => {
        if (expandedPluginId === pluginId) {
            setExpandedPluginId(null);
        } else {
            setExpandedPluginId(pluginId);
        }
    };

    const handleOptionsClose = () => {
        setExpandedPluginId(null);
        // Force refresh plugins after config change to get updated settings
        (fetchPlugins as (force?: boolean) => Promise<void>)(true); // Force refresh
    };

    // Spinner on first load only: a background refresh (fetchPlugins(true) after a save) must not
    // unmount the open options panel, or its in-flight state (e.g. a connection test result) is lost
    if (isLoading && plugins.length === 0) {
        return (
            <div className="flex items-center justify-center py-16">
                <div className="w-8 h-8 border-4 border-gray-600 border-t-cyan-400 rounded-full animate-spin" />
            </div>
        );
    }

    return (
        <>
            {/* ── Fail2ban enable warning modal ── */}
            {f2bWarn && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
                    <div style={{ background: '#161b22', border: '1px solid rgba(232,106,101,.4)', borderRadius: 10, maxWidth: 520, width: '100%', overflow: 'hidden', boxShadow: '0 20px 60px rgba(0,0,0,.6)' }}>
                        <div style={{ background: 'rgba(232,106,101,.12)', padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', gap: '.75rem', borderBottom: '1px solid rgba(232,106,101,.25)' }}>
                            <AlertCircle size={20} style={{ color: '#e86a65', flexShrink: 0 }} />
                            <div>
                                <div style={{ fontWeight: 700, color: '#e86a65', fontSize: '.95rem' }}>{t('admin.pluginsSection.f2bModalTitle')}</div>
                                <div style={{ fontSize: '.75rem', color: '#8b949e', marginTop: 2 }}>{t('admin.pluginsSection.f2bModalHint')}</div>
                            </div>
                        </div>
                        <div style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '.6rem' }}>
                            {f2bWarn.errors.map((e, i) => (
                                <div key={i} style={{ borderRadius: 6, border: '1px solid rgba(232,106,101,.25)', overflow: 'hidden' }}>
                                    <div style={{ padding: '.4rem .75rem', background: 'rgba(232,106,101,.08)', display: 'flex', alignItems: 'center', gap: '.4rem' }}>
                                        <XCircle size={13} style={{ color: '#e86a65', flexShrink: 0 }} />
                                        <span style={{ fontWeight: 600, fontSize: '.82rem', color: '#e86a65' }}>{e.label}</span>
                                    </div>
                                    {e.fix && (
                                        <pre style={{ margin: 0, padding: '.5rem .75rem', fontSize: '.72rem', fontFamily: 'monospace', color: '#e6edf3', lineHeight: 1.55, whiteSpace: 'pre-wrap', background: '#0d1117' }}>
                                            {e.fix}
                                        </pre>
                                    )}
                                </div>
                            ))}
                        </div>
                        <div style={{ padding: '.75rem 1.25rem', borderTop: '1px solid #30363d', display: 'flex', gap: '.5rem', justifyContent: 'flex-end' }}>
                            <button onClick={() => setF2bWarn(null)}
                                style={{ padding: '.35rem .85rem', borderRadius: 6, border: '1px solid #30363d', background: 'transparent', color: '#8b949e', cursor: 'pointer', fontSize: '.82rem' }}>
                                {t('admin.pluginsSection.f2bModalCancel')}
                            </button>
                            <button onClick={async () => {
                                setF2bWarn(null);
                                const ok = await updatePluginConfig('fail2ban', { enabled: true });
                                addAction(ok ? t('admin.pluginsSection.f2bToastEnabledIncomplete') : t('admin.pluginsSection.f2bToastEnableError'), ok);
                            }}
                                style={{ padding: '.35rem .85rem', borderRadius: 6, border: '1px solid rgba(232,106,101,.4)', background: 'rgba(232,106,101,.15)', color: '#e86a65', cursor: 'pointer', fontSize: '.82rem', fontWeight: 600 }}>
                                {t('admin.pluginsSection.f2bModalEnableAnyway')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <Section
                title={t('admin.pluginsSection.title')}
                icon={Settings}
                iconColor="emerald"
                badge={
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono">
                    {plugins.filter(p => p.enabled).length} / {plugins.length}
                  </span>
                }
            >
                <div className="flex flex-wrap gap-3">
                    {sortedPlugins.map((plugin) => (
                        <div key={plugin.id} className="flex-1 min-w-[200px]">
                            <div
                                className={`rounded-lg px-4 py-3 border transition-all hover:shadow-lg flex items-center gap-3 cursor-pointer ${
                                    plugin.enabled && plugin.connectionStatus
                                        ? 'bg-emerald-500/10 border-emerald-500/30 hover:border-emerald-500/50 hover:shadow-emerald-500/20'
                                        : plugin.enabled
                                            ? 'bg-yellow-500/10 border-yellow-500/30 hover:border-yellow-500/50 hover:shadow-yellow-500/20'
                                            : 'bg-gray-500/10 border-gray-500/30 hover:border-gray-500/50 hover:shadow-gray-500/20'
                                } ${expandedPluginId === plugin.id ? 'border-blue-500/50 ring-1 ring-blue-500/30' : ''}`}
                                role="button"
                                tabIndex={0}
                                onClick={() => handleToggleOptions(plugin.id)}
                                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleToggleOptions(plugin.id); } }}
                            >
                                {/* Icon */}
                                <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 overflow-hidden ${
                                    plugin.enabled && plugin.connectionStatus
                                        ? 'bg-emerald-500/20 border border-emerald-500/30'
                                        : plugin.enabled
                                            ? 'bg-yellow-500/20 border border-yellow-500/30'
                                            : 'bg-gray-500/20 border border-gray-500/30'
                                }`}>
                                    {ICON_PLUGINS.has(plugin.id) ? (
                                        <img src={getPluginIcon(plugin.id, plugin.id === 'host-system' ? osType : undefined)} alt={plugin.name} className="w-6 h-6 object-contain" />
                                    ) : (
                                        <Settings size={16} className={plugin.enabled && plugin.connectionStatus ? 'text-emerald-400' : plugin.enabled ? 'text-yellow-400' : 'text-gray-400'} />
                                    )}
                                </div>

                                {/* Name + status */}
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="font-semibold text-theme-primary text-sm truncate">{plugin.name}</span>
                                        {plugin.id === 'fail2ban' && (
                                            <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase bg-amber-500/20 text-amber-300 border border-amber-500/30 flex-shrink-0">
                                                {t('banviewr.migration.deprecatedBadge')}
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1.5 mt-0.5">
                                        {notConfiguredId === plugin.id ? (
                                            <span className="inline-flex items-center gap-1 text-orange-400 text-[10px]"><AlertCircle size={10} />{t('admin.pluginsSection.notConfiguredBadge')}</span>
                                        ) : plugin.connectionStatus ? (
                                            <span className="inline-flex items-center gap-1 text-emerald-400 text-[10px]"><CheckCircle size={10} />{t('admin.pluginsSection.connected')}</span>
                                        ) : plugin.enabled ? (
                                            <span className="inline-flex items-center gap-1 text-yellow-400 text-[10px]"><AlertCircle size={10} />{t('admin.pluginsSection.notConnected')}</span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1 text-gray-500 text-[10px]"><XCircle size={10} />{t('admin.pluginsSection.disabled')}</span>
                                        )}
                                    </div>
                                </div>

                                {/* Actions */}
                                <div className="flex items-center gap-1.5 flex-shrink-0" role="button" tabIndex={0} onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); } }}>
                                    {plugin.id === 'fail2ban' && !migrated && (
                                        <Tooltip content={t('banviewr.migration.cardTooltip')}>
                                            <button
                                                type="button"
                                                onClick={() => showMigration()}
                                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-red-500/15 border border-red-500/40 text-red-300 hover:bg-red-500/25"
                                            >
                                                <ArrowRightLeft size={11} />
                                                {t('banviewr.migration.cardButton')}
                                            </button>
                                        </Tooltip>
                                    )}
                                    {['host-system', 'apache', 'nginx', 'npm'].includes(plugin.id) && (
                                        <Tooltip content={(plugin.settings?.readCompressed as boolean) ? t('admin.pluginsSection.tooltipCompressedOn') : t('admin.pluginsSection.tooltipCompressedOff')}>
                                            <button
                                                onClick={(e) => handleToggleCompressed(plugin.id, e)}
                                                className={`p-1.5 rounded-lg transition-colors ${
                                                    (plugin.settings?.readCompressed as boolean)
                                                        ? 'bg-cyan-500/20 border border-cyan-500/50 text-cyan-400'
                                                        : 'bg-theme-secondary border border-theme text-theme-tertiary hover:text-theme-primary'
                                                }`}
                                            >
                                                <Archive size={12} />
                                            </button>
                                        </Tooltip>
                                    )}
                                    <Tooltip content={plugin.configured ? (plugin.enabled ? t('admin.pluginsSection.tooltipDisable') : t('admin.pluginsSection.tooltipEnable')) : t('admin.pluginsSection.tooltipConfigureFirst')}>
                                        <button
                                            onClick={() => handleToggle(plugin.id, !plugin.enabled)}
                                            disabled={togglingId === plugin.id}
                                            className={`relative w-9 h-5 rounded-full transition-all flex-shrink-0 disabled:opacity-70 ${plugin.enabled ? 'bg-emerald-500 shadow-emerald-500/30' : plugin.configured ? 'bg-gray-600' : 'bg-gray-700 opacity-60'}`}
                                        >
                                            {togglingId === plugin.id
                                                ? <Loader2 size={12} className="absolute inset-0 m-auto animate-spin text-white" />
                                                : <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-md ${plugin.enabled ? 'translate-x-4' : 'translate-x-0'}`} />
                                            }
                                        </button>
                                    </Tooltip>
                                </div>
                            </div>
                        
                    </div>
                    ))}
                </div>

                {/* Options panel, below the card row. BanviewR has its own (token never in plugin settings). */}
                {expandedPluginId === 'banviewr' && (
                    <div className="mt-4 rounded-lg border border-blue-500/30 p-3">
                        <div className="flex justify-end mb-2">
                            <button type="button" onClick={handleOptionsClose} className="p-1.5 rounded-lg hover:bg-theme-tertiary text-theme-secondary" title={t('banviewr.close')}>
                                <ChevronUp size={18} />
                            </button>
                        </div>
                        <BanviewrSection />
                    </div>
                )}
                {expandedPluginId && expandedPluginId !== 'banviewr' && (
                    <PluginOptionsPanel
                        pluginId={expandedPluginId}
                        onClose={handleOptionsClose}
                    />
                )}
            </Section>

        </>
    );
};

