/**
 * PeakHoursChart - Vertical bar chart showing request distribution by hour of day (0-23h).
 *
 * Aggregates timeseries data by hour. RGBA alpha-based coloring, peak bar highlighted,
 * follow-mouse tooltip with %, summary line. Modelled after the old Fail2ban stats heatmap.
 */

import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import React, { useMemo, useState } from 'react';
import { BarTipContent } from './BarTipContent';
import { HeatmapTooltip } from './HeatmapShared';

export interface PeakHoursDataPoint {
    label: string;
    count: number;
}

interface PeakHoursChartProps {
    data: PeakHoursDataPoint[];
    noDataText?: string;
    height?: number;
    requestsLabel?: string;
    /** RGB triplet for bar color, e.g. '16, 185, 129' (emerald) */
    barRgb?: string;
    accentColor?: string;
}

const DEFAULT_RGB   = '16, 185, 129'; // emerald-500
const DEFAULT_COLOR = '#10b981';

export const PeakHoursChart: React.FC<PeakHoursChartProps> = ({
    data,
    noDataText = i18n.t('charts.noData'),
    height = 120,
    requestsLabel = 'Requests',
    barRgb   = DEFAULT_RGB,
    accentColor = DEFAULT_COLOR,
}) => {
    const { t } = useTranslation();
    const [tip, setTip] = useState<{ x: number; y: number; content: React.ReactNode } | null>(null);

    const hourData = useMemo(() => {
        const hours = new Array(24).fill(0);
        for (const d of data) {
            try {
                let s = d.label;
                if (s.length === 10) s += 'T00:00:00';
                else if (s.length === 13) s += ':00:00';
                else if (s.length === 16) s += ':00';
                const date = new Date(s);
                if (!Number.isNaN(date.getTime())) hours[date.getHours()] += d.count;
            } catch { /* skip */ }
        }
        return hours;
    }, [data]);

    const maxVal  = Math.max(...hourData, 1);
    const total   = hourData.reduce((s, c) => s + c, 0);
    const peakIdx = hourData.indexOf(Math.max(...hourData));

    if (!data.length) {
        return <div className="h-32 flex items-center justify-center text-gray-500 text-sm">{noDataText}</div>;
    }

    return (
        <div>
            {/* bars */}
            <div style={{ display: 'grid', gridTemplateColumns: '32px repeat(24, 1fr)', gap: 3, height, alignItems: 'end', width: '100%' }}>
                <div />
                {hourData.map((cnt, h) => {
                    const barH   = cnt === 0 ? 4 : Math.max(8, Math.round(cnt / maxVal * height));
                    const alpha  = cnt === 0 ? 0 : 0.2 + (cnt / maxVal) * 0.8;
                    const bg     = cnt === 0 ? '#1f2937' : `rgba(${barRgb},${alpha.toFixed(2)})`;
                    const isPeak = h === peakIdx && cnt > 0;
                    return (
                        <div
                            key={h}
                            style={{
                                height: barH,
                                background: bg,
                                borderRadius: '3px 3px 0 0',
                                outline: isPeak ? `1px solid rgba(${barRgb},.7)` : undefined,
                                cursor: cnt > 0 ? 'default' : undefined,
                            }}
                            onMouseMove={e => setTip({ x: e.clientX, y: e.clientY, content: (
                                <BarTipContent title={`${h}h - ${h + 1}h`} count={cnt} total={total} max={maxVal} requestsLabel={requestsLabel} accentColor={accentColor} peakText={isPeak ? t('charts.peakHour') : undefined} />
                            )})}
                            onMouseLeave={() => setTip(null)}
                        />
                    );
                })}
            </div>

            {/* hour labels */}
            <div style={{ display: 'grid', gridTemplateColumns: '32px repeat(24, 1fr)', gap: 3, paddingTop: '.25rem', width: '100%' }}>
                <div />
                {hourData.map((_, h) => (
                    <div key={h} style={{ fontSize: '.58rem', color: '#6b7280', textAlign: 'center', lineHeight: 1 }}>
                        {h % 6 === 0 ? `${h}h` : ''}
                    </div>
                ))}
            </div>

            {/* peak summary */}
            <div style={{ paddingTop: '.45rem', fontSize: '.78rem', color: '#6b7280' }}>
                {t('charts.peak')}: <strong style={{ color: accentColor }}>{peakIdx}h</strong>
                &nbsp;&nbsp;{hourData[peakIdx]} {requestsLabel.toLowerCase()}
            </div>

            {/* follow-mouse tooltip */}
            <HeatmapTooltip tip={tip} cellRgb={barRgb} />
        </div>
    );
};
