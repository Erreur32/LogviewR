/**
 * Text in the bubble of a bar, shared by PeakHoursChart and DayOfWeekChart: its name, its requests, and its
 * share of the total and of the peak.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';

interface BarTipContentProps {
    title: string;
    count: number;
    total: number;
    max: number;
    requestsLabel: string;
    accentColor: string;
    /** Shown on the highest bar only */
    peakText?: string;
}

export const BarTipContent: React.FC<BarTipContentProps> = ({ title, count, total, max, requestsLabel, accentColor, peakText }) => {
    const { t } = useTranslation();
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '.18rem' }}>
            <div style={{ fontWeight: 700, color: accentColor, fontSize: '.85rem' }}>{title}</div>
            <div style={{ fontSize: '.78rem', color: '#e6edf3' }}>{count} {requestsLabel.toLowerCase()}</div>
            {total > 0 && count > 0 && (
                <div style={{ fontSize: '.7rem', color: '#6b7280' }}>
                    {t('charts.shareOfTotal', { total: Math.round(count / total * 100), peak: Math.round(count / max * 100) })}
                </div>
            )}
            {peakText && <div style={{ fontSize: '.7rem', color: accentColor, fontWeight: 600 }}>{peakText}</div>}
            {count === 0 && <div style={{ fontSize: '.7rem', color: '#6b7280' }}>{t('charts.noRequest')}</div>}
        </div>
    );
};
