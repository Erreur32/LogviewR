/**
 * Choice of the machine whose logs are shown. Nothing is displayed while no other machine sends logs.
 */

import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Server } from 'lucide-react';
import { ALL_MACHINES, keepMachineChoice, LOCAL_MACHINE_ID, useMachinesStore } from '../../stores/machinesStore';

interface MachineSelectProps {
    value: string;
    onChange: (machineId: string) => void;
    className?: string;
    /** Offers every machine at once; the choice is then the page's own, not kept for the others */
    allowAll?: boolean;
}

export const MachineSelect: React.FC<MachineSelectProps> = ({ value, onChange, className, allowAll = false }) => {
    const { t } = useTranslation();
    const machines = useMachinesStore((s) => s.machines);
    const load = useMachinesStore((s) => s.load);
    const localName = useMachinesStore((s) => s.localName);
    useEffect(() => { void load(); }, [load]);

    // The machine chosen last time may have been deleted since
    const isGone = localName !== '' && value !== LOCAL_MACHINE_ID && value !== ALL_MACHINES && !machines.some((m) => m.id === value);
    useEffect(() => {
        if (!isGone) return;
        if (!allowAll) keepMachineChoice(LOCAL_MACHINE_ID);
        onChange(allowAll ? ALL_MACHINES : LOCAL_MACHINE_ID);
    }, [isGone, allowAll, onChange]);

    if (machines.length === 0) return null;
    return (
        <label className="flex items-center gap-2" title={t('machines.selectHelp')}>
            <Server size={16} className="text-cyan-400 flex-shrink-0" aria-hidden />
            <select
                value={value}
                onChange={(e) => {
                    if (!allowAll) keepMachineChoice(e.target.value);
                    onChange(e.target.value);
                }}
                aria-label={t('machines.select')}
                className={className}
            >
                {allowAll && <option value={ALL_MACHINES}>{t('machines.all')}</option>}
                <option value={LOCAL_MACHINE_ID}>{localName || t('machines.local')}</option>
                {machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
        </label>
    );
};
