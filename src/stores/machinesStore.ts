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

/** Machine of a log, from its path: /@remote/<machine>/... for a log sent by another one. */
export function machineIdOf(filePath: string | undefined): string {
    return /^\/@remote\/([^/]+)\//.exec(filePath ?? '')?.[1] ?? LOCAL_MACHINE_ID;
}

interface MachinesState {
    machines: Machine[];
    load: () => Promise<void>;
}

// Shared by every badge and selector mounted at once: one request
let inFlight: Promise<void> | null = null;

export const useMachinesStore = create<MachinesState>((set) => ({
    machines: [],
    load: () => {
        inFlight ??= api.get<{ machines: Machine[] }>('/api/log-viewer/machines')
            .then((res) => {
                if (res.success && res.result?.machines) set({ machines: res.result.machines });
            })
            .finally(() => { inFlight = null; });
        return inFlight;
    },
}));
