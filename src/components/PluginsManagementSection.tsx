/**
 * Plugins Management Section
 * 
 * Component for managing plugins within Administration settings (/settings/plugins).
 * Layout: a grid of plugin cards (state, .gz reading, on/off switch); clicking a card opens
 * its configuration panel below the grid.
 */

import React, { useEffect, useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Settings, XCircle, AlertCircle, Archive, Loader2, ArrowRightLeft, ChevronDown, X } from 'lucide-react';
import { usePluginStore } from '../stores/pluginStore';
import { Section } from './SettingsSection';
import { PluginOptionsPanel } from './PluginOptionsPanel';
import { getPluginIcon } from '../utils/pluginIcons';
import { api } from '../api/client';
import { Tooltip } from './ui/Tooltip';
import { useNotificationStore } from '../stores/notificationStore';
import { useBanviewrMigrationStore } from '../stores/banviewrStore';
import { BanviewrSection } from './BanviewrSection';
import { Switch, SettingsModal } from './settings/SettingsUi';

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
                        return; // Block, modal shown
                    }
                }
            } catch { /* ignore network errors, fall through to connection test */ }
        }

        // Test connection before enabling, blocks activation on failure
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
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                    {sortedPlugins.map((plugin) => {
                        const expanded = expandedPluginId === plugin.id;
                        const iconTint = plugin.enabled && plugin.connectionStatus
                            ? 'border-emerald-500/30 bg-emerald-500/10'
                            : plugin.enabled ? 'border-yellow-500/30 bg-yellow-500/10' : 'lv-border lv-muted';
                        return (
                            <div
                                key={plugin.id}
                                className={`flex items-center gap-3 rounded-xl border lv-card px-4 py-3 cursor-pointer transition-colors ${
                                    expanded ? 'border-cyan-500/50 ring-1 ring-cyan-500/30' : 'lv-border hover:border-gray-700'
                                }`}
                                role="button"
                                tabIndex={0}
                                aria-expanded={expanded}
                                title={expanded ? t('admin.pluginsSection.tooltipOptionsClose') : t('admin.pluginsSection.tooltipOptionsOpen')}
                                onClick={() => handleToggleOptions(plugin.id)}
                                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleToggleOptions(plugin.id); } }}
                            >
                                {/* Icon, tinted by state */}
                                <div className={`w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 overflow-hidden border ${iconTint}`}>
                                    {ICON_PLUGINS.has(plugin.id) ? (
                                        <img src={getPluginIcon(plugin.id, plugin.id === 'host-system' ? osType : undefined)} alt={plugin.name} className={`w-6 h-6 object-contain ${plugin.enabled ? '' : 'opacity-60 grayscale'}`} />
                                    ) : (
                                        <Settings size={16} className={plugin.enabled && plugin.connectionStatus ? 'text-emerald-400' : plugin.enabled ? 'text-yellow-400' : 'text-gray-400'} />
                                    )}
                                </div>

                                {/* Name + status */}
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="font-semibold text-white text-sm truncate">{plugin.name}</span>
                                        {plugin.id === 'fail2ban' && (
                                            <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase bg-amber-500/20 text-amber-300 border border-amber-500/30 flex-shrink-0">
                                                {t('banviewr.migration.deprecatedBadge')}
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1.5 mt-0.5 text-xs">
                                        {notConfiguredId === plugin.id ? (
                                            <span className="inline-flex items-center gap-1 text-orange-400"><AlertCircle size={11} />{t('admin.pluginsSection.notConfiguredBadge')}</span>
                                        ) : plugin.connectionStatus ? (
                                            <span className="inline-flex items-center gap-1.5 text-emerald-400"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />{t('admin.pluginsSection.connected')}</span>
                                        ) : plugin.enabled ? (
                                            <span className="inline-flex items-center gap-1.5 text-yellow-400"><span className="h-1.5 w-1.5 rounded-full bg-yellow-400" />{t('admin.pluginsSection.notConnected')}</span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1.5 text-gray-500"><span className="h-1.5 w-1.5 rounded-full bg-gray-600" />{t('admin.pluginsSection.disabled')}</span>
                                        )}
                                    </div>
                                </div>

                                {/* Actions (never open the panel) */}
                                <div className="flex items-center gap-2 flex-shrink-0" role="button" tabIndex={0} onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); } }}>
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
                                                type="button"
                                                onClick={(e) => handleToggleCompressed(plugin.id, e)}
                                                className={`p-1.5 rounded-lg border transition-colors ${
                                                    (plugin.settings?.readCompressed as boolean)
                                                        ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                                                        : 'lv-muted border-gray-700 text-gray-500 hover:text-gray-200'
                                                }`}
                                            >
                                                <Archive size={12} />
                                            </button>
                                        </Tooltip>
                                    )}
                                    <Tooltip content={plugin.configured ? (plugin.enabled ? t('admin.pluginsSection.tooltipDisable') : t('admin.pluginsSection.tooltipEnable')) : t('admin.pluginsSection.tooltipConfigureFirst')}>
                                        {togglingId === plugin.id ? (
                                            <span className="inline-flex h-6 w-11 items-center justify-center rounded-full bg-gray-700">
                                                <Loader2 size={13} className="animate-spin text-white" />
                                            </span>
                                        ) : (
                                            <span className={`inline-flex ${!plugin.configured && !plugin.enabled ? 'opacity-60' : ''}`}>
                                                <Switch enabled={plugin.enabled} onChange={(v) => handleToggle(plugin.id, v)} label={plugin.name} />
                                            </span>
                                        )}
                                    </Tooltip>
                                    <ChevronDown size={16} className={`text-gray-500 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                                </div>
                            </div>
                        );
                    })}
                </div>

                {/* Options panel, below the card row. BanviewR has its own (token never in plugin settings). */}
                {/* Options in a window over the grid. BanviewR has its own (token never in plugin settings). */}
                {expandedPluginId === 'banviewr' && (
                    <SettingsModal label="BanviewR" onClose={handleOptionsClose}>
                        <div className="flex justify-end mb-2">
                            <button type="button" onClick={handleOptionsClose} className="p-1.5 rounded-lg border lv-border text-gray-400 hover:text-white transition-colors" title={t('banviewr.close')} aria-label={t('banviewr.close')}>
                                <X size={16} />
                            </button>
                        </div>
                        <BanviewrSection />
                    </SettingsModal>
                )}
                {expandedPluginId && expandedPluginId !== 'banviewr' && (
                    <SettingsModal label={plugins.find(p => p.id === expandedPluginId)?.name ?? expandedPluginId} onClose={handleOptionsClose}>
                        <PluginOptionsPanel
                            pluginId={expandedPluginId}
                            onClose={handleOptionsClose}
                        />
                    </SettingsModal>
                )}
            </Section>

        </>
    );
};

