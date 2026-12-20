/**
 * Asks the server whether LogviewR can open the given log files and folders
 * (POST /api/plugins/path-status), again whenever the list changes. Admin screens only.
 */
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { LogAccessStatus } from '../utils/logAccess';

export interface PathAccess {
    files: Record<string, LogAccessStatus>;
    dirs: Record<string, LogAccessStatus>;
}

const EMPTY: PathAccess = { files: {}, dirs: {} };

export function usePathAccess(pluginId: string, files: string[], dirs: string[], enabled = true): PathAccess {
    const [status, setStatus] = useState<PathAccess>(EMPTY);
    const key = JSON.stringify([files, dirs, pluginId]);

    useEffect(() => {
        const [f, d, id] = JSON.parse(key) as [string[], string[], string];
        const wanted = { files: f.filter(p => p.startsWith('/')), dirs: d.filter(p => p.startsWith('/')), pluginId: id };
        if (!enabled || (wanted.files.length === 0 && wanted.dirs.length === 0)) {
            setStatus(EMPTY);
            return;
        }
        let cancelled = false;
        // Short delay: the path field changes on every key stroke
        const timer = setTimeout(() => {
            api.post<PathAccess>('/api/plugins/path-status', wanted)
                .then(res => { if (!cancelled && res.success && res.result) setStatus(res.result); })
                .catch(() => { /* no warning rather than a wrong one */ });
        }, 600);
        return () => { cancelled = true; clearTimeout(timer); };
    }, [key, enabled]);

    return status;
}
