/**
 * Icons of the active log plugins (and BanviewR with its ban summary tooltip),
 * shown in every page header: dashboard, log analytics, the BanviewR page and the settings.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Shield, Server, Globe } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Tooltip } from '../ui/Tooltip';
import { usePluginStore } from '../../stores/pluginStore';
import { getPluginIcon } from '../../utils/pluginIcons';
import { BanviewrSummaryBody, useBanviewrSummary } from './BanviewrSummary';
import { fetchOsType } from '../../utils/osType';

/** Order of the icons */
const PLUGIN_ICON_ORDER = ['host-system', 'apache', 'npm', 'nginx', 'banviewr'];
/** Tooltip of each plugin icon: i18n key of its description and tooltip colour */
const PLUGIN_TOOLTIP: Record<string, { desc: string; color: 'cyan' | 'blue' | 'red' }> = {
  'host-system': { desc: 'header.pluginTt.hostSystem', color: 'cyan' },
  apache: { desc: 'header.pluginTt.apache', color: 'blue' },
  nginx: { desc: 'header.pluginTt.nginx', color: 'blue' },
  npm: { desc: 'header.pluginTt.npm', color: 'blue' },
  banviewr: { desc: 'header.pluginTt.banviewr', color: 'red' },
};
const TOOLTIP_TEXT_COLOR = { cyan: '#39c5cf', blue: '#388bfd', red: '#e86a65' } as const;


export const ActivePluginIcons: React.FC<{ onPluginClick?: (pluginId: string) => void; osType?: string }> = ({ onPluginClick, osType: osTypeProp }) => {
  const { t } = useTranslation();
  const { plugins } = usePluginStore();
  const activePlugins = useMemo(
    () => plugins.filter(p => p.enabled && PLUGIN_ICON_ORDER.includes(p.id)),
    [plugins]
  );

  // OS type picks the host-system icon (Debian, Ubuntu...); fetched here when the page does not give it
  const [osTypeState, setOsTypeState] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (osTypeProp || !activePlugins.some(p => p.id === 'host-system')) return;
    fetchOsType()
      .then(res => { if (res.success && res.result) setOsTypeState(res.result.type); })
      .catch(() => { /* default icon */ });
  }, [osTypeProp, activePlugins]);
  const osType = osTypeProp || osTypeState;

  const banviewrSummary = useBanviewrSummary(activePlugins.some(p => p.id === 'banviewr'));

  if (activePlugins.length === 0) return null;
  return (
        <div className="flex items-center gap-3">
          {activePlugins
            .sort((a, b) => {
              return PLUGIN_ICON_ORDER.indexOf(a.id) - PLUGIN_ICON_ORDER.indexOf(b.id);
            })
            .map(plugin => {
              const tooltip = PLUGIN_TOOLTIP[plugin.id];
              const tooltipColor = tooltip?.color ?? 'blue';
              const tooltipDesc = tooltip ? t(tooltip.desc) : plugin.name;
              const isBanviewr = plugin.id === 'banviewr';
              const badgeCount = (isBanviewr ? banviewrSummary.summary?.bans24h : undefined) ?? 0;
              const TooltipIcon = { cyan: Server, blue: Globe, red: Shield }[tooltipColor];

              const defaultBody = (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '.25rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem', color: TOOLTIP_TEXT_COLOR[tooltipColor] }}>
                    <TooltipIcon size={11} />
                    <span style={{ fontWeight: 600 }}>{t('header.pluginTt.active')}</span>
                  </div>
                  <div style={{ color: '#8b949e', fontSize: '.76rem' }}>{tooltipDesc}</div>
                </div>
              );

              return (
                <Tooltip
                  key={plugin.id}
                  title={plugin.name}
                  bodyNode={isBanviewr ? <BanviewrSummaryBody summary={banviewrSummary.summary} /> : defaultBody}
                  color={tooltipColor}
                  position="bottom"
                  width={isBanviewr ? 220 : 200}
                >
                  <button
                    onClick={() => onPluginClick?.(plugin.id)}
                    onMouseEnter={(isBanviewr && banviewrSummary.refresh) || undefined}
                    className="p-1 bg-theme-secondary hover:bg-theme-primary border border-theme-border rounded-lg transition-colors"
                    style={{ position: 'relative' }}
                  >
                    <img
                      src={getPluginIcon(plugin.id, osType)}
                      alt={plugin.name}
                      className="w-6 h-6 flex-shrink-0"
                    />
                    {badgeCount > 0 && (
                      <span style={{
                        position: 'absolute', top: -5, right: -5,
                        minWidth: 16, height: 16, padding: '0 3px',
                        background: '#c0392b', borderRadius: 9999,
                        border: '1.5px solid #0d1117',
                        fontSize: '.6rem', fontWeight: 900, color: '#ffe0de',
                        textShadow: '0 1px 2px rgba(0,0,0,.8)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        lineHeight: 1, pointerEvents: 'none',
                      }}>
                        {badgeCount > 99 ? '99+' : badgeCount}
                      </span>
                    )}
                  </button>
                </Tooltip>
              );
            })}
        </div>
  );
};
