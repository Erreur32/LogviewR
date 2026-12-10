/**
 * BanviewR > Overview: ban figures over a window, top jails, countries, operators, addresses.
 */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CountryFlag, GeoCell, IpButton, JailLabel, LoadState, RefreshButton, StatTile, useBanviewrRead } from './common';
import type { BanStats, HostRow, JailRow, UnreachableHost } from './types';
import { BanTimeline, timelineStep } from './BanTimeline';

const WINDOWS = [1, 7, 30, 365] as const;

const BarList: React.FC<{ rows: Array<{ label: React.ReactNode; value: number; key: string }>; empty: string }> = ({ rows, empty }) => {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <div className="text-sm text-theme-tertiary">{empty}</div>;
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li key={r.key} className="text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate">{r.label}</span>
            <span className="tabular-nums text-theme-secondary">{r.value}</span>
          </div>
          <div className="h-1 rounded bg-theme-tertiary mt-0.5">
            <div className="h-1 rounded bg-red-500/70" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
};

export const OverviewTab: React.FC<{ hosts: HostRow[]; onOpenIp: (ip: string) => void }> = ({ hosts, onOpenIp }) => {
  const { t } = useTranslation();
  const [days, setDays] = useState<number>(1);
  const stats = useBanviewrRead<{ stats: BanStats }>('/all/stats', { days, slots: timelineStep(days) !== null }, 60_000);
  const jails = useBanviewrRead<{ jails: JailRow[]; unreachable: UnreachableHost[] }>('/all/jails', {}, 60_000);
  const s = stats.data?.stats;
  const runningJails = jails.data?.jails.filter((j) => j.running) ?? [];
  const activeBans = runningJails.reduce((sum, j) => sum + j.currentlyBanned, 0);
  const failing = runningJails.reduce((sum, j) => sum + j.currentlyFailed, 0);
  const empty = t('banviewr.empty');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-theme-secondary">{t('banviewr.overview.window')}</span>
        {WINDOWS.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setDays(d)}
            className={`px-2.5 py-1 rounded-lg text-xs border ${days === d ? 'bg-red-500/15 border-red-500/40 text-red-300' : 'border-theme text-theme-secondary hover:bg-theme-tertiary'}`}
          >
            {t('banviewr.overview.days', { count: d })}
          </button>
        ))}
        <div className="ml-auto"><RefreshButton loading={stats.loading} onClick={() => { stats.reload(); jails.reload(); }} /></div>
      </div>

      <LoadState loading={stats.loading && !s} error={stats.error} onRetry={stats.reload} />

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <StatTile label={t('banviewr.overview.totalBans')} value={s?.totalBans ?? '-'} tone="red" />
        <StatTile label={t('banviewr.overview.uniqueIps')} value={s?.uniqueIps ?? '-'} tone="amber" />
        <StatTile label={t('banviewr.overview.activeBans')} value={jails.data ? activeBans : '-'} tone="red" />
        <StatTile label={t('banviewr.overview.failing')} value={jails.data ? failing : '-'} tone="amber" />
        <StatTile label={t('banviewr.overview.hosts')} value={`${hosts.filter((h) => h.status.reachable).length}/${hosts.length}`} tone="emerald" />
      </div>

      {s && (
        <Card title={t('banviewr.overview.timeline')}>
          <BanTimeline slots={s.slots ?? []} days={days} />
        </Card>
      )}

      {s && (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-4 gap-4">
          <Card title={t('banviewr.overview.topJails')}>
            <BarList empty={empty} rows={s.topJails.slice(0, 10).map((j) => ({ key: j.jail, label: <JailLabel jail={j.jail} />, value: j.bans }))} />
          </Card>
          <Card title={t('banviewr.overview.countries')}>
            <BarList empty={empty} rows={s.countries.slice(0, 10).map((c) => ({ key: c.country, label: <CountryFlag country={c.country} />, value: c.bans }))} />
          </Card>
          <Card title={t('banviewr.overview.orgs')}>
            <BarList empty={empty} rows={s.orgs.slice(0, 10).map((o) => ({ key: o.org, label: o.org, value: o.bans }))} />
          </Card>
          <Card title={t('banviewr.overview.topIps')}>
            {s.topIps.length === 0 ? <div className="text-sm text-theme-tertiary">{empty}</div> : (
              <ul className="space-y-1 text-sm">
                {s.topIps.slice(0, 10).map((ip) => (
                  <li key={ip.ip} className="flex items-center justify-between gap-2">
                    <IpButton ip={ip.ip} onOpen={onOpenIp} />
                    <span className="truncate text-xs"><GeoCell geo={ip.geo} /></span>
                    <span className="tabular-nums text-theme-secondary">{ip.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      <Card title={t('banviewr.overview.jails')}>
        <LoadState loading={jails.loading && !jails.data} error={jails.error} onRetry={jails.reload} empty={jails.data?.jails.length === 0} />
        {jails.data && jails.data.jails.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-theme-secondary text-left">
                <tr>
                  <th className="py-1.5 pr-3">{t('banviewr.col.jail')}</th>
                  <th className="py-1.5 pr-3">{t('banviewr.col.state')}</th>
                  <th className="py-1.5 pr-3 text-right">{t('banviewr.col.banned')}</th>
                  <th className="py-1.5 pr-3 text-right">{t('banviewr.col.totalBanned')}</th>
                  <th className="py-1.5 pr-3 text-right">{t('banviewr.col.failing')}</th>
                  <th className="py-1.5 text-right">{t('banviewr.col.totalFailed')}</th>
                </tr>
              </thead>
              <tbody>
                {jails.data.jails.map((j) => (
                  <tr key={`${j.hostId ?? ''}-${j.name}`} className="border-t border-theme">
                    <td className="py-1.5 pr-3"><JailLabel jail={j.name} /></td>
                    <td className="py-1.5 pr-3">
                      <span className={`text-xs px-1.5 py-0.5 rounded ${j.running ? 'bg-emerald-500/15 text-emerald-300' : 'bg-gray-500/15 text-gray-400'}`}>
                        {j.running ? t('banviewr.jail.running') : t('banviewr.jail.stopped')}
                      </span>
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums text-red-300">{j.currentlyBanned}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{j.totalBanned}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums text-amber-300">{j.currentlyFailed}</td>
                    <td className="py-1.5 text-right tabular-nums">{j.totalFailed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
