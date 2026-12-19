/**
 * Quick Access Card (Dashboard)
 *
 * Two tabs: the user's favorite log files (server-side, per user) and the
 * recently opened files (history, localStorage). Each recent file can be
 * starred from here. Clicking an entry opens it in the log viewer.
 */

import { dateLocale } from '../../utils/dateLocale';
import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { History, FileText, Star } from 'lucide-react';
import { CollapsibleCard, SubTabBar } from '../settings/SettingsUi';
import { LOGFILE_HISTORY_KEY, type LogFileHistoryEntry } from '../modals/LogFileHistoryModal';
import { getPluginIcon, getPluginName } from '../../utils/pluginIcons';
import { useFavoritesStore } from '../../stores/favoritesStore';
import { FavoriteStar } from '../log-viewer/FavoriteStar';
import { isOnMachine } from '../../stores/machinesStore';
import { MachineBadge } from '../ui/MachineBadge';
import { displayPath, logFileName, logKey } from '../../utils/logPath';

const MAX_ENTRIES = 10;

type QuickTab = 'favorites' | 'recent';

interface LogHistoryCardProps {
    /** Machine whose logs are listed, or ALL_MACHINES */
    machineId: string;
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
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

const formatDate = (ts: number) => new Date(ts).toLocaleString(dateLocale(), {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
});

export const LogHistoryCard: React.FC<LogHistoryCardProps> = ({ onOpenLog, machineId, osType, defaultExpanded = false }) => {
    const { t } = useTranslation();
    const [allHistory, setHistory] = useState<LogFileHistoryEntry[]>(loadHistoryFromStorage);
    const [isExpanded, setIsExpanded] = useState(defaultExpanded);
    const [tab, setTab] = useState<QuickTab | null>(null);
    const allFavorites = useFavoritesStore(s => s.favorites);
    const isShown = ({ filePath }: { filePath: string }) => isOnMachine(filePath, machineId);
    const history = allHistory.filter(isShown).slice(0, MAX_ENTRIES);
    const favorites = allFavorites.filter(isShown);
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
            filePath: logKey(f.filePath),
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

    const emptyText = activeTab === 'favorites'
        ? [t('favorites.empty'), t('favorites.emptyHint')]
        : [t('dashboard.noFilesInHistory'), t('dashboard.filesWillAppearHere')];

    return (
        <CollapsibleCard
            icon={Star}
            color="bg-amber-500/15 text-amber-400"
            title={t('dashboard.quickAccessTitle')}
            description={t('dashboard.quickAccessSubtitle')}
            expanded={isExpanded}
            onToggle={() => setIsExpanded(prev => !prev)}
        >
            <div className="py-3.5">
                <SubTabBar<QuickTab>
                    tabs={[
                        { id: 'favorites', label: t('favorites.tab'), icon: Star, count: favorites.length, countClass: 'bg-gray-700 text-gray-200' },
                        { id: 'recent', label: t('favorites.recentTab'), icon: History, count: history.length, countClass: 'bg-gray-700 text-gray-200' },
                    ]}
                    active={activeTab}
                    onChange={setTab}
                    activeClass="bg-amber-500/15 border-amber-500/40 text-amber-300"
                    ariaLabel={t('dashboard.quickAccessTitle')}
                />
            </div>
            <div className="py-3.5">
                {entries.length === 0 ? (
                    <div className="text-center py-6 text-gray-500">
                        <FileText size={32} className="mx-auto mb-3 text-gray-600" />
                        <p className="text-sm">{emptyText[0]}</p>
                        <p className="text-xs mt-1">{emptyText[1]}</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                        {entries.map((entry, index) => (
                            <div
                                key={`${entry.pluginId}-${entry.filePath}-${index}`}
                                className="flex items-center gap-2 px-3 py-2.5 rounded-lg border lv-border lv-inset hover:border-gray-700 hover:bg-white/[0.03] transition-colors"
                            >
                                <button
                                    type="button"
                                    onClick={() => onOpenLog(entry)}
                                    className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
                                >
                                    <img
                                        src={getPluginIcon(entry.pluginId, entry.pluginId === 'host-system' ? osType : undefined)}
                                        alt=""
                                        className="w-4 h-4 flex-shrink-0 opacity-80"
                                    />
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm font-medium text-gray-100 truncate flex items-center gap-2" title={displayPath(entry.filePath)}>
                                            <span className="truncate">{logFileName(entry.filePath)}</span>
                                            <MachineBadge filePath={entry.filePath} />
                                            {entry.viewCount !== undefined && (
                                                <span className="flex-shrink-0 text-[10px] font-semibold text-amber-300 bg-amber-500/10 border border-amber-500/30 px-1.5 py-0.5 rounded-full" title={t('favorites.viewCount')}>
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
        </CollapsibleCard>
    );
};
