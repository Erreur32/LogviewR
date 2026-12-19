/** Domains of the NPM proxy hosts of a machine, by proxy host id. */

import { api } from '../api/client';
import { LOCAL_MACHINE_ID } from '../stores/machinesStore';

export interface NpmDomainMap {
    /** Proxy host id -> primary domain */
    map: Record<string, string>;
    /** Proxy host id -> every domain */
    names: Record<string, string[]>;
}

export async function fetchNpmDomainMap(machineId: string): Promise<NpmDomainMap> {
    const query = machineId === LOCAL_MACHINE_ID ? '' : `?machine=${encodeURIComponent(machineId)}`;
    const res = await api.get<Partial<NpmDomainMap>>(`/api/plugins/npm/domain-map${query}`);
    return { map: res.result?.map ?? {}, names: res.result?.names ?? {} };
}
