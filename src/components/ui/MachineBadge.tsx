/**
 * Name of the machine of a log, next to its file name. Nothing while no other machine sends logs.
 */

import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Server } from 'lucide-react';
import { LOCAL_MACHINE_ID, machineIdOf, useMachinesStore } from '../../stores/machinesStore';

export const MachineBadge: React.FC<{ filePath: string }> = ({ filePath }) => {
    const { t } = useTranslation();
    const id = machineIdOf(filePath);
    const isLocal = id === LOCAL_MACHINE_ID;
    const name = useMachinesStore((s) => isLocal ? s.localName || t('machines.local') : s.machines.find((m) => m.id === id)?.name);
    const isAlone = useMachinesStore((s) => s.machines.length === 0);
    const isLoaded = useMachinesStore((s) => s.localName !== '');
    const load = useMachinesStore((s) => s.load);
    useEffect(() => { if (!isLoaded) void load(); }, [isLoaded, load]);

    if (isLocal && isAlone) return null;
    return (
        <span
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-cyan-500/30 bg-cyan-500/10 text-cyan-300 text-xs font-normal flex-shrink-0"
            title={t('machines.badgeHelp')}
        >
            <Server size={10} aria-hidden />
            {name ?? t('machines.unknown')}
        </span>
    );
};
