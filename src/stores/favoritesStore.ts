/**
 * Favorite log files (per user, stored server-side via /api/favorites)
 */

import { create } from 'zustand';
import { api } from '../api/client';
import { logKey } from '../utils/logPath';
import { useNotificationStore } from './notificationStore';

export interface LogFavorite {
    id: number;
    pluginId: string;
    filePath: string;
    logType: string;
    createdAt: number;
}

interface FavoritesResult {
    ok?: boolean;
    error?: string;
    favorites?: LogFavorite[];
}

interface FavoritesState {
    favorites: LogFavorite[];
    loaded: boolean;
    load: () => Promise<void>;
    isFavorite: (pluginId: string, filePath: string) => boolean;
    toggle: (pluginId: string, filePath: string, logType: string) => Promise<void>;
    reset: () => void;
}

/** A favorite is a log, not one of its days (those made before v0.23.5 have a day) */
export const findFavorite = (favorites: LogFavorite[], pluginId: string, filePath: string): LogFavorite | undefined =>
    favorites.find(f => f.pluginId === pluginId && logKey(f.filePath) === logKey(filePath));

// Shared by every star mounted at once (dashboard grid): one request, not one per star
let inFlight: Promise<void> | null = null;

export const useFavoritesStore = create<FavoritesState>((set, get) => ({
    favorites: [],
    loaded: false,

    load: () => {
        inFlight ??= api.get<FavoritesResult>('/api/favorites')
            .then(res => {
                if (res.success && res.result?.favorites) {
                    set({ favorites: res.result.favorites, loaded: true });
                }
            })
            .finally(() => { inFlight = null; });
        return inFlight;
    },

    isFavorite: (pluginId, filePath) =>
        findFavorite(get().favorites, pluginId, filePath) !== undefined,

    toggle: async (pluginId, filePath, logType) => {
        const kept = findFavorite(get().favorites, pluginId, filePath);
        const res = kept
            ? await api.delete<FavoritesResult>(
                `/api/favorites?pluginId=${encodeURIComponent(pluginId)}&filePath=${encodeURIComponent(kept.filePath)}`)
            : await api.post<FavoritesResult>('/api/favorites', { pluginId, filePath: logKey(filePath), logType });
        if (res.success && res.result?.ok && res.result.favorites) {
            set({ favorites: res.result.favorites, loaded: true });
        } else if (res.result?.error) {
            useNotificationStore.getState().addAction(res.result.error, false);
        }
    },

    reset: () => set({ favorites: [], loaded: false }),
}));
