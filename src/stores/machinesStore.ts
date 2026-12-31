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

/** Web server of the local machine: its name (empty for a first one without a name) and its logs folder */
export interface LocalServer {
    name: string;
    path: string;
}

/** Servers of the plugins that have several on the local machine, by plugin id, the main one first */
export type LocalServers = Record<string, LocalServer[]>;

/** Where the logs of a service are: a machine, or one of the servers of the local machine */
export interface LogPlace {
    id: string;
    name: string;
    machineId: string;
    serverPath?: string;
}

const serversOf = (servers: LocalServers, pluginId: string): LocalServer[] => (Object.hasOwn(servers, pluginId) ? servers[pluginId] : []);

/** The server chosen when it still exists, else the main one; undefined when there is only one */
export function currentServerPath(servers: LocalServers, pluginId: string, chosen: string | undefined): string | undefined {
    const list = serversOf(servers, pluginId);
    return (list.find((server) => server.path === chosen) ?? list[0])?.path;
}

/** Places known to have this service, machines in the order given. Every server set for the local machine counts. */
export function placesWith(services: MachineServices, servers: LocalServers, machines: Machine[], pluginId: string): LogPlace[] {
    return machines.flatMap(({ id, name }): LogPlace[] => {
        const local = id === LOCAL_MACHINE_ID ? serversOf(servers, pluginId) : [];
        if (local.length > 0) return local.map((server) => ({ id: `${id}:${server.path}`, name: server.name || name, machineId: id, serverPath: server.path }));
        return machinesWith(services, [{ id, name }], pluginId).map(() => ({ id, name, machineId: id }));
    });
}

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

const SERVERS_KEY = 'logviewr_servers';

function keptServers(): Record<string, string> {
    try {
        const kept: unknown = JSON.parse(localStorage.getItem(SERVERS_KEY) ?? '{}');
        return kept && typeof kept === 'object' ? kept as Record<string, string> : {};
    } catch {
        return {};
    }
}

interface MachinesState {
    machines: Machine[];
    /** Name of the machine LogviewR runs on, empty until the list is read */
    localName: string;
    load: () => Promise<void>;
    services: MachineServices;
    /** Reads the services again (the server keeps them for a minute); the last ones known on failure */
    loadServices: () => Promise<MachineServices>;
    servers: LocalServers;
    /** Last server chosen for each plugin (its logs folder), kept by the browser */
    chosenServers: Record<string, string>;
    chooseServer: (pluginId: string, serverPath: string) => void;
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
    servers: {},
    chosenServers: keptServers(),
    chooseServer: (pluginId, serverPath) => {
        const chosenServers = { ...get().chosenServers, [pluginId]: serverPath };
        set({ chosenServers });
        try {
            localStorage.setItem(SERVERS_KEY, JSON.stringify(chosenServers));
        } catch { /* private browsing: not kept */ }
    },
    loadServices: async () => {
        try {
            const res = await api.get<{ services?: Record<string, string[]>; servers?: LocalServers }>('/api/log-viewer/machines/services');
            if (res.success && res.result?.services) set({ services: res.result.services, servers: res.result.servers ?? {} });
        } catch { /* nothing is hidden */ }
        return get().services;
    },
}));
