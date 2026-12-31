/** Domains of the NPM proxy hosts of a machine, by proxy host id. A machine can have several NPM: the log tells which one. */

import { api } from '../api/client';
import { LOCAL_MACHINE_ID, machineIdOf } from '../stores/machinesStore';

export interface NpmDomainMap {
    /** Proxy host id -> primary domain */
    map: Record<string, string>;
    /** Proxy host id -> every domain */
    names: Record<string, string[]>;
}

/** Directory of an NPM log, empty for a log of another machine or plugin */
export const npmLogDir = (pluginId: string | undefined, filePath: string | undefined): string =>
    pluginId === 'npm' && filePath && machineIdOf(filePath) === LOCAL_MACHINE_ID ? filePath.slice(0, filePath.lastIndexOf('/')) : '';

export async function fetchNpmDomainMap(machineId: string, logDir = ''): Promise<NpmDomainMap> {
    const query = machineId === LOCAL_MACHINE_ID
        ? (logDir && `?dir=${encodeURIComponent(logDir)}`)
        : `?machine=${encodeURIComponent(machineId)}`;
    const res = await api.get<Partial<NpmDomainMap>>(`/api/plugins/npm/domain-map${query}`);
    return { map: res.result?.map ?? {}, names: res.result?.names ?? {} };
}
