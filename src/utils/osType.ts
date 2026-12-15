/**
 * OS type of the log host (GET /api/log-viewer/os-type). It never changes while the server
 * runs, but 8 components asked for it on each page load: the first answer is shared.
 */
import { api } from '../api/client';

type OsTypeResponse = Awaited<ReturnType<typeof api.get<{ type: string; version?: string }>>>;

let pending: Promise<OsTypeResponse> | null = null;

export function fetchOsType(): Promise<OsTypeResponse> {
    if (!pending) {
        pending = api.get<{ type: string; version?: string }>('/api/log-viewer/os-type').then((res) => {
            if (!res.success) pending = null; // retry next time
            return res;
        }, (err) => {
            pending = null;
            throw err;
        });
    }
    return pending;
}
