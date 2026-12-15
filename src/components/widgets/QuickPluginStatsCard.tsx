import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Plug,
  CheckCircle,
  AlertCircle,
  XCircle,
  FileText,
  RefreshCw,
  HardDrive
} from 'lucide-react';
import { CollapsibleCard } from '../settings/SettingsUi';
import { usePluginStore } from '../../stores/pluginStore';
import { LogPluginStatsCard } from './LogPluginStatsCard';
import { BanviewrStatsCard } from './BanviewrStatsCard';
import { api } from '../../api/client';
import type { LogPluginStats } from '../../types/logViewer';
import { getCachedPluginStats, setCachedPluginStats } from '../../utils/pluginStatsCache';

const LOG_SOURCE_PLUGIN_IDS = ['host-system', 'nginx', 'apache', 'npm'];

/** One figure tile: icon + label on top, value below (same look as the Administration cards). */
const StatTile: React.FC<{ icon: React.ElementType; iconClass: string; label: string; value: React.ReactNode; valueClass: string; border?: string }> = ({ icon: Icon, iconClass, label, value, valueClass, border = 'lv-border' }) => (
  <div className={`rounded-lg border ${border} lv-inset px-4 py-3`}>
    <div className="flex items-center gap-2 text-xs text-gray-500 mb-1.5">
      <Icon size={14} className={iconClass} />
      {label}
    </div>
    <div className={`text-xl font-bold tabular-nums ${valueClass}`}>{value}</div>
  </div>
);

export const QuickPluginStatsCard: React.FC = () => {
  const { t } = useTranslation();
  const { plugins, fetchPlugins } = usePluginStore();
  const [isExpanded, setIsExpanded] = useState(false);
  const [pluginStatsMap, setPluginStatsMap] = useState<Record<string, LogPluginStats>>({});
  const [isLoadingStats, setIsLoadingStats] = useState(false);
  const [hasFetched, setHasFetched] = useState(false);

  useEffect(() => {
    fetchPlugins();
  }, [fetchPlugins]);

  const banviewrOn = plugins.some(p => p.id === 'banviewr' && p.enabled);
  const enabledLogPlugins = useMemo(
    () => plugins.filter(p => p.enabled && LOG_SOURCE_PLUGIN_IDS.includes(p.id)),
    [plugins]
  );

  // Fetched lazily on first expand, not on mount, so the dashboard doesn't pay
  // for 4 plugin-stats API calls until the user actually opens this section.
  const fetchStats = useCallback(() => {
    const cacheKey = enabledLogPlugins.map(p => p.id).sort().join(',');
    const cached = getCachedPluginStats(cacheKey);
    if (cached) {
      setPluginStatsMap(cached);
      return;
    }

    setIsLoadingStats(true);
    const statsMap: Record<string, LogPluginStats> = {};

    const run = async (): Promise<void> => {
      // Phase 1: quick stats (non-compressed files only) for fast display
      const quickStatsPromises = enabledLogPlugins.map(async (plugin) => {
        try {
          const response = await api.get<LogPluginStats>(`/api/log-viewer/plugins/${plugin.id}/stats?quick=true`);
          if (response.success && response.result) {
            statsMap[plugin.id] = response.result;
          }
        } catch (error) {
          console.error(`Failed to fetch quick stats for plugin ${plugin.id}:`, error);
        }
      });
      await Promise.all(quickStatsPromises);
      setPluginStatsMap({ ...statsMap });
      setIsLoadingStats(false);

      // Phase 2: complete stats (including compressed files) in the background
      const completeStatsPromises = enabledLogPlugins.map(async (plugin) => {
        try {
          const response = await api.get<LogPluginStats>(`/api/log-viewer/plugins/${plugin.id}/stats`);
          if (response.success && response.result) {
            statsMap[plugin.id] = response.result;
            setPluginStatsMap(prev => ({ ...prev, [plugin.id]: response.result! }));
          }
        } catch (error) {
          console.error(`Failed to fetch complete stats for plugin ${plugin.id}:`, error);
        }
      });
      await Promise.all(completeStatsPromises);
      setCachedPluginStats(cacheKey, statsMap);
    };

    run().catch(error => {
      console.error('Failed to fetch plugin stats:', error);
      setIsLoadingStats(false);
    });
  }, [enabledLogPlugins]);

  useEffect(() => {
    if (isExpanded && !hasFetched && enabledLogPlugins.length > 0) {
      setHasFetched(true);
      fetchStats();
    }
  }, [isExpanded, hasFetched, enabledLogPlugins.length, fetchStats]);

  const totalStats = useMemo(() => {
    let totalFiles = 0;
    let totalReadable = 0;
    let totalUnreadable = 0;
    let totalSize = 0;
    let pluginsWithErrors = 0;
    let pluginsOk = 0;
    let pluginsWarning = 0;

    Object.values(pluginStatsMap).forEach((stats: LogPluginStats) => {
      totalFiles += stats.totalFiles || 0;
      totalReadable += stats.readableFiles || 0;
      totalUnreadable += stats.unreadableFiles || 0;
      totalSize += stats.totalSize || 0;

      if (stats.status === 'ok') pluginsOk++;
      else if (stats.status === 'warning') pluginsWarning++;
      else if (stats.status === 'error') pluginsWithErrors++;
    });

    return {
      totalFiles,
      totalReadable,
      totalUnreadable,
      totalSize,
      pluginsOk,
      pluginsWarning,
      pluginsWithErrors,
      totalPlugins: enabledLogPlugins.length
    };
  }, [pluginStatsMap, enabledLogPlugins.length]);

  return (
    <CollapsibleCard
      icon={Plug}
      color="bg-purple-500/15 text-purple-400"
      title={t('analytics.pluginStatsTitle')}
      description={t('analytics.pluginStatsDesc')}
      expanded={isExpanded}
      onToggle={() => setIsExpanded(prev => !prev)}
    >
          {enabledLogPlugins.length > 0 && (
            <div className="py-4 space-y-3">
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <StatTile icon={Plug} iconClass="text-purple-400" label={t('analytics.activePlugins')} value={totalStats.totalPlugins} valueClass="text-white" />
                <StatTile icon={FileText} iconClass="text-blue-400" label={t('analytics.totalFiles')} value={totalStats.totalFiles} valueClass="text-white" />
                <StatTile
                  icon={HardDrive}
                  iconClass="text-yellow-400"
                  label={t('analytics.totalSize')}
                  valueClass="text-yellow-200"
                  value={totalStats.totalSize >= 1024 * 1024 * 1024
                    ? `${(totalStats.totalSize / (1024 * 1024 * 1024)).toFixed(2)} GB`
                    : totalStats.totalSize >= 1024 * 1024
                    ? `${(totalStats.totalSize / (1024 * 1024)).toFixed(2)} MB`
                    : `${(totalStats.totalSize / 1024).toFixed(2)} KB`}
                />
                <StatTile icon={CheckCircle} iconClass="text-green-400" label={t('analytics.readableFiles')} value={totalStats.totalReadable} valueClass="text-green-400" />
                <StatTile icon={XCircle} iconClass="text-red-400" label={t('analytics.unreadableFiles')} value={totalStats.totalUnreadable} valueClass="text-red-400" />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <StatTile icon={CheckCircle} iconClass="text-green-400" label={t('analytics.pluginsOk')} value={totalStats.pluginsOk} valueClass="text-green-400" border="border-green-500/30" />
                <StatTile icon={AlertCircle} iconClass="text-yellow-400" label={t('analytics.pluginsWarning')} value={totalStats.pluginsWarning} valueClass="text-yellow-400" border="border-yellow-500/30" />
                <StatTile icon={XCircle} iconClass="text-red-400" label={t('analytics.pluginsError')} value={totalStats.pluginsWithErrors} valueClass="text-red-400" border="border-red-500/30" />
              </div>
            </div>
          )}

          <div className="py-4">
          {isLoadingStats ? (
            <div className="flex items-center justify-center py-8">
              <RefreshCw className="w-6 h-6 text-gray-500 animate-spin" />
              <span className="ml-2 text-gray-500">{t('analytics.loadingStats')}</span>
            </div>
          ) : enabledLogPlugins.length === 0 && !banviewrOn ? (
            <div className="rounded-lg px-4 py-3 border lv-border lv-inset">
              <div className="flex items-center gap-2 text-yellow-400">
                <AlertCircle size={20} />
                <span className="text-sm">{t('analytics.noPluginEnabled')}</span>
              </div>
              <p className="text-sm text-gray-500 mt-2">{t('analytics.enablePluginHint')}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {enabledLogPlugins.map((plugin) => (
                <LogPluginStatsCard
                  key={plugin.id}
                  pluginId={plugin.id}
                  pluginName={plugin.name}
                  onViewLogs={undefined}
                />
              ))}
              {banviewrOn && <BanviewrStatsCard />}
            </div>
          )}
          </div>
    </CollapsibleCard>
  );
};
