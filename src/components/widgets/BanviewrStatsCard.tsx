/**
 * Dashboard > Quick plugin stats: card of the BanviewR plugin (last 24 h, active bans, top jails).
 * Same data as the header icon summary, read through the BanviewR proxy.
 * Layout mirrors LogPluginStatsCard so the grid stays homogeneous.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle, ExternalLink, RefreshCw } from 'lucide-react';
import { usePluginStore } from '../../stores/pluginStore';
import { useBanviewrSummary } from '../layout/BanviewrSummary';
import { getPluginIcon } from '../../utils/pluginIcons';
import { Badge } from '../ui/Badge';

const NEUTRAL_TILE = 'bg-[#0f0f0f] border-gray-800';

const Tile: React.FC<{ label: string; value: React.ReactNode; box: string; tone: string }> = ({ label, value, box, tone }) => (
  <div className={`rounded-lg px-2 py-1.5 border flex-1 ${box}`}>
    <div className={`text-base font-bold leading-tight tabular-nums ${tone}`}>{value}</div>
    <div className="text-[9px] text-gray-400 leading-tight">{label}</div>
  </div>
);

export const BanviewrStatsCard: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // /fail2ban is served by BanviewR once the old plugin is off
  const fail2banOn = usePluginStore((s) => s.plugins.some((p) => p.id === 'fail2ban' && p.enabled));
  const { summary, failed } = useBanviewrSummary(true);

  if (!summary && !failed) {
    return (
      <div className="bg-[#1a1a1a] border border-gray-700 rounded-lg p-6">
        <div className="flex items-center justify-center py-8">
          <RefreshCw size={24} className="text-gray-400 animate-spin" />
          <span className="ml-3 text-gray-400">{t('banviewr.statsCard.loading')}</span>
        </div>
      </div>
    );
  }

  const active = summary?.activeBans ?? null;

  return (
    <div className="bg-[#1a1a1a] border border-gray-700 rounded-lg p-4 hover:border-gray-600 transition-colors flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <div className="p-2 bg-cyan-500/20 rounded-lg flex items-center justify-center">
            <img src={getPluginIcon('banviewr')} alt="BanviewR" className="w-6 h-6 object-contain" />
          </div>
          <h3 className="text-sm font-semibold text-white">BanviewR</h3>
        </div>
        <div className="flex items-center gap-1.5">
          {summary ? (
            <>
              <CheckCircle size={24} className="text-green-400" />
              <Badge variant="success" size="sm">{t('pluginCard.statusOk')}</Badge>
            </>
          ) : (
            <>
              <AlertCircle size={24} className="text-red-400" />
              <Badge variant="error" size="sm">{t('pluginCard.statusError')}</Badge>
            </>
          )}
        </div>
      </div>

      {summary ? (
        <>
          {/* Figures */}
          <div className="flex items-center gap-2 mb-3">
            <Tile
              label={t('banviewr.statsCard.bans24h')}
              value={summary.bans24h}
              box={summary.bans24h > 0 ? 'bg-red-900/20 border-red-700/50' : NEUTRAL_TILE}
              tone={summary.bans24h > 0 ? 'text-red-400' : 'text-gray-400'}
            />
            <Tile label={t('banviewr.statsCard.ips24h')} value={summary.ips24h} box={NEUTRAL_TILE} tone="text-white" />
            <Tile
              label={t('banviewr.statsCard.active')}
              value={active ?? '-'}
              box={active ? 'bg-yellow-900/20 border-yellow-700/50' : NEUTRAL_TILE}
              tone={active ? 'text-yellow-200' : 'text-gray-400'}
            />
          </div>

          {/* Top jails */}
          {summary.topJails.length > 0 && (
            <div className="mb-4">
              <h4 className="text-xs font-medium text-gray-400 mb-2">{t('header.pluginTt.bvr.topJails')}</h4>
              <div className="space-y-1.5">
                {summary.topJails.map((j) => (
                  <div key={j.jail} className="flex items-center justify-between bg-[#0f0f0f] rounded-lg p-2 border border-gray-800">
                    <Badge variant="default" size="sm">{j.jail}</Badge>
                    <span className="text-[10px] text-red-400 tabular-nums">{j.bans}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="mb-4 text-xs text-gray-400 bg-red-900/10 border border-red-700/30 rounded p-2">
          {t('header.pluginTt.bvr.noSummary')}
        </div>
      )}

      {/* Footer */}
      <div className="mt-auto pt-3 border-t border-gray-700 flex flex-col items-center gap-2">
        <button
          type="button"
          onClick={() => navigate(fail2banOn ? '/banviewr' : '/fail2ban')}
          className="inline-flex items-center gap-1 text-xs text-cyan-300 hover:text-cyan-200 transition-colors"
        >
          {t('banviewr.statsCard.open')} <ExternalLink size={12} />
        </button>
      </div>
    </div>
  );
};
