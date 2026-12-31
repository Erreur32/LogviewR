/**
 * Administration > Machines: those that send their logs. Adding and changing one: MachineDialog.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, Server } from 'lucide-react';
import { api } from '../api/client';
import { useMachinesStore } from '../stores/machinesStore';
import { AgentUpdateBanner } from './AgentUpdateBanner';
import { MachineDialog, type MachineDetails, type Overview } from './MachineDialog';
import { APP_VERSION } from '../constants/version';
import { agentState, isAgentOutdated, type AgentState } from '../utils/agentState';
import { SettingBlock, SettingsCard } from './settings/SettingsUi';
import { CopyBlock } from './ui/CopyBlock';

const START_RECEIVER = 'docker compose --profile agents up -d';
const REFRESH_MS = 15_000;
const REFRESH_OPEN_MS = 4_000;

const STATUS_CLASS: Record<AgentState, string> = {
    online: 'bg-emerald-500/15 text-emerald-300',
    silent: 'bg-red-500/15 text-red-300',
    neverSeen: 'bg-amber-500/15 text-amber-300',
    waiting: 'bg-amber-500/15 text-amber-300',
    revoked: 'bg-red-500/15 text-red-300'
};

const MachineRow: React.FC<{ machine: MachineDetails; onEdit: () => void }> = ({ machine, onEdit }) => {
    const { t, i18n } = useTranslation();
    const { name, lastSeenAt, logs, bytes, agentVersion } = machine;
    const state = agentState(machine);
    const unknownVersion = t(lastSeenAt ? 'machines.admin.versionOld' : 'machines.admin.versionNone');
    return (
        <tr className="border-t lv-border">
            <td className="py-2 pr-4 text-gray-100">{name}</td>
            <td className="py-2 pr-4"><span className={`px-2 py-0.5 rounded text-xs ${STATUS_CLASS[state]}`} title={t(`machines.admin.states.${state}Help`)}>{t(`machines.admin.states.${state}`)}</span></td>
            <td className="py-2 pr-4 text-gray-400 whitespace-nowrap">
                {agentVersion ? `v${agentVersion}` : unknownVersion}
                {machine.status === 'active' && isAgentOutdated(machine, APP_VERSION) && (
                    <button type="button" onClick={onEdit} title={t('machines.admin.outdatedHelp', { version: APP_VERSION })} className="ml-2 px-2 py-0.5 rounded text-xs bg-amber-500/15 text-amber-300 hover:bg-amber-500/25">{t('machines.admin.outdated')}</button>
                )}
            </td>
            <td className="py-2 pr-4 text-gray-400">{lastSeenAt ? new Date(lastSeenAt * 1000).toLocaleString(i18n.language) : t('machines.admin.never')}</td>
            <td className="py-2 pr-4 text-gray-400 tabular-nums">{(bytes / 1024 / 1024).toLocaleString(i18n.language, { maximumFractionDigits: 1 })} MB, {t('machines.admin.logs', { count: logs })}</td>
            <td className="py-2">
                <button type="button" onClick={onEdit} aria-label={t('machines.admin.edit', { name })} className="ml-auto flex items-center gap-1.5 px-2.5 py-1 rounded-lg border lv-border text-xs text-gray-200 hover:bg-theme-tertiary"><Pencil size={13} />{t('machines.admin.editButton')}</button>
            </td>
        </tr>
    );
};

export const MachinesSection: React.FC = () => {
    const { t } = useTranslation();
    const reloadSelectors = useMachinesStore((s) => s.load);
    const [overview, setOverview] = useState<Overview | null>(null);
    const [failed, setFailed] = useState(false);
    /** Id of the machine open in the window, 'new' for one to add */
    const [open, setOpen] = useState<string | null>(null);

    const load = useCallback(async () => {
        const res = await api.get<Overview>('/api/machines').catch(() => null);
        if (res?.success && res.result) setOverview(res.result);
        setFailed(!res?.success);
    }, []);

    useEffect(() => {
        void load();
        // Quicker while the window is open: it tells when the agent has used its code
        const timer = setInterval(() => void load(), open ? REFRESH_OPEN_MS : REFRESH_MS);
        return () => clearInterval(timer);
    }, [load, open]);

    const close = useCallback(() => setOpen(null), []);
    const changed = async (id?: string) => {
        await Promise.all([load(), reloadSelectors()]);
        if (id) setOpen(id);
    };

    const machines = overview?.machines ?? [];
    const started = !!overview?.certificate;
    const edited = machines.find((machine) => machine.id === open);
    const addButton = (
        <button type="button" onClick={() => setOpen('new')} disabled={!started} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm text-white disabled:opacity-40"><Plus size={14} />{t('machines.admin.add')}</button>
    );
    return (
        <div className="space-y-6">
            {failed && <p role="alert" className="text-sm text-red-400">{t('machines.admin.loadFailed')}</p>}
            <AgentUpdateBanner machines={machines} onAsked={load} onOpen={setOpen} />
            <SettingsCard icon={Server} color="bg-cyan-500/15 text-cyan-400" title={t('machines.admin.title')} description={t('machines.admin.description')} actions={addButton}>
                {overview && !started && (
                    <SettingBlock label={t('machines.admin.notStarted')} help={t('machines.admin.notStartedHelp')}><CopyBlock text={START_RECEIVER} /></SettingBlock>
                )}
                <div className="py-3.5 overflow-x-auto">
                    {overview && machines.length === 0 && <p className="text-sm text-gray-500">{t('machines.admin.none')}</p>}
                    {machines.length > 0 && (
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="text-left text-xs text-gray-500">
                                    {['name', 'status', 'version', 'lastSeen', 'volume'].map((key) => <th key={key} className="pb-2 pr-4 font-medium">{t(`machines.admin.${key}`)}</th>)}
                                    <th aria-hidden />
                                </tr>
                            </thead>
                            <tbody>
                                {machines.map((machine) => <MachineRow key={machine.id} machine={machine} onEdit={() => setOpen(machine.id)} />)}
                            </tbody>
                        </table>
                    )}
                </div>
            </SettingsCard>
            {overview && open && (open === 'new' || edited) && <MachineDialog machine={edited} overview={overview} onClose={close} onChanged={changed} />}
        </div>
    );
};
