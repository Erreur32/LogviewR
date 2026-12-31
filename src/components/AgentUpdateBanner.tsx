/**
 * Big warning (administrators): agents older than this LogviewR, with a button to update each one.
 * The agent then installs the latest signed release by itself. One older than 0.25.4 cannot: its
 * window gives the command to run a last time.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ArrowUpCircle, Loader2, TriangleAlert } from 'lucide-react';
import { api } from '../api/client';
import { APP_VERSION } from '../constants/version';
import { useNotificationStore } from '../stores/notificationStore';
import { agentUpdate } from '../utils/agentState';
import type { MachineDetails, Overview } from './MachineDialog';

const REFRESH_MS = 15_000;
const BUTTON = 'flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-sm font-semibold text-black disabled:opacity-50';

interface AgentUpdateBannerProps {
    machines: MachineDetails[];
    /** Reads the list again */
    onAsked: () => Promise<void>;
    /** Shows the command of a machine whose agent cannot update by itself */
    onOpen: (machineId: string) => void;
}

export const AgentUpdateBanner: React.FC<AgentUpdateBannerProps> = ({ machines, onAsked, onOpen }) => {
    const { t } = useTranslation();
    const addAction = useNotificationStore((s) => s.addAction);
    const [busyId, setBusyId] = useState<string | null>(null);
    const outdated = machines
        .map((machine) => ({ machine, update: agentUpdate(machine, APP_VERSION) }))
        .filter(({ update }) => update !== 'none');
    if (outdated.length === 0) return null;

    const ask = async (id: string) => {
        setBusyId(id);
        const res = await api.post<{ ok: boolean }>(`/api/machines/${id}/update`).catch(() => null);
        if (!res?.result?.ok) addAction(t('machines.admin.failed'), false);
        await onAsked();
        setBusyId(null);
    };

    return (
        <div role="alert" className="mb-5 rounded-xl border-2 border-amber-500/60 bg-amber-500/10 p-5">
            <p className="flex items-center gap-2 text-lg font-bold text-amber-300"><TriangleAlert size={22} aria-hidden />{t('machines.update.title', { count: outdated.length })}</p>
            <p className="mt-1 text-sm text-gray-300">{t('machines.update.help')}</p>
            <ul className="mt-3 space-y-2">
                {outdated.map(({ machine, update }) => (
                    <li key={machine.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border lv-border lv-inset px-3 py-2">
                        <span className="font-semibold text-gray-100">{machine.name}</span>
                        <span className="text-sm text-gray-400 tabular-nums">{machine.agentVersion ? `v${machine.agentVersion}` : t('machines.admin.versionOld')} → v{APP_VERSION}</span>
                        <span className="flex-1 min-w-[12rem] text-sm text-gray-400">{update !== 'ready' && t(`machines.update.${update}`)}</span>
                        {update === 'asked' && <Loader2 size={18} className="animate-spin text-amber-300" aria-hidden />}
                        {update === 'byHand' && <button type="button" onClick={() => onOpen(machine.id)} className={BUTTON}>{t('machines.update.showCommand')}</button>}
                        {(update === 'ready' || update === 'failed') && (
                            <button type="button" onClick={() => void ask(machine.id)} disabled={busyId !== null} className={BUTTON}><ArrowUpCircle size={16} aria-hidden />{t('machines.update.button')}</button>
                        )}
                    </li>
                ))}
            </ul>
        </div>
    );
};

/** Same warning on the dashboard, which reads the machines for it. */
export const DashboardAgentUpdateBanner: React.FC = () => {
    const navigate = useNavigate();
    const [machines, setMachines] = useState<MachineDetails[]>([]);
    const load = useCallback(async () => {
        const res = await api.get<Overview>('/api/machines').catch(() => null);
        if (res?.success && res.result?.machines) setMachines(res.result.machines);
    }, []);
    // Read again only while an update is on its way
    const isAsked = machines.some((machine) => agentUpdate(machine, APP_VERSION) === 'asked');
    useEffect(() => {
        void load();
        if (!isAsked) return;
        const timer = setInterval(() => void load(), REFRESH_MS);
        return () => clearInterval(timer);
    }, [load, isAsked]);
    return <AgentUpdateBanner machines={machines} onAsked={load} onOpen={() => navigate('/settings/machines')} />;
};
