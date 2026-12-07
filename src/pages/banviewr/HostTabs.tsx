/**
 * BanviewR > per-host reads: firewall audit and sets, blocklists, fail2ban.log.
 * Read-only: fixes are shown as BanviewR computed them, never run from here.
 */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertOctagon, AlertTriangle, CheckCircle2, Search } from 'lucide-react';
import { Card, IpButton, searchClass, LoadState, RefreshButton, formatDate, useBanviewrRead } from './common';
import type { BlocklistRow, FirewallAudit, FirewallSet, LogLine } from './types';

interface HostProps {
  hostId: number;
  onOpenIp: (ip: string) => void;
}

const Readable: React.FC<{ readable: Record<string, boolean> }> = ({ readable }) => (
  <div className="flex flex-wrap gap-2 mb-3">
    {Object.entries(readable).map(([tool, ok]) => (
      <span key={tool} className={`text-xs px-2 py-0.5 rounded ${ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-gray-500/15 text-gray-400'}`}>
        {tool} {ok ? '✓' : '✗'}
      </span>
    ))}
  </div>
);

export const FirewallTab: React.FC<HostProps> = ({ hostId, onOpenIp }) => {
  const { t } = useTranslation();
  const audit = useBanviewrRead<{ audit: FirewallAudit }>(`/hosts/${hostId}/firewall`);
  const sets = useBanviewrRead<{ readable: Record<string, boolean>; sets: FirewallSet[] }>(`/hosts/${hostId}/firewall/sets`);
  const a = audit.data?.audit;
  return (
    <div className="space-y-4">
      <Card title={t('banviewr.firewall.auditTitle')} right={<RefreshButton loading={audit.loading} onClick={audit.reload} />}>
        <LoadState loading={audit.loading && !a} error={audit.error} onRetry={audit.reload} />
        {a && (
          <>
            <Readable readable={a.readable} />
            {a.issues.length === 0 ? (
              <div className="flex items-center gap-2 text-sm text-emerald-300"><CheckCircle2 size={15} />{t('banviewr.firewall.noIssue')}</div>
            ) : (
              <ul className="space-y-2">
                {a.issues.map((issue, i) => (
                  <li key={`${issue.kind}-${issue.target ?? ''}-${issue.ip ?? ''}-${i}`} className="text-sm border border-theme rounded-lg px-3 py-2">
                    <div className="flex items-center gap-2">
                      {issue.severity === 'critical' ? <AlertOctagon size={14} className="text-red-400" /> : <AlertTriangle size={14} className="text-amber-400" />}
                      <span className="font-medium">{t(`banviewr.firewall.kind.${issue.kind}`, issue.kind)}</span>
                      {issue.jail && <span className="font-mono text-xs text-theme-secondary">{issue.jail}</span>}
                      {issue.target && <span className="font-mono text-xs text-theme-tertiary">{issue.target}</span>}
                      {issue.ip && <IpButton ip={issue.ip} onOpen={onOpenIp} />}
                    </div>
                    {issue.fix && (
                      <div className="mt-1 text-xs text-theme-tertiary">
                        {t('banviewr.firewall.fixHint')} <code className="font-mono text-theme-secondary break-all">{issue.fix}</code>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {a.jails.length > 0 && (
              <table className="w-full text-sm mt-4">
                <thead className="text-xs text-theme-secondary text-left">
                  <tr>
                    <th className="py-1.5 pr-3">{t('banviewr.col.jail')}</th>
                    <th className="py-1.5 pr-3 text-right">{t('banviewr.col.banned')}</th>
                    <th className="py-1.5">{t('banviewr.firewall.mechanism')}</th>
                  </tr>
                </thead>
                <tbody>
                  {a.jails.map((j) => (
                    <tr key={j.jail} className="border-t border-theme">
                      <td className="py-1.5 pr-3 font-mono">{j.jail}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{j.banned}</td>
                      <td className="py-1.5 text-xs font-mono text-theme-secondary">
                        {j.actions.map((m) => `${m.kind}:${m.target ?? '?'}`).join(', ') || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </Card>

      <Card title={t('banviewr.firewall.setsTitle')} right={<RefreshButton loading={sets.loading} onClick={sets.reload} />}>
        <LoadState loading={sets.loading && !sets.data} error={sets.error} onRetry={sets.reload} empty={sets.data?.sets.length === 0} />
        {sets.data && sets.data.sets.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-theme-secondary text-left">
                <tr>
                  <th className="py-1.5 pr-3">{t('banviewr.col.name')}</th>
                  <th className="py-1.5 pr-3">{t('banviewr.col.source')}</th>
                  <th className="py-1.5 pr-3 text-right">{t('banviewr.col.entries')}</th>
                  <th className="py-1.5 pr-3">{t('banviewr.col.owner')}</th>
                  <th className="py-1.5">{t('banviewr.col.state')}</th>
                </tr>
              </thead>
              <tbody>
                {sets.data.sets.map((set) => (
                  <tr key={set.id} className="border-t border-theme">
                    <td className="py-1.5 pr-3 font-mono text-xs">{set.table ? `${set.table} ` : ''}{set.name}</td>
                    <td className="py-1.5 pr-3 text-xs">{set.source}{set.family ? ` · ${set.family}` : ''}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{set.entries}</td>
                    <td className="py-1.5 pr-3 text-xs">{set.owner.label ?? set.owner.kind}</td>
                    <td className="py-1.5 text-xs">
                      {set.hooked
                        ? <span className="text-emerald-300">{set.allows ? t('banviewr.firewall.allows') : t('banviewr.firewall.hooked')}</span>
                        : <span className="text-amber-300">{t('banviewr.firewall.notHooked')}</span>}
                    </td>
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

const BlocklistState: React.FC<{ row: BlocklistRow }> = ({ row }) => {
  const { t } = useTranslation();
  if (row.lastError) return <span className="text-red-300" title={row.lastError}>{t('banviewr.blocklists.error')}</span>;
  if (row.enabled) return <span className="text-emerald-300">{t('banviewr.blocklists.on')}</span>;
  return <span className="text-gray-400">{t('banviewr.blocklists.off')}</span>;
};

export const BlocklistsTab: React.FC<{ hostId: number }> = ({ hostId }) => {
  const { t, i18n } = useTranslation();
  const res = useBanviewrRead<{ blocklists: BlocklistRow[] }>(`/hosts/${hostId}/blocklists`);
  const rows = res.data?.blocklists ?? [];
  return (
    <Card title={t('banviewr.blocklists.title')} right={<RefreshButton loading={res.loading} onClick={res.reload} />}>
      <LoadState loading={res.loading && !res.data} error={res.error} onRetry={res.reload} empty={res.data !== null && rows.length === 0} />
      {rows.length > 0 && (
        <table className="w-full text-sm">
          <thead className="text-xs text-theme-secondary text-left">
            <tr>
              <th className="py-1.5 pr-3">{t('banviewr.col.name')}</th>
              <th className="py-1.5 pr-3">{t('banviewr.col.state')}</th>
              <th className="py-1.5 pr-3 text-right">{t('banviewr.col.entries')}</th>
              <th className="py-1.5 pr-3">{t('banviewr.col.set')}</th>
              <th className="py-1.5">{t('banviewr.col.loadedAt')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id} className="border-t border-theme">
                <td className="py-1.5 pr-3">{b.name}</td>
                <td className="py-1.5 pr-3 text-xs">
                  <BlocklistState row={b} />
                </td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{b.entries + b.entries6}</td>
                <td className="py-1.5 pr-3 font-mono text-xs">{b.set}</td>
                <td className="py-1.5 text-xs whitespace-nowrap">{formatDate(b.loadedAt, i18n.language)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
};

const LEVEL_TONE: Record<string, string> = { ERROR: 'text-red-400', WARNING: 'text-amber-400' };

const EVENT_TONE: Record<string, string> = {
  ban: 'text-red-300',
  unban: 'text-emerald-300',
  found: 'text-amber-300',
  restore: 'text-blue-300',
  already: 'text-theme-tertiary',
};

export const Fail2banLogTab: React.FC<HostProps> = ({ hostId, onOpenIp }) => {
  const { t, i18n } = useTranslation();
  const [q, setQ] = useState('');
  const [applied, setApplied] = useState('');
  const [eventsOnly, setEventsOnly] = useState(true);
  const res = useBanviewrRead<{ path: string | null; readable: boolean; lines: LogLine[]; more: boolean }>(
    `/hosts/${hostId}/logs`,
    { q: applied || undefined, events: eventsOnly, limit: 300 },
    30_000,
  );
  const lines = res.data?.lines ?? [];
  return (
    <Card
      title={res.data?.path ? `fail2ban.log · ${res.data.path}` : 'fail2ban.log'}
      right={
        <>
          <label className="flex items-center gap-1.5 text-xs text-theme-secondary">
            <input type="checkbox" checked={eventsOnly} onChange={(e) => setEventsOnly(e.target.checked)} className="accent-blue-500" />
            {t('banviewr.log.eventsOnly')}
          </label>
          <form onSubmit={(e) => { e.preventDefault(); setApplied(q.trim()); }} className="relative">
            <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-theme-tertiary" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('banviewr.log.search')} className={searchClass} />
          </form>
          <RefreshButton loading={res.loading} onClick={res.reload} />
        </>
      }
    >
      <LoadState loading={res.loading && !res.data} error={res.error} onRetry={res.reload} empty={res.data !== null && lines.length === 0} />
      {res.data && !res.data.readable && <div className="text-sm text-amber-300">{t('banviewr.log.unreadable')}</div>}
      {lines.length > 0 && (
        <div className="font-mono text-xs max-h-[60vh] overflow-auto space-y-0.5">
          {lines.map((l, i) => (
            <div key={`${l.time}-${i}`} className="flex gap-2 whitespace-pre-wrap break-all">
              <span className="text-theme-tertiary whitespace-nowrap">{formatDate(l.time, i18n.language)}</span>
              <span className={`w-14 shrink-0 ${LEVEL_TONE[l.level] ?? 'text-theme-secondary'}`}>{l.level}</span>
              {l.jail && <span className="text-blue-300 shrink-0">[{l.jail}]</span>}
              {l.event && <span className={`${EVENT_TONE[l.event] ?? ''} shrink-0`}>{l.event}</span>}
              {l.ip && <IpButton ip={l.ip} onOpen={onOpenIp} />}
              <span className="text-theme-primary">{l.message}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};
