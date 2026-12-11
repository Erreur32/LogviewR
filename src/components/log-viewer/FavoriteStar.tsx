/**
 * Star toggle: adds or removes a log file from the user's favorites.
 */

import React, { useEffect } from 'react';
import { Star } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useFavoritesStore } from '../../stores/favoritesStore';

interface FavoriteStarProps {
    pluginId: string;
    filePath: string;
    logType: string;
    size?: number;
}

export const FavoriteStar: React.FC<FavoriteStarProps> = ({ pluginId, filePath, logType, size = 14 }) => {
    const { t } = useTranslation();
    const loaded = useFavoritesStore(s => s.loaded);
    const load = useFavoritesStore(s => s.load);
    const toggle = useFavoritesStore(s => s.toggle);
    const active = useFavoritesStore(s => s.favorites.some(f => f.pluginId === pluginId && f.filePath === filePath));

    useEffect(() => {
        if (!loaded) void load();
    }, [loaded, load]);

    const label = active ? t('favorites.remove') : t('favorites.add');
    return (
        <button
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={active}
            onClick={(e) => {
                // Inside clickable cards: starring must not open the file
                e.stopPropagation();
                void toggle(pluginId, filePath, logType);
            }}
            className="p-0.5 rounded hover:bg-white/10 transition-colors flex-shrink-0"
        >
            <Star
                size={size}
                className={active ? 'text-amber-400 fill-amber-400' : 'text-gray-500 hover:text-amber-300'}
            />
        </button>
    );
};
