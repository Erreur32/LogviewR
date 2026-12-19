/**
 * HeatmapChart - GitHub-contributions-style calendar heatmap.
 *
 * Renders a grid: columns = weeks, rows = days of the week (Mon-Sun).
 * RGBA alpha-based coloring, follow-mouse tooltip with rich content, legend.
 * Modelled after the old Fail2ban stats heatmap.
 */

import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import React, { useMemo, useState } from 'react';
import { useContainerWidth } from '../../hooks/useContainerWidth';
import { fitHeatmapCellSize } from './heatmapCellSize';
import { HeatmapLegend, HeatmapTooltip } from './HeatmapShared';

export interface HeatmapDataPoint {
    label: string;
    count: number;
}

interface HeatmapChartProps {
    data: HeatmapDataPoint[];
    noDataText?: string;
    dayLabels?: string[];
    /** RGB triplet for cell color, e.g. '16, 185, 129' (emerald) */
    cellRgb?: string;
    accentColor?: string;
    requestsLabel?: string;
}

const DEFAULT_DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DEFAULT_RGB        = '16, 185, 129'; // emerald-500
const DEFAULT_COLOR      = '#10b981';

interface WeekCell {
    date: Date;
    count: number;
    dayOfWeek: number;
    weekIdx: number;
}

export const HeatmapChart: React.FC<HeatmapChartProps> = ({
    data,
    noDataText    = i18n.t('charts.noData'),
    dayLabels     = DEFAULT_DAY_LABELS,
    cellRgb       = DEFAULT_RGB,
    accentColor   = DEFAULT_COLOR,
    requestsLabel = 'Requests',
}) => {
    const { t } = useTranslation();
    const [tip, setTip] = useState<{ x: number; y: number; content: React.ReactNode } | null>(null);

    const { cells, weeks, maxCount, monthLabels } = useMemo(() => {
        if (!data.length) return { cells: [], weeks: 0, maxCount: 0, monthLabels: [] };

        const dateMap = new Map<string, number>();
        for (const d of data) {
            const key = d.label.slice(0, 10);
            dateMap.set(key, (dateMap.get(key) ?? 0) + d.count);
        }

        const dates = Array.from(dateMap.keys()).sort((a, b) => a.localeCompare(b));
        const firstDate = new Date(dates[0] + 'T00:00:00');
        const lastDate  = new Date(dates[dates.length - 1] + 'T00:00:00');

        const startDay = firstDate.getDay();
        const mondayOffset = startDay === 0 ? -6 : 1 - startDay;
        const gridStart = new Date(firstDate);
        gridStart.setDate(gridStart.getDate() + mondayOffset);

        const result: WeekCell[] = [];
        let weekIdx = 0;
        const current = new Date(gridStart);
        const months: { label: string; weekIdx: number }[] = [];
        let lastMonth = -1;

        while (current <= lastDate || current.getDay() !== 1) {
            if (current > lastDate && current.getDay() === 1) break;
            const dayOfWeek = current.getDay() === 0 ? 6 : current.getDay() - 1;
            const key = current.toISOString().slice(0, 10);
            const count = dateMap.get(key) ?? 0;
            const m = current.getMonth();
            if (m !== lastMonth) {
                months.push({ label: current.toLocaleString('default', { month: 'short' }), weekIdx });
                lastMonth = m;
            }
            result.push({ date: new Date(current), count, dayOfWeek, weekIdx });
            current.setDate(current.getDate() + 1);
            if (current.getDay() === 1) weekIdx++;
        }

        const maxC = Math.max(...result.map(c => c.count), 0);
        return { cells: result, weeks: weekIdx + 1, maxCount: maxC, monthLabels: months };
    }, [data]);

    const total = useMemo(() => cells.reduce((s, c) => s + c.count, 0), [cells]);

    // Responsive: compute cell size from container width so the heatmap fits without horizontal scroll.
    const [containerRef, containerWidth] = useContainerWidth<HTMLDivElement>();

    if (!data.length || cells.length === 0) {
        return <div ref={containerRef} className="h-32 flex items-center justify-center text-gray-500 text-sm">{noDataText}</div>;
    }

    const labelW   = 32;
    const topPad   = 20;
    const padRight = 4;

    // Fit weeks into the available width; clamp cell size to [4..14] to stay readable.
    const { cellSize, cellGap } = fitHeatmapCellSize(containerWidth, weeks, labelW + padRight);

    const step      = cellSize + cellGap;
    const svgWidth  = labelW + weeks * step + padRight;
    const svgHeight = topPad + 7 * step + 4;

    const cellFill = (cell: WeekCell, ratio: number): string =>
        cell.count === 0 ? '#1f2937' : `rgba(${cellRgb},${(0.15 + ratio * 0.85).toFixed(2)})`;

    const buildCellTooltip = (cell: WeekCell, ratio: number): React.ReactNode => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '.18rem' }}>
            <div style={{ fontWeight: 700, color: accentColor, fontSize: '.85rem' }}>
                {cell.date.toLocaleDateString('default', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
            </div>
            <div style={{ fontSize: '.78rem', color: '#e6edf3' }}>
                {cell.count} {requestsLabel.toLowerCase()}
            </div>
            {cell.count > 0 && total > 0 && (
                <div style={{ fontSize: '.7rem', color: '#6b7280' }}>
                    {t('charts.shareOfMax', { percent: Math.round(ratio * 100) })}
                </div>
            )}
            {cell.count === 0 && (
                <div style={{ fontSize: '.7rem', color: '#6b7280' }}>{t('charts.noActivity')}</div>
            )}
        </div>
    );

    const renderCell = (cell: WeekCell, i: number) => {
        const ratio = maxCount > 0 ? cell.count / maxCount : 0;
        const content = buildCellTooltip(cell, ratio);
        return (
            <rect key={i}
                x={labelW + cell.weekIdx * step}
                y={topPad + cell.dayOfWeek * step}
                width={cellSize} height={cellSize} rx={2}
                fill={cellFill(cell, ratio)}
                style={{ cursor: cell.count > 0 ? 'default' : undefined }}
                onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, content })}
                onMouseLeave={() => setTip(null)}
            />
        );
    };

    return (
        <div ref={containerRef}>
            <svg width={svgWidth} height={svgHeight} className="block">
                {monthLabels.map((m, i) => (
                    <text key={`month-${i}`}
                        x={labelW + m.weekIdx * step + step / 2} y={12}
                        className="fill-gray-500" fontSize={10} textAnchor="start">
                        {m.label}
                    </text>
                ))}
                {dayLabels.map((label, i) =>
                    i % 2 === 0 ? (
                        <text key={`day-${i}`}
                            x={labelW - 6} y={topPad + i * step + cellSize / 2 + 4}
                            className="fill-gray-500" fontSize={10} textAnchor="end">
                            {label}
                        </text>
                    ) : null
                )}
                {cells.map((cell, i) => renderCell(cell, i))}
            </svg>

            <HeatmapLegend cellRgb={cellRgb} />
            <HeatmapTooltip tip={tip} cellRgb={cellRgb} />
        </div>
    );
};
