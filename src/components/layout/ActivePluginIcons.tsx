/**
 * Icons of the active log plugins (and Fail2ban / BanviewR with their ban summary tooltip),
 * shown in every page header: dashboard, log analytics, fail2ban and the settings.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ban, Shield, Server, Globe, Activity } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Tooltip } from '../ui/Tooltip';
import { usePluginStore } from '../../stores/pluginStore';
import { getPluginIcon } from '../../utils/pluginIcons';
import { api } from '../../api/client';
import { BanviewrSummaryBody, useBanviewrSummary } from './BanviewrSummary';
import { fetchOsType } from '../../utils/osType';

/** Order of the icons (BanviewR replaces Fail2ban, same spot) */
const PLUGIN_ICON_ORDER = ['host-system', 'apache', 'npm', 'nginx', 'fail2ban', 'banviewr'];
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

  // Fail2ban summary — fetched on mount + refresh on hover, cached 30s
  const [f2bSummary, setF2bSummary] = useState<{ bansToday: number; bansYesterday: number | null; uniqIpsToday: number; currentlyBanned: number; totalAllTimeBans: number; topJails: { jail: string; banned: number }[] } | null>(null);
  const f2bFetchedAt = useRef<number>(0);
  const fetchF2bSummary = useCallback(() => {
    if (Date.now() - f2bFetchedAt.current < 30_000) return;
    Promise.all([
      api.get<{ ok: boolean; jails?: { jail: string; currentlyBanned: number; totalBannedSqlite?: number }[] }>('/api/plugins/fail2ban/status'),
      api.get<{ ok: boolean; count: number; uniqIps: number }>('/api/plugins/fail2ban/bans-today'),
      api.get<{ ok: boolean; history?: { date: string; count: number }[] }>('/api/plugins/fail2ban/history?days=2'),
    ]).then(([statusRes, todayRes, histRes]) => {
      if (!statusRes.success || !statusRes.result?.ok) return;
      const jails = statusRes.result.jails ?? [];
      const currentlyBanned = jails.reduce((s, j) => s + (j.currentlyBanned ?? 0), 0);
      const totalAllTimeBans = jails.reduce((s, j) => s + (j.totalBannedSqlite ?? 0), 0);
      const topJails = [...jails]
        .filter(j => j.currentlyBanned > 0)
        .sort((a, b) => b.currentlyBanned - a.currentlyBanned)
        .slice(0, 4)
        .map(j => ({ jail: j.jail, banned: j.currentlyBanned }));
      const bansToday    = todayRes.success ? (todayRes.result?.count  ?? 0) : 0;
      const uniqIpsToday = todayRes.success ? (todayRes.result?.uniqIps ?? 0) : 0;
      const d = new Date(); d.setDate(d.getDate() - 1);
      const yStr = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
      const histEntries = histRes.success ? (histRes.result?.history ?? []) : [];
      const bansYesterday = histEntries.find(e => e.date === yStr)?.count ?? null;
      setF2bSummary({ bansToday, bansYesterday, uniqIpsToday, currentlyBanned, totalAllTimeBans, topJails });
      f2bFetchedAt.current = Date.now();
    }).catch(() => {});
  }, []);

  // Fetch fail2ban summary on mount when fail2ban plugin is active
  useEffect(() => {
    if (activePlugins.some(p => p.id === 'fail2ban')) fetchF2bSummary();
  }, [activePlugins, fetchF2bSummary]);
  const banviewrSummary = useBanviewrSummary(activePlugins.some(p => p.id === 'banviewr'));

  if (activePlugins.length === 0) return null;
  return (
        <div className="flex items-center gap-3">
          {activePlugins
            .sort((a, b) => {
              return PLUGIN_ICON_ORDER.indexOf(a.id) - PLUGIN_ICON_ORDER.indexOf(b.id);
            })
            .map(plugin => {
              const isFail2ban = plugin.id === 'fail2ban';
              const tooltip = PLUGIN_TOOLTIP[plugin.id];
              const tooltipColor = isFail2ban ? 'red' : (tooltip?.color ?? 'blue');
              const tooltipDesc = tooltip ? t(tooltip.desc) : plugin.name;
              const isBanviewr = plugin.id === 'banviewr';
              const hasSummary = isFail2ban || isBanviewr;
              const badgeCount = (isFail2ban ? f2bSummary?.bansToday : undefined) ?? (isBanviewr ? banviewrSummary.summary?.bans24h : undefined) ?? 0;
              const TooltipIcon = { cyan: Server, blue: Globe, red: Shield }[tooltipColor];

              const f2bBodyNode = isFail2ban ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '.3rem' }}>
                  {f2bSummary ? (
                    <>
                      {/* Aujourd'hui */}
                      <div style={{ color: '#6e7681', fontSize: '.68rem', fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', marginBottom: '.1rem' }}>{t('header.pluginTt.f2b.today')}</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem' }}>
                        <Ban size={11} style={{ color: '#e86a65', flexShrink: 0 }} />
                        <span style={{ color: '#e86a65', fontWeight: 700, fontSize: '.88rem' }}>{f2bSummary.bansToday}</span>
                        <span style={{ color: '#8b949e', fontSize: '.76rem' }}>{t('header.pluginTt.f2b.bansToday')}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem' }}>
                        <Activity size={11} style={{ color: '#58a6ff', flexShrink: 0 }} />
                        <span style={{ color: '#58a6ff', fontWeight: 600 }}>{f2bSummary.uniqIpsToday}</span>
                        <span style={{ color: '#8b949e', fontSize: '.76rem' }}>{t('header.pluginTt.f2b.uniqToday', { count: f2bSummary.uniqIpsToday })}</span>
                      </div>
                      {/* Hier */}
                      {f2bSummary.bansYesterday !== null && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem' }}>
                          <Ban size={11} style={{ color: '#8b949e', flexShrink: 0 }} />
                          <span style={{ color: '#c9d1d9', fontWeight: 600 }}>{f2bSummary.bansYesterday}</span>
                          <span style={{ color: '#8b949e', fontSize: '.76rem' }}>{t('header.pluginTt.f2b.bansYesterday')}</span>
                        </div>
                      )}
                      {/* Séparateur + stats globales */}
                      <div style={{ height: 1, background: 'rgba(255,255,255,.07)', margin: '.1rem 0' }} />
                      <div style={{ color: '#6e7681', fontSize: '.68rem', fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', marginBottom: '.1rem' }}>{t('header.pluginTt.f2b.global')}</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem' }}>
                        <Shield size={11} style={{ color: '#e3b341', flexShrink: 0 }} />
                        <span style={{ color: '#e3b341', fontWeight: 600 }}>{f2bSummary.currentlyBanned}</span>
                        <span style={{ color: '#8b949e', fontSize: '.76rem' }}>{t('header.pluginTt.f2b.currentlyBanned')}</span>
                      </div>
                      {f2bSummary.totalAllTimeBans > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem' }}>
                          <Activity size={11} style={{ color: '#3fb950', flexShrink: 0 }} />
                          <span style={{ color: '#3fb950', fontWeight: 600 }}>{f2bSummary.totalAllTimeBans.toLocaleString()}</span>
                          <span style={{ color: '#8b949e', fontSize: '.76rem' }}>{t('header.pluginTt.f2b.totalAllTime')}</span>
                        </div>
                      )}
                      {/* Top jails — bans actifs en ce moment */}
                      {f2bSummary.topJails.length > 0 && (
                        <>
                          <div style={{ height: 1, background: 'rgba(255,255,255,.07)', margin: '.1rem 0' }} />
                          <div style={{ color: '#6e7681', fontSize: '.68rem', fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', marginBottom: '.1rem' }}>{t('header.pluginTt.f2b.topJails')}</div>
                          {f2bSummary.topJails.map(j => (
                            <div key={j.jail} style={{ display: 'flex', alignItems: 'center', gap: '.4rem' }}>
                              <Shield size={10} style={{ color: '#58a6ff', flexShrink: 0 }} />
                              <span style={{ color: '#e6edf3', fontSize: '.76rem', fontFamily: 'monospace' }}>{j.jail}</span>
                              <span style={{ marginLeft: 'auto', color: '#e86a65', fontWeight: 600, fontSize: '.76rem', fontFamily: 'monospace' }}>{j.banned}</span>
                            </div>
                          ))}
                        </>
                      )}
                    </>
                  ) : (
                    <div style={{ color: '#8b949e', fontSize: '.76rem' }}>{t('header.pluginTt.f2b.noSummary')}</div>
                  )}
                </div>
              ) : (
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
                  bodyNode={isBanviewr ? <BanviewrSummaryBody summary={banviewrSummary.summary} /> : f2bBodyNode}
                  color={tooltipColor}
                  position="bottom"
                  width={hasSummary ? 220 : 200}
                >
                  <button
                    onClick={() => onPluginClick?.(plugin.id)}
                    onMouseEnter={(isFail2ban && fetchF2bSummary) || (isBanviewr && banviewrSummary.refresh) || undefined}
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
