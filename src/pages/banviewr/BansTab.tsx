/**
 * BanviewR > Active bans, History and Threats: read-only tables, any address opens the IP panel.
 */

import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';
import { Card, GeoCell, JailLabel, searchClass, selectClass, IpButton, LoadState, RefreshButton, UnreachableNotice, formatDate, formatDuration, useBanviewrRead } from './common';
import type { LocatedBan, ThreatRow, UnreachableHost } from './types';

const Filter: React.FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => {
  const { t } = useTranslation();
  return (
    <div className="relative">
      <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-theme-tertiary" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={t('banviewr.filter')} className={searchClass} />
    </div>
  );
};

function matches(ban: LocatedBan, q: string): boolean {
  if (!q) return true;
  const needle = q.toLowerCase();
  return [ban.ip, ban.jail, ban.geo?.country, ban.geo?.org, ban.geo?.city].some((v) => v?.toLowerCase().includes(needle));
}

export const BanTable: React.FC<{ bans: LocatedBan[]; onOpenIp?: (ip: string) => void; showFailures?: boolean }> = ({ bans, onOpenIp, showFailures = true }) => {
  const { t, i18n } = useTranslation();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-xs text-theme-secondary text-left">
          <tr>
            <th className="py-1.5 pr-3">{t('banviewr.col.ip')}</th>
            <th className="py-1.5 pr-3">{t('banviewr.col.jail')}</th>
            <th className="py-1.5 pr-3">{t('banviewr.col.bannedAt')}</th>
            <th className="py-1.5 pr-3">{t('banviewr.col.bantime')}</th>
            {showFailures && <th className="py-1.5 pr-3 text-right">{t('banviewr.col.failures')}</th>}
            <th className="py-1.5">{t('banviewr.col.origin')}</th>
          </tr>
        </thead>
        <tbody>
          {bans.map((b, i) => (
            <tr key={`${b.ip}-${b.jail}-${b.bannedAt}-${i}`} className="border-t border-theme">
              <td className="py-1.5 pr-3">
                <IpButton ip={b.ip} onOpen={onOpenIp} />
                {b.safe && <span className="ml-1.5 text-[10px] px-1 rounded bg-amber-500/15 text-amber-300" title={t('banviewr.safeRange')}>{b.safe}</span>}
              </td>
              <td className="py-1.5 pr-3 text-xs"><JailLabel jail={b.jail} /></td>
              <td className="py-1.5 pr-3 whitespace-nowrap text-xs">{formatDate(b.bannedAt, i18n.language)}</td>
              <td className="py-1.5 pr-3 text-xs">{formatDuration(b.bantime, t('banviewr.permanent'), i18n.language)}</td>
              {showFailures && <td className="py-1.5 pr-3 text-right tabular-nums">{b.failures}</td>}
              <td className="py-1.5 text-xs"><GeoCell geo={b.geo} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export const ActiveBansTab: React.FC<{ onOpenIp: (ip: string) => void }> = ({ onOpenIp }) => {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const res = useBanviewrRead<{ bans: LocatedBan[]; unreachable: UnreachableHost[] }>('/all/bans', {}, 60_000);
  const rows = useMemo(() => (res.data?.bans ?? []).filter((b) => matches(b, q)), [res.data, q]);
  return (
    <Card
      title={t('banviewr.bans.activeTitle', { count: res.data?.bans.length ?? 0 })}
      right={<><Filter value={q} onChange={setQ} /><RefreshButton loading={res.loading} onClick={res.reload} /></>}
    >
      <UnreachableNotice hosts={res.data?.unreachable} />
      <LoadState loading={res.loading && !res.data} error={res.error} onRetry={res.reload} empty={res.data !== null && rows.length === 0} />
      {rows.length > 0 && <BanTable bans={rows} onOpenIp={onOpenIp} />}
    </Card>
  );
};

const LIMITS = [100, 500, 1000] as const;

export const HistoryTab: React.FC<{ onOpenIp: (ip: string) => void }> = ({ onOpenIp }) => {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState<number>(100);
  const res = useBanviewrRead<{ bans: LocatedBan[] }>('/all/history', { limit });
  const rows = useMemo(() => (res.data?.bans ?? []).filter((b) => matches(b, q)), [res.data, q]);
  return (
    <Card
      title={t('banviewr.bans.historyTitle')}
      right={
        <>
          <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} className={selectClass}>
            {LIMITS.map((l) => <option key={l} value={l}>{t('banviewr.bans.last', { count: l })}</option>)}
          </select>
          <Filter value={q} onChange={setQ} />
          <RefreshButton loading={res.loading} onClick={res.reload} />
        </>
      }
    >
      <LoadState loading={res.loading && !res.data} error={res.error} onRetry={res.reload} empty={res.data !== null && rows.length === 0} />
      {rows.length > 0 && <BanTable bans={rows} onOpenIp={onOpenIp} />}
    </Card>
  );
};

const HOURS = [1, 6, 24, 168] as const;

export const ThreatsTab: React.FC<{ onOpenIp: (ip: string) => void }> = ({ onOpenIp }) => {
  const { t, i18n } = useTranslation();
  const [hours, setHours] = useState<number>(24);
  const res = useBanviewrRead<{ threats: ThreatRow[] }>('/all/threats', { hours }, 60_000);
  const rows = res.data?.threats ?? [];
  return (
    <Card
      title={t('banviewr.threats.title')}
      right={
        <>
          <select value={hours} onChange={(e) => setHours(Number(e.target.value))} className={selectClass}>
            {HOURS.map((h) => <option key={h} value={h}>{t('banviewr.threats.hours', { count: h })}</option>)}
          </select>
          <RefreshButton loading={res.loading} onClick={res.reload} />
        </>
      }
    >
      <p className="text-xs text-theme-tertiary mb-3">{t('banviewr.threats.desc')}</p>
      <LoadState loading={res.loading && !res.data} error={res.error} onRetry={res.reload} empty={res.data !== null && rows.length === 0} />
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-theme-secondary text-left">
              <tr>
                <th className="py-1.5 pr-3">{t('banviewr.col.ip')}</th>
                <th className="py-1.5 pr-3 text-right">{t('banviewr.col.bans')}</th>
                <th className="py-1.5 pr-3">{t('banviewr.col.jails')}</th>
                <th className="py-1.5 pr-3">{t('banviewr.col.firstBan')}</th>
                <th className="py-1.5 pr-3">{t('banviewr.col.lastBan')}</th>
                <th className="py-1.5">{t('banviewr.col.origin')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.ip} className="border-t border-theme">
                  <td className="py-1.5 pr-3"><IpButton ip={r.ip} onOpen={onOpenIp} /></td>
                  <td className="py-1.5 pr-3 text-right tabular-nums text-red-300">{r.bans}</td>
                  <td className="py-1.5 pr-3 text-xs"><span className="flex flex-wrap gap-x-2 gap-y-1">{r.jails.map((j) => <JailLabel key={j} jail={j} />)}</span></td>
                  <td className="py-1.5 pr-3 text-xs whitespace-nowrap">{formatDate(r.firstBanAt, i18n.language)}</td>
                  <td className="py-1.5 pr-3 text-xs whitespace-nowrap">{formatDate(r.lastBanAt, i18n.language)}</td>
                  <td className="py-1.5 text-xs"><GeoCell geo={r.geo} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
};
