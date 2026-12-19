/**
 * Shown above a log when only its latest lines are loaded: how many, and a button for older ones.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { History } from 'lucide-react';

interface OlderLinesBarProps {
    loadedCount: number;
    isLoading: boolean;
    onLoadOlder: () => void;
}

export const OlderLinesBar: React.FC<OlderLinesBarProps> = ({ loadedCount, isLoading, onLoadOlder }) => {
    const { t } = useTranslation();
    return (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-cyan-500/40 bg-[#0d1518] px-4 py-2 text-xs text-gray-300">
            <span>{t('logViewer.latestLinesOnly', { count: loadedCount })}</span>
            <button
                type="button"
                onClick={onLoadOlder}
                disabled={isLoading}
                className="flex items-center gap-2 rounded border border-cyan-500/40 px-3 py-1 font-semibold text-cyan-300 transition-colors hover:border-cyan-400 hover:bg-cyan-500/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
                <History size={14} aria-hidden="true" />
                {isLoading ? t('common.loading') : t('logViewer.loadOlder')}
            </button>
        </div>
    );
};
