/**
 * Machines that send their logs to LogviewR (empty when there is none)
 */

import { create } from 'zustand';
import { api } from '../api/client';

export interface Machine {
    id: string;
    name: string;
}

/** The machine LogviewR runs on (same value as LOCAL_MACHINE_ID on the server) */
export const LOCAL_MACHINE_ID = 'local';
/** Every machine at once (dashboard) */
export const ALL_MACHINES = 'all';

/** Machine of a log, from its path: /@remote/<machine>/... for a log sent by another one. */
export function machineIdOf(filePath: string | undefined): string {
    return /^\/@remote\/([^/]+)\//.exec(filePath ?? '')?.[1] ?? LOCAL_MACHINE_ID;
}

/** True when a log belongs to the machine chosen, or when every machine is */
export const isOnMachine = (filePath: string, machineId: string): boolean => machineId === ALL_MACHINES || machineIdOf(filePath) === machineId;

/** Log plugins with recent logs, by machine id; null until read */
export type MachineServices = Record<string, string[]> | null;

/** False when the machine is known not to have this service. A machine with none at all (agent stopped) hides nothing. */
export function hasService(services: MachineServices, machineId: string | undefined, pluginId: string): boolean {
    // The id may come from a link: only the machines listed count
    const here = machineId && services && Object.hasOwn(services, machineId) ? services[machineId] : [];
    return here.length === 0 || here.includes(pluginId);
}

/** Machines known to have this service, in the order given */
export const machinesWith = (services: MachineServices, machines: Machine[], pluginId: string): Machine[] =>
    machines.filter(({ id }) => services && Object.hasOwn(services, id) && services[id].includes(pluginId));

/**
 * What to open when the machine does not have the service: the machine is kept when it was just
 * chosen, otherwise the service is, on a machine that has it.
 */
export function viewToOpen(services: MachineServices, machineId: string, pluginId: string, keepMachine: boolean): { machineId: string; pluginId: string } {
    if (!services || hasService(services, machineId, pluginId)) return { machineId, pluginId };
    const other = keepMachine ? undefined : Object.keys(services).find((id) => services[id].includes(pluginId));
    return other ? { machineId: other, pluginId } : { machineId, pluginId: services[machineId][0] };
}

const CHOICE_KEY = 'logviewr_machine';
const MACHINE_ID_RE = /^[a-f0-9]{16}$/;

/** Last machine chosen in a selector, kept by the browser: the pages open on it */
export function chosenMachineId(): string {
    try {
        const id = localStorage.getItem(CHOICE_KEY) ?? '';
        return MACHINE_ID_RE.test(id) ? id : LOCAL_MACHINE_ID;
    } catch {
        return LOCAL_MACHINE_ID;
    }
}

export function keepMachineChoice(id: string): void {
    try {
        // Only a machine id is ever written; nothing kept means the local machine
        if (MACHINE_ID_RE.test(id)) localStorage.setItem(CHOICE_KEY, id);
        else localStorage.removeItem(CHOICE_KEY);
    } catch { /* private browsing: not kept */ }
}

interface MachinesState {
    machines: Machine[];
    /** Name of the machine LogviewR runs on, empty until the list is read */
    localName: string;
    load: () => Promise<void>;
    services: MachineServices;
    /** Reads the services again (the server keeps them for a minute); the last ones known on failure */
    loadServices: () => Promise<MachineServices>;
}

// Shared by every badge and selector mounted at once: one request
let inFlight: Promise<void> | null = null;

export const useMachinesStore = create<MachinesState>((set, get) => ({
    machines: [],
    localName: '',
    load: () => {
        inFlight ??= api.get<{ machines: Machine[]; localName: string }>('/api/log-viewer/machines')
            .then((res) => {
                if (res.success && res.result?.machines) set({ machines: res.result.machines, localName: res.result.localName });
            })
            .finally(() => { inFlight = null; });
        return inFlight;
    },
    services: null,
    loadServices: async () => {
        try {
            const res = await api.get<{ services?: Record<string, string[]> }>('/api/log-viewer/machines/services');
            if (res.success && res.result?.services) set({ services: res.result.services });
        } catch { /* nothing is hidden */ }
        return get().services;
    },
}));
