/**
 * One-line warning (administrators): agents older than this LogviewR, with a button to update each
 * one. The agent then installs the latest signed release by itself. One older than 0.25.4 cannot: its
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
const BUTTON = 'inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-500/50 text-xs font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-50';

interface AgentUpdateBannerProps {
    machines: MachineDetails[];
    /** Reads the list again */
    onAsked: () => Promise<void>;
    /** Shows the command of a machine whose agent cannot update by itself */
    onOpen: (machineId: string) => void;
    /** Full width, right under the header */
    isStrip?: boolean;
}

export const AgentUpdateBanner: React.FC<AgentUpdateBannerProps> = ({ machines, onAsked, onOpen, isStrip = false }) => {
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
        <div
            role="status"
            data-under-header={isStrip || undefined}
            title={t('machines.update.help')}
            className={`flex flex-wrap items-center gap-x-4 gap-y-1 border-amber-500/40 bg-amber-500/10 px-4 py-1.5 text-[.82rem] text-gray-300 ${isStrip ? 'border-b' : 'border rounded-lg'}`}
        >
            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-400"><TriangleAlert size={14} aria-hidden />{t('machines.update.title', { count: outdated.length })}</span>
            {outdated.map(({ machine, update }) => (
                <span key={machine.id} title={update === 'ready' ? undefined : t(`machines.update.${update}`)} className="inline-flex items-center gap-2">
                    <span className="text-gray-100">{machine.name}</span>
                    <span className="font-mono text-xs text-gray-400">{machine.agentVersion ? `v${machine.agentVersion}` : t('machines.admin.versionOld')} → v{APP_VERSION}</span>
                    {update === 'asked' && <span className="inline-flex items-center gap-1 text-xs text-amber-300"><Loader2 size={12} className="animate-spin" aria-hidden />{t('machines.update.inProgress')}</span>}
                    {update === 'byHand' && <button type="button" onClick={() => onOpen(machine.id)} className={BUTTON}>{t('machines.update.showCommand')}</button>}
                    {(update === 'ready' || update === 'failed') && (
                        <button type="button" onClick={() => void ask(machine.id)} disabled={busyId !== null} className={BUTTON}><ArrowUpCircle size={12} aria-hidden />{t(update === 'failed' ? 'machines.update.retry' : 'machines.update.button')}</button>
                    )}
                </span>
            ))}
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
    return <AgentUpdateBanner isStrip machines={machines} onAsked={load} onOpen={() => navigate('/settings/machines')} />;
};
