/**
 * Quick Access Card (Dashboard)
 *
 * Two tabs: the user's favorite log files (server-side, per user) and the
 * recently opened files (history, localStorage). Each recent file can be
 * starred from here. Clicking an entry opens it in the log viewer.
 */

import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { History, FileText, ChevronDown, ChevronUp, Star } from 'lucide-react';
import { LOGFILE_HISTORY_KEY, type LogFileHistoryEntry } from '../modals/LogFileHistoryModal';
import { getPluginIcon, getPluginName } from '../../utils/pluginIcons';
import { useFavoritesStore } from '../../stores/favoritesStore';
import { FavoriteStar } from '../log-viewer/FavoriteStar';

const MAX_ENTRIES = 10;

type QuickTab = 'favorites' | 'recent';

interface LogHistoryCardProps {
    onOpenLog: (entry: Pick<LogFileHistoryEntry, 'pluginId' | 'filePath'>) => void;
    osType?: string;
    defaultExpanded?: boolean;
}

/** One row of either tab: what the card needs to show and open a file. */
interface QuickEntry {
    pluginId: string;
    filePath: string;
    logType: string;
    subtitle: string;
    viewCount?: number;
}

function loadHistoryFromStorage(): LogFileHistoryEntry[] {
    try {
        const raw = localStorage.getItem(LOGFILE_HISTORY_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as LogFileHistoryEntry[];
        return Array.isArray(parsed) ? parsed.slice(0, MAX_ENTRIES) : [];
    } catch {
        return [];
    }
}

const formatDate = (ts: number) => new Date(ts).toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
});

const displayName = (path: string) => path.split('/').pop() || path;

export const LogHistoryCard: React.FC<LogHistoryCardProps> = ({ onOpenLog, osType, defaultExpanded = false }) => {
    const { t } = useTranslation();
    const [history, setHistory] = useState<LogFileHistoryEntry[]>(loadHistoryFromStorage);
    const [isExpanded, setIsExpanded] = useState(defaultExpanded);
    const [tab, setTab] = useState<QuickTab | null>(null);
    const favorites = useFavoritesStore(s => s.favorites);
    const loadFavorites = useFavoritesStore(s => s.load);

    // Re-read when component mounts (e.g. user navigates back to dashboard)
    useEffect(() => {
        setHistory(loadHistoryFromStorage());
        void loadFavorites();
    }, [loadFavorites]);

    // Favorites first when there are some, until the user picks a tab
    const activeTab: QuickTab = tab ?? (favorites.length > 0 ? 'favorites' : 'recent');

    const entries: QuickEntry[] = activeTab === 'favorites'
        ? favorites.map(f => ({
            pluginId: f.pluginId,
            filePath: f.filePath,
            logType: f.logType,
            subtitle: getPluginName(f.pluginId),
        }))
        : history.map(h => ({
            pluginId: h.pluginId,
            filePath: h.filePath,
            logType: h.logType,
            subtitle: `${h.pluginName || h.pluginId} · ${formatDate(h.requestedAt)}`,
            viewCount: h.viewCount ?? 1,
        }));

    const tabButton = (id: QuickTab, icon: React.ReactNode, label: string, count: number) => (
        <button
            type="button"
            onClick={() => setTab(id)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg transition-colors ${
                activeTab === id ? 'bg-amber-500/20 text-amber-300' : 'text-gray-400 hover:bg-theme-secondary'
            }`}
        >
            {icon}
            {label}
            <span className="text-xs opacity-70">{count}</span>
        </button>
    );

    const emptyText = activeTab === 'favorites'
        ? [t('favorites.empty'), t('favorites.emptyHint')]
        : [t('dashboard.noFilesInHistory'), t('dashboard.filesWillAppearHere')];

    return (
        <div className="bg-theme-tertiary rounded-xl border border-theme-border overflow-hidden">
            <button
                type="button"
                onClick={() => setIsExpanded(prev => !prev)}
                className="w-full flex items-center justify-between p-4 hover:bg-theme-secondary transition-colors"
            >
                <div className="flex items-center gap-3">
                    <div className="p-2 bg-amber-500/20 rounded-lg">
                        <Star size={22} className="text-amber-400" />
                    </div>
                    <div className="text-left">
                        <h3 className="font-semibold text-theme-primary">{t('dashboard.quickAccessTitle')}</h3>
                        <p className="text-xs text-gray-500">{t('dashboard.quickAccessSubtitle')}</p>
                    </div>
                </div>
                {isExpanded ? (
                    <ChevronUp size={18} className="text-gray-400" />
                ) : (
                    <ChevronDown size={18} className="text-gray-400" />
                )}
            </button>

            {isExpanded && (
                <div className="px-4 pb-4 min-h-0">
                    <div className="flex gap-2 mb-3">
                        {tabButton('favorites', <Star size={14} />, t('favorites.tab'), favorites.length)}
                        {tabButton('recent', <History size={14} />, t('favorites.recentTab'), history.length)}
                    </div>
                    {entries.length === 0 ? (
                        <div className="text-center py-8 text-gray-500">
                            <FileText size={40} className="mx-auto mb-3 text-gray-600" />
                            <p className="text-sm">{emptyText[0]}</p>
                            <p className="text-xs mt-1">{emptyText[1]}</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                            {entries.map((entry, index) => (
                                <div
                                    key={`${entry.pluginId}-${entry.filePath}-${index}`}
                                    className="flex items-center gap-2 px-3 py-2.5 bg-theme-secondary hover:bg-theme-primary border border-theme-border rounded-lg transition-colors"
                                >
                                    <button
                                        type="button"
                                        onClick={() => onOpenLog(entry)}
                                        className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
                                    >
                                        <img
                                            src={getPluginIcon(entry.pluginId, entry.pluginId === 'host-system' ? osType : undefined)}
                                            alt=""
                                            className="w-5 h-5 flex-shrink-0 opacity-80"
                                        />
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium text-theme-primary truncate flex items-center gap-2" title={entry.filePath}>
                                                <span className="truncate">{displayName(entry.filePath)}</span>
                                                {entry.viewCount !== undefined && (
                                                    <span className="flex-shrink-0 text-xs font-normal text-amber-400/90 bg-amber-500/10 px-1.5 py-0.5 rounded" title={t('favorites.viewCount')}>
                                                        ×{entry.viewCount}
                                                    </span>
                                                )}
                                            </p>
                                            <p className="text-xs text-gray-500 truncate">{entry.subtitle}</p>
                                        </div>
                                    </button>
                                    <FavoriteStar pluginId={entry.pluginId} filePath={entry.filePath} logType={entry.logType} size={16} />
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
