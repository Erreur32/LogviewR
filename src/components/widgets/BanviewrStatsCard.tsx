/**
 * Dashboard > Quick plugin stats: card of the BanviewR plugin (last 24 h, active bans, top jails).
 * Same data as the header icon summary, read through the BanviewR proxy.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { usePluginStore } from '../../stores/pluginStore';
import { useBanviewrSummary } from '../layout/BanviewrSummary';
import { getPluginIcon } from '../../utils/pluginIcons';

const Figure: React.FC<{ label: string; value: React.ReactNode; tone: string }> = ({ label, value, tone }) => (
  <div className="bg-[#0a0a0a] rounded-lg px-3 py-2 border border-gray-800">
    <div className="text-[11px] text-gray-500">{label}</div>
    <div className={`text-lg font-bold tabular-nums ${tone}`}>{value}</div>
  </div>
);

export const BanviewrStatsCard: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // /fail2ban is served by BanviewR once the old plugin is off
  const fail2banOn = usePluginStore((s) => s.plugins.some((p) => p.id === 'fail2ban' && p.enabled));
  const { summary, failed } = useBanviewrSummary(true);

  let body: React.ReactNode;
  if (summary) {
    body = (
      <>
        <div className="grid grid-cols-3 gap-2 mb-3">
          <Figure label={t('banviewr.statsCard.bans24h')} value={summary.bans24h} tone="text-red-400" />
          <Figure label={t('banviewr.statsCard.ips24h')} value={summary.ips24h} tone="text-blue-400" />
          <Figure label={t('banviewr.statsCard.active')} value={summary.activeBans ?? '-'} tone="text-amber-400" />
        </div>
        {summary.topJails.length > 0 && (
          <ul className="space-y-1 text-xs">
            {summary.topJails.map((j) => (
              <li key={j.jail} className="flex items-center justify-between gap-2">
                <span className="font-mono truncate text-gray-300">{j.jail}</span>
                <span className="tabular-nums text-red-300">{j.bans}</span>
              </li>
            ))}
          </ul>
        )}
      </>
    );
  } else if (failed) {
    body = <div className="text-sm text-amber-400 py-4">{t('header.pluginTt.bvr.noSummary')}</div>;
  } else {
    body = (
      <div className="flex items-center gap-2 text-sm text-gray-500 py-4">
        <RefreshCw size={14} className="animate-spin" />
        {t('banviewr.statsCard.loading')}
      </div>
    );
  }

  return (
    <div className="bg-[#1a1a1a] border border-red-500/30 rounded-lg p-4 hover:border-red-500/50 transition-colors flex flex-col">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <img src={getPluginIcon('banviewr')} alt="BanviewR" className="w-6 h-6" />
          <span className="font-semibold text-white">BanviewR</span>
        </div>
        <button
          type="button"
          onClick={() => navigate(fail2banOn ? '/banviewr' : '/fail2ban')}
          className="inline-flex items-center gap-1 text-xs text-red-300 hover:text-red-200"
        >
          {t('banviewr.statsCard.open')} <ExternalLink size={12} />
        </button>
      </div>

      {body}
    </div>
  );
};
