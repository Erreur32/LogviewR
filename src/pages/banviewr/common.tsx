/**
 * Shared bits of the BanviewR read-only page: data hook, cards, host picker, formatting.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { api } from '../../api/client';
import type { HostRow, IpGeo, UnreachableHost } from './types';

type Query = Record<string, string | number | boolean | undefined>;

export const selectClass = 'px-2 py-1 rounded-lg bg-theme-primary border border-theme text-xs text-theme-primary';
export const searchClass = 'pl-7 pr-2 py-1 rounded-lg bg-theme-primary border border-theme text-xs text-theme-primary w-56 focus:outline-none focus:border-blue-500/60';

function toQueryString(query: Query): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== '') params.set(k, String(v));
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

/**
 * Reads one BanviewR route through LogviewR (/api/banviewr/api/...). `path` null = do not load yet.
 * refreshMs > 0 reloads on a timer; the server caches, so several tabs cost BanviewR one call.
 */
export function useBanviewrRead<T>(path: string | null, query: Query = {}, refreshMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const key = path ? `${path}${toQueryString(query)}` : null;
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!key) return;
    const mine = ++seq.current;
    setLoading(true);
    try {
      const res = await api.get<T & { ok: boolean; code?: string; error?: string }>(`/api/banviewr/api${key}`);
      if (mine !== seq.current) return;
      if (res.success && res.result?.ok) {
        setData(res.result);
        setError(null);
      } else {
        setError(res.result?.error ?? res.error?.message ?? 'BanviewR');
      }
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    setData(null);
    load();
    if (refreshMs > 0) {
      const id = setInterval(load, refreshMs);
      return () => clearInterval(id);
    }
    return undefined;
  }, [load, refreshMs]);

  return { data, error, loading, reload: load };
}

export const Card: React.FC<{ title?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }> = ({ title, right, children, className = '' }) => (
  <div className={`bg-theme-card rounded-xl border border-theme overflow-hidden ${className}`} style={{ backdropFilter: 'var(--backdrop-blur)' }}>
    {(title || right) && (
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-theme bg-theme-primary">
        {title && <h3 className="text-sm font-medium text-theme-primary flex-1">{title}</h3>}
        {right}
      </div>
    )}
    <div className="p-4">{children}</div>
  </div>
);

export const StatTile: React.FC<{ label: string; value: React.ReactNode; tone?: 'red' | 'amber' | 'blue' | 'emerald' }> = ({ label, value, tone = 'blue' }) => {
  const tones = { red: 'text-red-400', amber: 'text-amber-400', blue: 'text-blue-400', emerald: 'text-emerald-400' };
  return (
    <div className="bg-theme-card rounded-xl border border-theme px-4 py-3">
      <div className="text-xs text-theme-secondary">{label}</div>
      <div className={`text-2xl font-semibold tabular-nums ${tones[tone]}`}>{value}</div>
    </div>
  );
};

export const LoadState: React.FC<{ loading: boolean; error: string | null; onRetry?: () => void; empty?: boolean }> = ({ loading, error, onRetry, empty }) => {
  const { t } = useTranslation();
  if (error) {
    return (
      <div className="flex items-center gap-2 text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
        <AlertTriangle size={15} />
        <span className="flex-1 break-all">{t('banviewr.error', { error })}</span>
        {onRetry && <button type="button" onClick={onRetry} className="text-xs underline">{t('banviewr.retry')}</button>}
      </div>
    );
  }
  if (loading) return <div className="flex items-center gap-2 text-sm text-theme-secondary"><Loader2 size={15} className="animate-spin" />{t('banviewr.loading')}</div>;
  if (empty) return <div className="text-sm text-theme-tertiary">{t('banviewr.empty')}</div>;
  return null;
};

export const RefreshButton: React.FC<{ loading: boolean; onClick: () => void }> = ({ loading, onClick }) => {
  const { t } = useTranslation();
  return (
    <button type="button" onClick={onClick} title={t('banviewr.refresh')} className="p-1.5 rounded-lg text-theme-secondary hover:bg-theme-tertiary">
      <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
    </button>
  );
};

export const UnreachableNotice: React.FC<{ hosts?: UnreachableHost[] }> = ({ hosts }) => {
  const { t } = useTranslation();
  if (!hosts || hosts.length === 0) return null;
  return (
    <div className="flex items-center gap-2 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2 mb-3">
      <AlertTriangle size={14} />
      {t('banviewr.unreachable', { hosts: hosts.map((h) => h.name).join(', ') })}
    </div>
  );
};

/** Host selector for per-host reads (firewall, blocklists, fail2ban.log) */
export const HostPicker: React.FC<{ hosts: HostRow[]; value: number | null; onChange: (id: number) => void }> = ({ hosts, value, onChange }) => {
  const { t } = useTranslation();
  if (hosts.length <= 1) return null;
  return (
    <label className="flex items-center gap-2 text-xs text-theme-secondary">
      {t('banviewr.host')}
      <select
        value={value ?? ''}
        onChange={(e) => onChange(Number(e.target.value))}
        className={selectClass}
      >
        {hosts.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
      </select>
    </label>
  );
};

/** Country flag from an ISO code, as an emoji: no external image request */
export function flagEmoji(country: string | null | undefined): string {
  if (!country || !/^[A-Za-z]{2}$/.test(country)) return '';
  const base = 0x1f1e6;
  const up = country.toUpperCase();
  return String.fromCodePoint(base + (up.codePointAt(0) ?? 65) - 65, base + (up.codePointAt(1) ?? 65) - 65);
}

export const GeoCell: React.FC<{ geo: IpGeo | null | undefined }> = ({ geo }) => {
  if (!geo) return <span className="text-theme-tertiary">-</span>;
  return (
    <span className="whitespace-nowrap" title={[geo.city, geo.country, geo.asn ? `AS${geo.asn}` : null].filter(Boolean).join(' · ')}>
      {flagEmoji(geo.country)} {geo.country ?? ''}
      {geo.org && <span className="text-theme-tertiary ml-1.5">{geo.org}</span>}
    </span>
  );
};

export function formatDate(value: string | number | null | undefined, lang: string): string {
  if (value === null || value === undefined) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString(lang === 'en' ? 'en-GB' : 'fr-FR', { dateStyle: 'short', timeStyle: 'medium' });
}

export function formatDuration(seconds: number | null | undefined, permanent: string, lang = 'fr'): string {
  if (seconds === null || seconds === undefined) return '-';
  if (seconds < 0) return permanent;
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86400)} ${lang === 'en' ? 'd' : 'j'}`;
}

/** Clickable address: opens the IP panel of the page (plain text when there is nothing to open) */
export const IpButton: React.FC<{ ip: string; onOpen?: (ip: string) => void }> = ({ ip, onOpen }) => (
  onOpen
    ? <button type="button" onClick={() => onOpen(ip)} className="font-mono text-blue-400 hover:underline">{ip}</button>
    : <span className="font-mono">{ip}</span>
);
