/**
 * BanviewR page (read-only)
 *
 * fail2ban figures of every host BanviewR watches: overview, active bans, history, threats,
 * firewall, blocklists, fail2ban.log. Nothing here changes fail2ban, and the fail2ban
 * configuration is not shown (it can hold keys): both live in BanviewR, reached by links.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Loader2, Settings as SettingsIcon, ShieldCheck } from 'lucide-react';
import { useBanviewrStore, banviewrLink } from '../stores/banviewrStore';
import { useUserAuthStore } from '../stores';
import { BanviewrSetupGuide } from '../components/BanviewrSetupGuide';
import { HostColorsProvider, HostPicker, LoadState, buildHostColors, useBanviewrRead } from './banviewr/common';
import { OverviewTab } from './banviewr/OverviewTab';
import { ActiveBansTab, HistoryTab, ThreatsTab } from './banviewr/BansTab';
import { BlocklistsTab, Fail2banLogTab, FirewallTab } from './banviewr/HostTabs';
import { IpPanel } from './banviewr/IpPanel';
import type { HostRow } from './banviewr/types';

const TABS = ['overview', 'bans', 'history', 'threats', 'firewall', 'blocklists', 'log'] as const;
type Tab = typeof TABS[number];
const HOST_TABS = new Set<Tab>(['firewall', 'blocklists', 'log']);

/** BanviewR UI page matching each tab, for the "open in BanviewR" link */
const BANVIEWR_PATH: Record<Tab, string> = {
  overview: '/',
  bans: '/live',
  history: '/addresses',
  threats: '/stats',
  firewall: '/firewall',
  blocklists: '/blocklists',
  log: '/log',
};

export const BanviewrPage: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { status, fetchStatus } = useBanviewrStore();
  const isAdmin = useUserAuthStore((s) => s.user?.role === 'admin');
  const [openIp, setOpenIp] = useState<string | null>(null);
  const [hostId, setHostId] = useState<number | null>(null);

  const fromPath = location.pathname.split('/')[2] as Tab | undefined;
  const tab: Tab = fromPath && (TABS as readonly string[]).includes(fromPath) ? fromPath : 'overview';
  // Served at /fail2ban once the old plugin is off, at /banviewr while both run
  const base = location.pathname.startsWith('/fail2ban') ? '/fail2ban' : '/banviewr';
  const setTab = (next: Tab) => navigate(next === 'overview' ? base : `${base}/${next}`);

  useEffect(() => { fetchStatus(); }, [fetchStatus]);

  const ready = status?.configured ?? false;
  const hosts = useBanviewrRead<{ hosts: HostRow[] }>(ready ? '/hosts' : null, {}, 60_000);
  const hostList = useMemo(() => hosts.data?.hosts ?? [], [hosts.data]);
  const hostColors = useMemo(() => buildHostColors(hostList), [hostList]);

  useEffect(() => {
    if (hostId === null && hostList.length > 0) setHostId((hostList.find((h) => h.primary) ?? hostList[0]).id);
  }, [hostList, hostId]);

  if (!status) {
    return <div className="flex items-center justify-center h-full text-theme-secondary gap-2"><Loader2 size={18} className="animate-spin" />{t('banviewr.loading')}</div>;
  }

  if (!ready) {
    return (
      <div className="max-w-2xl mx-auto mt-10 p-6 bg-theme-card border border-theme rounded-xl space-y-4">
        <div className="text-center space-y-2">
          <ShieldCheck size={32} className="mx-auto text-red-400" />
          <h1 className="text-lg font-semibold">{t('banviewr.notConfiguredTitle')}</h1>
          <p className="text-sm text-theme-secondary">{t('banviewr.notConfiguredDesc')}</p>
        </div>
        <BanviewrSetupGuide />
        {isAdmin && (
          <div className="text-center"><button type="button" onClick={() => navigate('/settings/plugins/banviewr')} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm">
            <SettingsIcon size={14} />{t('banviewr.goToSettings')}
          </button></div>
        )}
      </div>
    );
  }

  const showHostPicker = HOST_TABS.has(tab);

  return (
    <HostColorsProvider value={hostColors}>
    <div className="flex flex-col h-full">
      <div className="flex flex-wrap items-center gap-3 px-4 md:px-6 py-3 border-b border-theme bg-theme-primary">
        <button type="button" onClick={onBack} className="p-1.5 rounded-lg hover:bg-theme-tertiary" title={t('banviewr.back')}><ArrowLeft size={18} /></button>
        <ShieldCheck size={20} className="text-red-400" />
        <h1 className="text-lg font-semibold">{t('banviewr.title')}</h1>
        <span className="text-xs px-2 py-0.5 rounded bg-blue-500/15 text-blue-300">{t('banviewr.readOnlyBadge')}</span>
        {status.version && <span className="text-xs text-theme-tertiary">BanviewR v{status.version}</span>}
        {!status.reachable && <span className="text-xs text-red-300">{t('banviewr.unreachableShort')}</span>}
        <div className="ml-auto flex items-center gap-3">
          {showHostPicker && <HostPicker hosts={hostList} value={hostId} onChange={setHostId} />}
          <a href={banviewrLink(status.url, '/config')} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-theme-secondary hover:text-theme-primary">
            {t('banviewr.configLink')} <ExternalLink size={12} />
          </a>
          <a href={banviewrLink(status.url, BANVIEWR_PATH[tab])} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-500/40 text-red-300 text-xs hover:bg-red-500/10">
            {t('banviewr.openBanviewr')} <ExternalLink size={12} />
          </a>
        </div>
      </div>

      <div className="flex gap-1 px-4 md:px-6 pt-3 overflow-x-auto">
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3 py-1.5 rounded-lg text-sm whitespace-nowrap border ${tab === id ? 'bg-red-500/15 border-red-500/40 text-red-300' : 'border-transparent text-theme-secondary hover:bg-theme-tertiary'}`}
          >
            {t(`banviewr.tabs.${id}`)}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-4 md:px-6 py-4">
        {hosts.error && <div className="mb-3"><LoadState loading={false} error={hosts.error} onRetry={hosts.reload} /></div>}
        {tab === 'overview' && <OverviewTab hosts={hostList} onOpenIp={setOpenIp} />}
        {tab === 'bans' && <ActiveBansTab onOpenIp={setOpenIp} />}
        {tab === 'history' && <HistoryTab onOpenIp={setOpenIp} />}
        {tab === 'threats' && <ThreatsTab onOpenIp={setOpenIp} />}
        {showHostPicker && hostId === null && <LoadState loading={hosts.loading} error={null} empty={!hosts.loading} />}
        {tab === 'firewall' && hostId !== null && <FirewallTab hostId={hostId} onOpenIp={setOpenIp} />}
        {tab === 'blocklists' && hostId !== null && <BlocklistsTab hostId={hostId} />}
        {tab === 'log' && hostId !== null && <Fail2banLogTab hostId={hostId} onOpenIp={setOpenIp} />}
      </div>

      {openIp && <IpPanel ip={openIp} baseUrl={status.url} onClose={() => setOpenIp(null)} />}
    </div>
    </HostColorsProvider>
  );
};
