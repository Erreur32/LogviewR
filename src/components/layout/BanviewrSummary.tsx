/**
 * Header icon of the BanviewR plugin: a small summary (last 24 h, active bans, top jails),
 * read through the BanviewR proxy. Inline styles, like the Fail2ban summary next to it.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, Ban, Shield } from 'lucide-react';
import { api } from '../../api/client';

export interface BanviewrSummary {
  bans24h: number;
  ips24h: number;
  activeBans: number | null;
  topJails: Array<{ jail: string; bans: number }>;
}

const REFRESH_MS = 30_000;

/** Loads the summary when `active`, and again on demand (hover) at most every 30 s */
export function useBanviewrSummary(active: boolean): { summary: BanviewrSummary | null; failed: boolean; refresh: () => void } {
  const [summary, setSummary] = useState<BanviewrSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const fetchedAt = useRef(0);

  const refresh = useCallback(() => {
    if (Date.now() - fetchedAt.current < REFRESH_MS) return;
    fetchedAt.current = Date.now();
    Promise.all([
      api.get<{ ok: boolean; stats?: { totalBans: number; uniqueIps: number; topJails: Array<{ jail: string; bans: number }> } }>('/api/banviewr/api/all/stats?days=1&slots=false'),
      api.get<{ ok: boolean; jails?: Array<{ running: boolean; currentlyBanned: number }> }>('/api/banviewr/api/all/jails'),
    ]).then(([statsRes, jailsRes]) => {
      const stats = statsRes.success && statsRes.result?.ok ? statsRes.result.stats : undefined;
      setFailed(!stats);
      if (!stats) return;
      const jails = jailsRes.success && jailsRes.result?.ok ? jailsRes.result.jails : undefined;
      setSummary({
        bans24h: stats.totalBans,
        ips24h: stats.uniqueIps,
        activeBans: jails ? jails.filter((j) => j.running).reduce((sum, j) => sum + j.currentlyBanned, 0) : null,
        topJails: stats.topJails.slice(0, 4),
      });
    }).catch(() => setFailed(true));
  }, []);

  useEffect(() => { if (active) refresh(); }, [active, refresh]);

  return { summary, failed, refresh };
}

const sectionTitle: React.CSSProperties = { color: '#6e7681', fontSize: '.68rem', fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', marginBottom: '.1rem' };
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '.4rem' };
const muted: React.CSSProperties = { color: '#8b949e', fontSize: '.76rem' };

export const BanviewrSummaryBody: React.FC<{ summary: BanviewrSummary | null }> = ({ summary }) => {
  const { t } = useTranslation();
  if (!summary) return <div style={muted}>{t('header.pluginTt.bvr.noSummary')}</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '.3rem' }}>
      <div style={sectionTitle}>{t('header.pluginTt.bvr.last24h')}</div>
      <div style={row}>
        <Ban size={11} style={{ color: '#e86a65', flexShrink: 0 }} />
        <span style={{ color: '#e86a65', fontWeight: 700, fontSize: '.88rem' }}>{summary.bans24h}</span>
        <span style={muted}>{t('header.pluginTt.bvr.bans', { count: summary.bans24h })}</span>
      </div>
      <div style={row}>
        <Activity size={11} style={{ color: '#58a6ff', flexShrink: 0 }} />
        <span style={{ color: '#58a6ff', fontWeight: 600 }}>{summary.ips24h}</span>
        <span style={muted}>{t('header.pluginTt.bvr.ips', { count: summary.ips24h })}</span>
      </div>
      {summary.activeBans !== null && (
        <div style={row}>
          <Shield size={11} style={{ color: '#e3b341', flexShrink: 0 }} />
          <span style={{ color: '#e3b341', fontWeight: 600 }}>{summary.activeBans}</span>
          <span style={muted}>{t('header.pluginTt.bvr.active')}</span>
        </div>
      )}
      {summary.topJails.length > 0 && (
        <>
          <div style={{ height: 1, background: 'rgba(255,255,255,.07)', margin: '.1rem 0' }} />
          <div style={sectionTitle}>{t('header.pluginTt.bvr.topJails')}</div>
          {summary.topJails.map((j) => (
            <div key={j.jail} style={row}>
              <Shield size={10} style={{ color: '#58a6ff', flexShrink: 0 }} />
              <span style={{ color: '#e6edf3', fontSize: '.76rem', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{j.jail}</span>
              <span style={{ marginLeft: 'auto', color: '#e86a65', fontWeight: 600, fontSize: '.76rem', fontFamily: 'monospace' }}>{j.bans}</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
};
