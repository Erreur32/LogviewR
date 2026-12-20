/**
 * Trusted reverse proxies: the ones of TRUSTED_PROXY_IPS (read only here) and the ones added here.
 * Each change is saved at once and needs no restart.
 */

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Network, Plus, Trash2 } from 'lucide-react';
import { api } from '../../api/client';
import { useNotificationStore } from '../../stores/notificationStore';
import { FIELD_CLASS, RowValue, SettingBlock, SettingRow, SettingsCard } from './SettingsUi';

interface TrustedProxies {
    saved: string[];
    fromEnv: string[];
    clientIp: string;
    detected: string | null;
}

const URL = '/api/security/trusted-proxies';
const ADD_CLASS = 'flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 text-sm text-cyan-300 hover:bg-cyan-500/20 transition-colors shrink-0 disabled:opacity-50 disabled:cursor-not-allowed';

export const TrustedProxiesCard: React.FC = () => {
    const { t } = useTranslation();
    const notify = useNotificationStore((s) => s.addAction);
    const [proxies, setProxies] = useState<TrustedProxies | null>(null);
    const [draft, setDraft] = useState('');
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        void api.get<TrustedProxies>(URL).then((res) => {
            if (res.success && res.result) setProxies(res.result);
            else notify(res.error?.message ?? t('security.saveError'), false);
        });
    }, []);

    if (!proxies) return null;
    const { saved, fromEnv, clientIp, detected } = proxies;

    const save = async (ips: string[]): Promise<boolean> => {
        setBusy(true);
        const res = await api.put<TrustedProxies>(URL, { ips });
        setBusy(false);
        const ok = Boolean(res.success && res.result);
        if (ok) setProxies(res.result!);
        notify(ok ? t('security.proxies.saved') : res.error?.message ?? t('security.saveError'), ok);
        return ok;
    };
    const addDraft = async () => {
        const ip = draft.trim();
        if (ip && !busy && await save([...saved, ip])) setDraft('');
    };

    return (
        <SettingsCard icon={Network} color="bg-emerald-500/15 text-emerald-400" title={t('security.proxies.title')} description={t('security.proxies.desc')}>
            <SettingRow label={t('security.proxies.yourAddress')} help={t('security.proxies.yourAddressHelp')}>
                <RowValue mono>{clientIp}</RowValue>
            </SettingRow>
            {detected && (
                <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                    <p className="flex items-start gap-2 text-xs text-amber-300 grow basis-60">
                        <AlertTriangle size={14} className="text-amber-400 mt-0.5 shrink-0" />
                        {t('security.proxies.detected', { ip: detected })}
                    </p>
                    <button type="button" disabled={busy} onClick={() => void save([...saved, detected])} className={ADD_CLASS}>
                        <Plus size={14} />
                        <span>{t('security.proxies.trust', { ip: detected })}</span>
                    </button>
                </div>
            )}
            <SettingBlock label={t('security.proxies.list')} help={t('security.proxies.listHelp')}>
                <div className="space-y-3">
                    <div className="flex gap-2">
                        <input
                            type="text"
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') void addDraft(); }}
                            placeholder={t('security.proxies.example')}
                            aria-label={t('security.proxies.list')}
                            className={`${FIELD_CLASS} flex-1 min-w-0 font-mono placeholder-gray-500`}
                        />
                        <button type="button" disabled={busy || !draft.trim()} onClick={() => void addDraft()} className={ADD_CLASS}>
                            <Plus size={14} />
                            <span>{t('security.add')}</span>
                        </button>
                    </div>
                    {saved.length + fromEnv.length === 0 ? (
                        <p className="text-xs text-gray-500">{t('security.proxies.none')}</p>
                    ) : (
                        <div className="divide-y lv-divide rounded-lg border lv-border">
                            {fromEnv.map((ip) => (
                                <div key={`env ${ip}`} className="flex items-center justify-between gap-3 px-3 py-2">
                                    <span className="text-sm text-white font-mono truncate">{ip}</span>
                                    <span className="text-xs text-gray-500 shrink-0" title={t('security.proxies.fromEnvHelp')}>TRUSTED_PROXY_IPS</span>
                                </div>
                            ))}
                            {saved.map((ip) => (
                                <div key={ip} className="flex items-center justify-between gap-3 px-3 py-2">
                                    <span className="text-sm text-white font-mono truncate">{ip}</span>
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void save(saved.filter((other) => other !== ip))}
                                        className="text-red-400 hover:text-red-300 transition-colors shrink-0 disabled:opacity-50"
                                        title={t('security.remove')}
                                        aria-label={`${t('security.remove')} ${ip}`}
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </SettingBlock>
        </SettingsCard>
    );
};
