/**
 * BanviewR > IP panel: what BanviewR knows about an address (active bans, history, blocklists),
 * crossed with LogviewR's own logs (domains and requests of that address) and the server-side
 * whois / geo / reverse DNS lookup. Also opened by an IP click in the log viewer, where BanviewR
 * may not be set up (baseUrl null: BanviewR parts hidden). No action button: banning or
 * unbanning is done in BanviewR, through the link.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, Loader2, Search, X } from 'lucide-react';
import { api } from '../../api/client';
import { MachineBadge } from '../../components/ui/MachineBadge';
import { displayPath, logFileName } from '../../utils/logPath';
import { banviewrLink } from '../../stores/banviewrStore';
import { GeoCell, LoadState } from './common';
import { BanTable } from './BansTab';
import type { IpSummary } from './types';

interface LogMatch {
  pluginId: string;
  filePath: string;
  lineNumber: number;
  content: string;
  domain?: string;
}

const WEB_PLUGINS = ['npm', 'apache', 'nginx'];

interface IpLookup {
  geo: { country: string; countryCode: string; city: string; org: string; isp: string; as: string } | null;
  whois: { org: string; country: string; asn: string; netname: string; cidr: string } | null;
  hostname: string | null;
  knownProvider: { name: string; cidr: string } | null;
}

/** Whois, geolocation and reverse DNS from /api/ip/:ip/lookup (no BanviewR needed). */
const LookupSection: React.FC<{ ip: string }> = ({ ip }) => {
  const { t } = useTranslation();
  const [info, setInfo] = useState<IpLookup | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setInfo(null);
    api.get<IpLookup & { ok?: boolean }>(`/api/ip/${encodeURIComponent(ip)}/lookup`)
      .then((res) => { if (alive && res.success && res.result && res.result.ok !== false) setInfo(res.result); })
      .catch(() => { /* lookup is best effort */ })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [ip]);

  const rows: Array<[string, string]> = [];
  if (info?.hostname) rows.push([t('banviewr.ip.lookupHostname'), info.hostname]);
  const place = [info?.geo?.city, info?.geo?.country ?? info?.whois?.country].filter(Boolean).join(', ');
  if (place) rows.push([t('banviewr.ip.lookupLocation'), place]);
  const org = info?.geo?.org || info?.geo?.isp || info?.whois?.org;
  if (org) rows.push([t('banviewr.ip.lookupOrg'), org]);
  const asn = info?.geo?.as || info?.whois?.asn;
  if (asn) rows.push(['AS', asn]);
  if (info?.whois?.netname || info?.whois?.cidr) rows.push([t('banviewr.ip.lookupNetwork'), [info.whois.netname, info.whois.cidr].filter(Boolean).join(' · ')]);
  if (info?.knownProvider) rows.push([t('banviewr.ip.lookupProvider'), `${info.knownProvider.name} (${info.knownProvider.cidr})`]);

  return (
    <section>
      <h3 className="text-sm font-medium mb-2">{t('banviewr.ip.lookupTitle')}</h3>
      {loading && <Loader2 size={14} className="animate-spin text-theme-tertiary" />}
      {!loading && rows.length === 0 && <div className="text-sm text-theme-tertiary">{t('banviewr.ip.lookupEmpty')}</div>}
      {rows.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {rows.map(([k, v]) => (
            <React.Fragment key={k}>
              <dt className="text-theme-tertiary">{k}</dt>
              <dd className="text-theme-primary break-all">{v}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}
    </section>
  );
};

/** baseUrl null: BanviewR is not set up, only the lookup and the log search are shown. */
export const IpPanel: React.FC<{ ip: string; baseUrl: string | null; onClose: () => void }> = ({ ip, baseUrl, onClose }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [summary, setSummary] = useState<IpSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [logs, setLogs] = useState<{ matches: LogMatch[]; total: number } | null>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    let alive = true;
    setSummary(null);
    setLogs(null);
    if (baseUrl === null) {
      setLoading(false);
      return () => { alive = false; };
    }
    setLoading(true);
    api.get<IpSummary & { ok: boolean; error?: string }>(`/api/banviewr/ip/${encodeURIComponent(ip)}`).then((res) => {
      if (!alive) return;
      if (res.success && res.result?.ok) {
        setSummary(res.result);
        setError(null);
      } else {
        setError(res.result?.error ?? res.error?.message ?? 'BanviewR');
      }
      setLoading(false);
    }).catch(() => {
      if (alive) {
        setError('BanviewR');
        setLoading(false);
      }
    });
    return () => { alive = false; };
  }, [ip, baseUrl]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const searchLogs = async () => {
    setSearching(true);
    try {
      const res = await api.post<{ matches: LogMatch[]; totalMatches: number }>('/api/log-viewer/search-all', {
        query: ip,
        pluginIds: WEB_PLUGINS,
        maxResults: 200,
      });
      setLogs(res.success && res.result ? { matches: res.result.matches, total: res.result.totalMatches } : { matches: [], total: 0 });
    } finally {
      setSearching(false);
    }
  };

  const domains = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of logs?.matches ?? []) if (m.domain) counts.set(m.domain, (counts.get(m.domain) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [logs]);

  const hostIds = [...new Set([...(summary?.active ?? []), ...(summary?.history ?? [])].map((b) => b.hostId).filter((h): h is number => h !== undefined))];
  const geo = summary?.history[0]?.geo ?? summary?.active[0]?.geo ?? null;
  const lists = (summary?.blocklists ?? []).flatMap((b) => b.result.lists ?? []);

  return (
    <div className="fixed inset-0 z-50">
      <button type="button" className="absolute inset-0 w-full h-full bg-black/50 cursor-default" onClick={onClose} aria-label={t('banviewr.close')} />
      <dialog
        open
        aria-label={ip}
        className="absolute inset-y-0 right-0 left-auto m-0 h-full max-h-none w-full max-w-3xl bg-theme-primary text-theme-primary border-0 border-l border-theme overflow-y-auto p-5 space-y-4"
      >
        <div className="flex items-center gap-3">
          <h2 className="font-mono text-lg text-theme-primary flex-1">{ip}</h2>
          {geo && <span className="text-sm"><GeoCell geo={geo} /></span>}
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-theme-tertiary" aria-label={t('banviewr.close')}><X size={18} /></button>
        </div>

        {baseUrl === null ? (
          <p className="text-xs text-theme-tertiary">{t('banviewr.ip.notConfigured')}</p>
        ) : (<>
        <div className="flex flex-wrap gap-2">
          {(hostIds.length > 0 ? hostIds : [null]).map((hostId) => (
            <a
              key={hostId ?? 'root'}
              href={banviewrLink(baseUrl, hostId === null ? '/addresses' : `/hosts/${hostId}/ips/${ip}`)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-500/40 text-red-300 text-xs hover:bg-red-500/10"
            >
              {t('banviewr.ip.openInBanviewr')}{hostIds.length > 1 && hostId !== null ? ` (#${hostId})` : ''} <ExternalLink size={12} />
            </a>
          ))}
        </div>
        <p className="text-xs text-theme-tertiary">{t('banviewr.ip.actionsInBanviewr')}</p>
        </>)}

        <LookupSection ip={ip} />

        <LoadState loading={loading} error={error} />

        {summary && (
          <>
            <section>
              <h3 className="text-sm font-medium mb-2">{t('banviewr.ip.active', { count: summary.active.length })}</h3>
              {summary.active.length === 0
                ? <div className="text-sm text-theme-tertiary">{t('banviewr.ip.notBanned')}</div>
                : <BanTable bans={summary.active} />}
            </section>
            {lists.length > 0 && (
              <section>
                <h3 className="text-sm font-medium mb-2">{t('banviewr.ip.blocklists')}</h3>
                <div className="flex flex-wrap gap-1.5">
                  {lists.map((l) => <span key={l.id} className="text-xs px-2 py-0.5 rounded bg-red-500/15 text-red-300">{l.name}</span>)}
                </div>
              </section>
            )}
            <section>
              <h3 className="text-sm font-medium mb-2">{t('banviewr.ip.history', { count: summary.history.length })}</h3>
              {summary.history.length === 0
                ? <div className="text-sm text-theme-tertiary">{t('banviewr.empty')}</div>
                : <BanTable bans={summary.history} />}
            </section>
          </>
        )}

        <section className="border-t border-theme pt-4">
          <div className="flex items-center gap-2 mb-2">
            <h3 className="text-sm font-medium flex-1">{t('banviewr.ip.inLogs')}</h3>
            <button
              type="button"
              onClick={searchLogs}
              disabled={searching}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-theme text-xs hover:bg-theme-tertiary disabled:opacity-50"
            >
              {searching ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
              {t('banviewr.ip.searchLogs')}
            </button>
          </div>
          <p className="text-xs text-theme-tertiary mb-2">{t('banviewr.ip.inLogsDesc')}</p>
          {logs && (
            logs.matches.length === 0 ? <div className="text-sm text-theme-tertiary">{t('banviewr.ip.noLogMatch')}</div> : (
              <>
                {domains.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {domains.map(([d, n]) => <span key={d} className="text-xs px-2 py-0.5 rounded bg-blue-500/15 text-blue-300">{d} · {n}</span>)}
                  </div>
                )}
                <div className="text-xs text-theme-secondary mb-1">{t('banviewr.ip.matches', { count: logs.total })}</div>
                <div className="font-mono text-xs space-y-1 max-h-80 overflow-auto">
                  {logs.matches.slice(0, 50).map((m, i) => (
                    <button
                      key={`${m.filePath}-${m.lineNumber}-${i}`}
                      type="button"
                      onClick={() => navigate(`/log/${m.pluginId}?file=${encodeURIComponent(m.filePath)}`)}
                      className="block w-full text-left hover:bg-theme-tertiary rounded px-1 break-all"
                      title={displayPath(m.filePath)}
                    >
                      <MachineBadge filePath={m.filePath} /> <span className="text-theme-tertiary">{logFileName(m.filePath)}:{m.lineNumber}</span> {m.content}
                    </button>
                  ))}
                </div>
              </>
            )
          )}
        </section>
      </dialog>
    </div>
  );
};
