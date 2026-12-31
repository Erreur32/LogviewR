import React, { useMemo, useState, useEffect } from 'react';
import {
  Settings,
  Home,
  FileText,
  HardDrive,
  Archive,
  LineChart,
  Timer,
  ScrollText,
  Package,
  Zap,
  ShieldAlert,
} from 'lucide-react';
import { usePluginStore } from '../../stores/pluginStore';
import { currentServerPath, keepMachineChoice, LOCAL_MACHINE_ID, placesWith, useMachinesStore, type LogPlace } from '../../stores/machinesStore';
import { ServiceButton } from './ServiceButton';
import { useBanviewrStore } from '../../stores/banviewrStore';
import { useAnalysisStore } from '../../stores/analysisStore';
import { getPluginIcon } from '../../utils/pluginIcons';
import { api } from '../../api/client';
import { Tooltip } from '../ui/Tooltip';
import { useTranslation } from 'react-i18next';
import type { LogPluginStats } from '../../types/logViewer';
import { fetchOsType } from '../../utils/osType';

export type PageType = 'dashboard' | 'log-analytics' | 'analysis' | 'settings' | 'plugins' | 'users' | 'logs' | 'log-viewer' | 'log-viewer-test' | 'fail2ban' | 'banviewr' | 'profile';

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

interface FooterLogStats { readableFiles: number; totalSize: number; totalSizeGz: number }

// The footer remounts on every page change: keep its totals for as long as the
// server caches plugin stats (60 s) instead of re-sending 2 requests per plugin.
const FOOTER_STATS_TTL_MS = 60_000;
let footerStatsCache: { key: string; stats: FooterLogStats; at: number } | null = null;

interface FooterProps {
  currentPage?: PageType;
  onPageChange?: (page: PageType) => void;
  onLogout?: () => void;
  userRole?: 'admin' | 'user' | 'viewer';
  selectedPluginId?: string | null;
  /** Log viewer: machine whose logs are shown, its files are counted */
  machineId?: string;
  /** Log viewer: shows the logs of another machine */
  onMachineChange?: (machineId: string) => void;
}

// Internal pages (handled within the dashboard)
// Only tabs that are actually displayed in the footer
const allTabs: { id: PageType; label: string; icon: React.ElementType; adminOnly?: boolean }[] = [
  { id: 'dashboard', label: 'LogviewR', icon: Home },
  { id: 'log-analytics', label: 'footer.tabStats', icon: LineChart },
  // Shown only when the log analysis is enabled (Administration > Analysis)
  { id: 'analysis', label: 'footer.tabAnalysis', icon: ShieldAlert }
];

const TAB_TOOLTIP_KEYS: Partial<Record<PageType, string>> = {
  'log-analytics': 'footer.logAnalyticsTooltip',
  analysis: 'footer.analysisTooltip'
};

export const Footer: React.FC<FooterProps> = ({
  currentPage = 'dashboard',
  onPageChange,
  onLogout,
  userRole,
  selectedPluginId,
  machineId,
  onMachineChange
}) => {
  const { t } = useTranslation();
  const { plugins } = usePluginStore();
  const { machines, localName, services, servers, chosenServers, chooseServer, load: loadMachines, loadServices } = useMachinesStore();
  const allMachines = useMemo(
    () => [{ id: LOCAL_MACHINE_ID, name: localName || t('machines.local') }, ...machines],
    [machines, localName, t]
  );
  // Read once for the whole session here: the log viewer refreshes the services
  useEffect(() => {
    if (!localName) void loadMachines();
    if (!services) void loadServices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const banviewrReady = useBanviewrStore((s) => s.status?.configured ?? false);
  const fetchBanviewrStatus = useBanviewrStore((s) => s.fetchStatus);
  useEffect(() => { fetchBanviewrStatus(); }, [fetchBanviewrStatus]);
  const analysisEnabled = useAnalysisStore((s) => s.enabled === true);
  const fetchAnalysisEnabled = useAnalysisStore((s) => s.fetchEnabled);
  useEffect(() => { fetchAnalysisEnabled(); }, [fetchAnalysisEnabled]);
  const [osType, setOsType] = useState<string | undefined>(undefined);
  const [logStats, setLogStats] = useState<FooterLogStats | null>(null);
  const [loadTimeMs, setLoadTimeMs] = useState<number | null>(null);

  // Listen for tab-loaded events from pages/tabs to show load time
  useEffect(() => {
    const handler = (e: Event) => {
      const ms = (e as CustomEvent<{ ms: number }>).detail?.ms ?? 0;
      setLoadTimeMs(ms);
    };
    window.addEventListener('tab-loaded', handler);
    return () => window.removeEventListener('tab-loaded', handler);
  }, []);

  // Load OS type for host-system plugin
  useEffect(() => {
    fetchOsType()
      .then(response => {
        if (response.success && response.result) {
          setOsType(response.result.type);
        }
      })
      .catch(err => {
        console.warn('[Footer] Failed to get OS type:', err);
      });
  }, []);

  // Filter tabs based on user role
  const visibleTabs = useMemo(() => {
    return allTabs.filter(tab => {
      // Hide admin-only tabs for non-admin users
      if (tab.adminOnly && userRole !== 'admin') {
        return false;
      }
      if (tab.id === 'analysis' && !analysisEnabled) {
        return false;
      }
      return true;
    });
  }, [userRole, analysisEnabled]);

  // Get enabled log source plugins, sorted in specific order
  const enabledLogPlugins = useMemo(() => {
    const order = ['host-system', 'apache', 'npm', 'nginx'];
    return plugins
      .filter(p => p.enabled && order.includes(p.id))
      .sort((a, b) => {
        const aIndex = order.indexOf(a.id);
        const bIndex = order.indexOf(b.id);
        if (aIndex !== -1 && bIndex !== -1) return aIndex - bIndex;
        return 0;
      });
  }, [plugins]);

  // Log viewer only, for the chosen machine: readable files count, total size (sans .gz), total size des .gz
  useEffect(() => {
    if (!machineId || enabledLogPlugins.length === 0) {
      setLogStats(null);
      return;
    }
    const machine = encodeURIComponent(machineId);
    const cacheKey = [machineId, ...enabledLogPlugins.map(p => p.id)].join(',');
    if (footerStatsCache?.key === cacheKey && Date.now() - footerStatsCache.at < FOOTER_STATS_TTL_MS) {
      setLogStats(footerStatsCache.stats);
      return;
    }
    setLogStats(null); // never the totals of the previous machine
    let cancelled = false;
    const fetchAll = async () => {
      let totalReadable = 0;
      let totalSizeNoGz = 0;
      let totalSizeWithGz = 0;
      try {
        const quickResults = await Promise.all(
          enabledLogPlugins.map((plugin) =>
            api.get<LogPluginStats>(`/api/log-viewer/plugins/${plugin.id}/stats?quick=true&machine=${machine}`)
          )
        );
        if (cancelled) return;
        quickResults.forEach((res) => {
          if (res.success && res.result) {
            totalReadable += res.result.readableFiles ?? 0;
            totalSizeNoGz += res.result.totalSize ?? 0;
          }
        });
        const fullResults = await Promise.all(
          enabledLogPlugins.map((plugin) =>
            api.get<LogPluginStats>(`/api/log-viewer/plugins/${plugin.id}/stats?machine=${machine}`)
          )
        );
        if (cancelled) return;
        fullResults.forEach((res) => {
          if (res.success && res.result) {
            totalSizeWithGz += res.result.totalSize ?? 0;
          }
        });
        const totalSizeGz = Math.max(0, totalSizeWithGz - totalSizeNoGz);
        const stats = { readableFiles: totalReadable, totalSize: totalSizeNoGz, totalSizeGz };
        footerStatsCache = { key: cacheKey, stats, at: Date.now() };
        if (!cancelled) setLogStats(stats);
      } catch (err) {
        console.warn('[Footer] Failed to fetch log stats:', err);
        if (!cancelled) setLogStats(null);
      }
    };
    fetchAll();
    return () => { cancelled = true; };
  }, [enabledLogPlugins, machineId]);

  // Get plugin display name
  const getPluginName = (pluginId: string): string => {
    switch (pluginId) {
      case 'host-system':
        return 'System';
      case 'nginx':
        return 'Nginx';
      case 'apache':
        return 'Apache';
      case 'npm':
        return 'NPM';
      default:
        return 'Plugin';
    }
  };

  const handleTabClick = (tabId: PageType) => {
    // Les paramètres de l'application (Administration) restent toujours la page "settings"
    onPageChange?.(tabId);
  };

  /** Id of the place shown now for this plugin (see placesWith) */
  const currentPlaceId = (pluginId: string): string | undefined => {
    const server = machineId === LOCAL_MACHINE_ID ? currentServerPath(servers, pluginId, chosenServers[pluginId]) : undefined;
    return server ? `${machineId}:${server}` : machineId;
  };

  const openService = (pluginId: string, place?: LogPlace) => {
    if (place) {
      const isShown = place.id === currentPlaceId(pluginId);
      keepMachineChoice(place.machineId);
      if (place.serverPath) chooseServer(pluginId, place.serverPath);
      if (!isShown) onMachineChange?.(place.machineId);
    }
    // Store selected plugin in sessionStorage BEFORE changing page
    // This ensures it's available when handlePageChange reads it
    sessionStorage.setItem('selectedPluginId', pluginId);
    // Navigate to log-viewer page with plugin selected
    onPageChange?.('log-viewer');
  };

  return (
    <footer className="fixed bottom-0 left-0 right-0 bg-theme-footer backdrop-blur-md border-t border-theme py-3 z-50" style={{ backdropFilter: 'var(--backdrop-blur)' }}>
      <div className="flex items-center justify-between w-full px-3 gap-4">
        {/* Navigation tabs (gauche) */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar flex-1 min-w-0">
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = currentPage === tab.id;
            const iconOnly = tab.id === 'log-analytics' || tab.id === 'dashboard' || tab.id === 'analysis';
            const tooltipLabel = TAB_TOOLTIP_KEYS[tab.id] ? t(TAB_TOOLTIP_KEYS[tab.id] as string) : t(tab.label);

            return (
              <Tooltip key={tab.id} content={iconOnly ? tooltipLabel : t(tab.label)} position="top">
                <button
                  onClick={() => handleTabClick(tab.id)}
                  className={`flex items-center gap-3 rounded-lg border transition-all duration-150 active:brightness-90 ${
                    iconOnly ? 'p-3' : 'px-4 py-3'
                  } ${
                    isActive
                      ? 'bg-blue-500/15 border-blue-500/40 text-blue-400'
                      : 'bg-transparent border-transparent text-theme-secondary hover:bg-theme-tertiary hover:text-theme-primary'
                  }`}
                >
                  <Icon size={18} />
                  {!iconOnly && <span className="text-sm font-medium whitespace-nowrap">{t(tab.label)}</span>}
                </button>
              </Tooltip>
            );
          })}
          
          {/* Show "Administration" button if settings tab is hidden (icon only) */}
          {!visibleTabs.find(tab => tab.id === 'settings') && (
            <Tooltip content={t('footer.administrationTooltip')} position="top">
              <button
                onClick={() => onPageChange?.('settings')}
                className={`flex items-center p-3 rounded-lg border transition-all duration-150 active:brightness-90 ${
                    currentPage === 'settings'
                      ? 'bg-blue-500/15 border-blue-500/40 text-blue-400'
                      : 'bg-transparent border-transparent text-theme-secondary hover:bg-theme-tertiary hover:text-theme-primary'
                  }`}
              >
                <Settings size={18} />
              </button>
            </Tooltip>
          )}
        </div>

        {/* Stats logs (centre) - nombre de fichiers lisibles + taille totale */}
        <div className="flex items-center justify-center gap-3 flex-shrink-0">
          {logStats !== null && (
            <>
              <Tooltip
                title={t('footer.readableFilesTitle')}
                bodyNode={
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '.25rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem', color: '#388bfd' }}>
                      <ScrollText size={11} />
                      <span style={{ fontWeight: 600 }}>{t('footer.readableFilesCount', { count: logStats.readableFiles })}</span>
                    </div>
                    <div style={{ color: '#8b949e', fontSize: '.76rem' }}>{t('footer.statsReadableFilesTooltip')}</div>
                  </div>
                }
                color="blue"
                position="top"
              >
                <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-blue-500/30 text-blue-400 text-sm font-medium cursor-help">
                  <FileText size={16} className="flex-shrink-0" />
                  {t('footer.readableFilesCount', { count: logStats.readableFiles })}
                </span>
              </Tooltip>
              <Tooltip
                title={t('footer.totalSizeTitle')}
                bodyNode={
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '.25rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem', color: '#e3b341' }}>
                      <HardDrive size={11} />
                      <span style={{ fontWeight: 600 }}>{formatBytes(logStats.totalSize)}</span>
                    </div>
                    <div style={{ color: '#8b949e', fontSize: '.76rem' }}>{t('footer.statsTotalSizeTooltip')}</div>
                  </div>
                }
                color="orange"
                position="top"
              >
                <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-amber-500/30 text-amber-400 text-sm font-medium cursor-help">
                  <HardDrive size={16} className="flex-shrink-0" />
                  {formatBytes(logStats.totalSize)}
                </span>
              </Tooltip>
              {logStats.totalSizeGz > 0 && (
                <Tooltip
                  title={t('footer.gzTitle')}
                  bodyNode={
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '.25rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem', color: '#3fb950' }}>
                        <Package size={11} />
                        <span style={{ fontWeight: 600 }}>{t('footer.gzSizeLabel', { size: formatBytes(logStats.totalSizeGz) })}</span>
                      </div>
                      <div style={{ color: '#8b949e', fontSize: '.76rem' }}>{t('footer.statsGzSizeTooltip')}</div>
                    </div>
                  }
                  color="green"
                  position="top"
                >
                  <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-emerald-500/30 text-emerald-400 text-sm font-medium cursor-help">
                    <Archive size={16} className="flex-shrink-0" />
                    {formatBytes(logStats.totalSizeGz)} .gz
                  </span>
                </Tooltip>
              )}
            </>
          )}
        </div>

        {/* Load time badge */}
        {loadTimeMs !== null && (
          <div className="flex-shrink-0">
            <Tooltip
              title={t('footer.loadTimeTitle')}
              bodyNode={
                <div style={{ display: 'flex', flexDirection: 'column', gap: '.25rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem', color: loadTimeMs < 500 ? '#3fb950' : loadTimeMs < 1500 ? '#e3b341' : '#e86a65' }}>
                    <Zap size={11} />
                    <span style={{ fontWeight: 600, fontFamily: 'monospace' }}>
                      {loadTimeMs < 1000 ? `${loadTimeMs}ms` : `${(loadTimeMs / 1000).toFixed(1)}s`}
                    </span>
                  </div>
                  <div style={{ color: '#8b949e', fontSize: '.76rem' }}>
                    {loadTimeMs < 500 ? t('footer.loadTimeExcellent') : loadTimeMs < 1500 ? t('footer.loadTimeOk') : t('footer.loadTimeSlow')}
                  </div>
                </div>
              }
              color={loadTimeMs < 500 ? 'green' : loadTimeMs < 1500 ? 'orange' : 'red'}
              position="top"
            >
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-500/20 text-slate-400 text-sm font-medium font-mono tabular-nums cursor-help">
                <Timer size={13} className="flex-shrink-0" />
                {loadTimeMs < 1000 ? `${loadTimeMs}ms` : `${(loadTimeMs / 1000).toFixed(1)}s`}
              </span>
            </Tooltip>
          </div>
        )}

        {/* Plugin buttons (droite) - affichés si plugins de logs activés ou BanviewR prêt */}
        {(enabledLogPlugins.length > 0 || banviewrReady) && (
          <div className="flex items-center gap-2 pl-2 flex-1 min-w-0 justify-end">
            {enabledLogPlugins.map((plugin) => {
              const pluginName = getPluginName(plugin.id);
              const isActive = currentPage === 'log-viewer' && selectedPluginId === plugin.id;
              const pluginIconSrc = getPluginIcon(plugin.id, plugin.id === 'host-system' ? osType : undefined);

              return (
                <ServiceButton
                  key={plugin.id}
                  name={pluginName}
                  icon={pluginIconSrc}
                  isActive={isActive}
                  places={placesWith(services, servers, allMachines, plugin.id)}
                  currentPlaceId={currentPlaceId(plugin.id)}
                  onOpen={(place) => openService(plugin.id, place)}
                />
              );
            })}

            {/* BanviewR read-only page — shown once the integration is set up */}
            {banviewrReady && (
              <button
                onClick={() => onPageChange?.('banviewr')}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg border transition-all duration-150 active:brightness-90 ${
                  currentPage === 'banviewr' || currentPage === 'fail2ban'
                    ? 'bg-red-500/15 border-red-500/40 text-red-400'
                    : 'bg-transparent border-transparent text-theme-secondary hover:bg-theme-tertiary hover:text-theme-primary'
                }`}
                title={t('footer.banviewrTitle')}
              >
                <img
                  src={getPluginIcon('banviewr')}
                  alt="BanviewR"
                  className="w-5 h-5 object-contain flex-shrink-0"
                />
                <span className="hidden sm:inline text-sm font-medium whitespace-nowrap">BanviewR</span>
              </button>
            )}
          </div>
        )}
      </div>
    </footer>
  );
};