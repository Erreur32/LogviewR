/**
 * Administration > Machines: those that send their logs, and the code that lets a new one in.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Ban, KeyRound, Plus, Server, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { APP_VERSION } from '../constants/version';
import { useMachinesStore } from '../stores/machinesStore';
import { FIELD_CLASS, SettingBlock, SettingsCard } from './settings/SettingsUi';
import { CopyBlock } from './ui/CopyBlock';

const START_RECEIVER = 'docker compose --profile agents up -d';
const RELEASES = 'https://github.com/Erreur32/LogviewR/releases/download';
const REFRESH_MS = 15_000;

interface MachineDetails {
    id: string;
    name: string;
    status: 'active' | 'waiting' | 'revoked';
    lastSeenAt: number | null;
    logs: number;
    bytes: number;
}

interface Overview {
    certificate: string | null;
    installerSha256: string;
    machines: MachineDetails[];
}

const STATUS_CLASS: Record<MachineDetails['status'], string> = {
    active: 'bg-emerald-500/15 text-emerald-300',
    waiting: 'bg-amber-500/15 text-amber-300',
    revoked: 'bg-red-500/15 text-red-300'
};

const installCommand = (address: string, certificate: string, installerSha256: string): string =>
    `curl -fsSLO ${RELEASES}/v${APP_VERSION}/install-agent.sh && \\\n`
    + `echo "${installerSha256}  install-agent.sh" | sha256sum -c && \\\n`
    + `sh install-agent.sh --version ${APP_VERSION} --server https://${address}:7501 --certificate ${certificate}`;

const MachineRow: React.FC<{ machine: MachineDetails; onCode: () => void; onRevoke: () => void; onDelete: () => void }> = ({ machine, onCode, onRevoke, onDelete }) => {
    const { t, i18n } = useTranslation();
    const { name, status, lastSeenAt, logs, bytes } = machine;
    const button = 'p-1.5 rounded hover:bg-theme-tertiary text-theme-secondary disabled:opacity-30';
    return (
        <tr className="border-t lv-border">
            <td className="py-2 pr-4 text-gray-100">{name}</td>
            <td className="py-2 pr-4"><span className={`px-2 py-0.5 rounded text-xs ${STATUS_CLASS[status]}`}>{t(`machines.admin.statuses.${status}`)}</span></td>
            <td className="py-2 pr-4 text-gray-400">{lastSeenAt ? new Date(lastSeenAt * 1000).toLocaleString(i18n.language) : t('machines.admin.never')}</td>
            <td className="py-2 pr-4 text-gray-400 tabular-nums">{(bytes / 1024 / 1024).toLocaleString(i18n.language, { maximumFractionDigits: 1 })} MB, {t('machines.admin.logs', { count: logs })}</td>
            <td className="py-2 text-right whitespace-nowrap">
                <button type="button" className={button} onClick={onCode} title={`${t('machines.admin.newCode')}. ${t('machines.admin.newCodeHelp')}`} aria-label={t('machines.admin.newCode')}><KeyRound size={14} /></button>
                <button type="button" className={button} onClick={onRevoke} disabled={status === 'revoked'} title={t('machines.admin.revoke')} aria-label={t('machines.admin.revoke')}><Ban size={14} /></button>
                <button type="button" className={`${button} hover:text-red-400`} onClick={onDelete} title={t('machines.admin.delete')} aria-label={t('machines.admin.delete')}><Trash2 size={14} /></button>
            </td>
        </tr>
    );
};

export const MachinesSection: React.FC = () => {
    const { t } = useTranslation();
    const reloadSelectors = useMachinesStore((s) => s.load);
    const [overview, setOverview] = useState<Overview | null>(null);
    const [error, setError] = useState('');
    const [name, setName] = useState('');
    const [address, setAddress] = useState(window.location.hostname);
    const [made, setMade] = useState<{ name: string; code: string } | null>(null);

    const load = useCallback(async () => {
        const res = await api.get<Overview>('/api/machines').catch(() => null);
        if (res?.success && res.result) setOverview(res.result);
        else setError(t('machines.admin.loadFailed'));
    }, [t]);

    useEffect(() => {
        void load();
        const timer = setInterval(() => void load(), REFRESH_MS);
        return () => clearInterval(timer);
    }, [load]);

    /** Runs an action, then shows the list again. Returns its result when it succeeded. */
    const act = async <T extends object>(request: Promise<{ success: boolean; result?: T & { ok: boolean; error?: string } }>): Promise<T | null> => {
        setError('');
        const result = (await request.catch(() => null))?.result;
        if (!result?.ok) setError(t(result?.error === 'INVALID_NAME' ? 'machines.admin.invalidName' : 'machines.admin.failed'));
        await Promise.all([load(), reloadSelectors()]);
        return result?.ok ? result : null;
    };

    const makeCode = async (machineName: string) => {
        setMade(null);
        const result = await act(api.post<{ ok: boolean; code: string }>('/api/machines/code', { name: machineName }));
        if (!result) return;
        setMade({ name: machineName, code: result.code });
        setName('');
    };
    const confirmed = (key: string, machine: MachineDetails): boolean => window.confirm(t(`machines.admin.${key}`, { name: machine.name }));

    const machines = overview?.machines ?? [];
    return (
        <div className="space-y-6">
            {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
            <SettingsCard icon={Server} color="bg-cyan-500/15 text-cyan-400" title={t('machines.admin.title')} description={t('machines.admin.description')}>
                {overview && !overview.certificate && (
                    <SettingBlock label={t('machines.admin.notStarted')} help={t('machines.admin.notStartedHelp')}><CopyBlock text={START_RECEIVER} /></SettingBlock>
                )}
                <div className="py-3.5 overflow-x-auto">
                    {overview && machines.length === 0 && <p className="text-sm text-gray-500">{t('machines.admin.none')}</p>}
                    {machines.length > 0 && (
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="text-left text-xs text-gray-500">
                                    {['name', 'status', 'lastSeen', 'volume'].map((key) => <th key={key} className="pb-2 pr-4 font-medium">{t(`machines.admin.${key}`)}</th>)}
                                    <th aria-hidden />
                                </tr>
                            </thead>
                            <tbody>
                                {machines.map((machine) => (
                                    <MachineRow
                                        key={machine.id}
                                        machine={machine}
                                        onCode={() => { if (machine.status !== 'active' || confirmed('newCodeConfirm', machine)) void makeCode(machine.name); }}
                                        onRevoke={() => { if (confirmed('revokeConfirm', machine)) void act(api.post<{ ok: boolean }>(`/api/machines/${machine.id}/revoke`)); }}
                                        onDelete={() => { if (confirmed('deleteConfirm', machine)) void act(api.delete<{ ok: boolean }>(`/api/machines/${machine.id}`)); }}
                                    />
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            </SettingsCard>

            {overview?.certificate && (
                <SettingsCard icon={Plus} color="bg-emerald-500/15 text-emerald-400" title={t('machines.admin.add')}>
                    <SettingBlock label={t('machines.admin.name')} help={t('machines.admin.addHelp')}>
                        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void makeCode(name.trim()); }}>
                            <input className={FIELD_CLASS} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={t('machines.admin.namePlaceholder')} aria-label={t('machines.admin.name')} />
                            <button type="submit" disabled={!name.trim()} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm text-white disabled:opacity-40">{t('machines.admin.create')}</button>
                        </form>
                    </SettingBlock>
                    {made && (
                        <>
                            <SettingBlock label={t('machines.admin.codeFor', { name: made.name })} help={t('machines.admin.codeHelp')}><CopyBlock text={made.code} /></SettingBlock>
                            <SettingBlock label={t('machines.admin.address')} help={t('machines.admin.addressHelp')}>
                                <input className={FIELD_CLASS} value={address} onChange={(e) => setAddress(e.target.value.trim())} aria-label={t('machines.admin.address')} />
                            </SettingBlock>
                            <SettingBlock label={t('machines.admin.command')}><CopyBlock text={installCommand(address, overview.certificate, overview.installerSha256)} /></SettingBlock>
                        </>
                    )}
                </SettingsCard>
            )}
        </div>
    );
};
