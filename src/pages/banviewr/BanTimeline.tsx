/**
 * BanviewR > Overview: bans over time, drawn from the hourly slots of /all/stats.
 * 24 h = one bar per hour, 7 days = one bar per 6 h, 30 days = one bar per day (local time).
 */

import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { BanStats } from './types';

const HOUR = 3600;

/** Bar width in hours for a window of `days`; null = no chart (a year of hourly slots weighs) */
export function timelineStep(days: number): number | null {
  if (days <= 1) return 1;
  if (days <= 7) return 6;
  if (days <= 30) return 24;
  return null;
}

interface Bar { start: number; bans: number; jails: Array<[string, number]> }

/** Groups the hourly slots into `count` bars of `step` hours ending with the current one */
export function buildBars(slots: BanStats['slots'], days: number, step: number, now = Date.now()): Bar[] {
  const end = new Date(now);
  end.setMinutes(0, 0, 0);
  // Daily bars start at local midnight, 6 h bars at 0/6/12/18 h
  if (step > 1) end.setHours(end.getHours() - (end.getHours() % step));
  const count = Math.ceil((days * 24) / step);
  const first = end.getTime() / 1000 - (count - 1) * step * HOUR;
  const bars: Bar[] = Array.from({ length: count }, (_, i) => ({ start: first + i * step * HOUR, bans: 0, jails: [] }));
  const perJail = bars.map(() => new Map<string, number>());
  for (const slot of slots) {
    const index = Math.floor((slot.at - first) / (step * HOUR));
    if (index < 0 || index >= count) continue;
    bars[index].bans += slot.bans;
    perJail[index].set(slot.jail, (perJail[index].get(slot.jail) ?? 0) + slot.bans);
  }
  bars.forEach((bar, i) => { bar.jails = [...perJail[i]].sort((a, b) => b[1] - a[1]).slice(0, 3); });
  return bars;
}

export const BanTimeline: React.FC<{ slots: BanStats['slots']; days: number }> = ({ slots, days }) => {
  const { t, i18n } = useTranslation();
  const step = timelineStep(days);
  const bars = useMemo(() => (step ? buildBars(slots, days, step) : []), [slots, days, step]);

  if (!step) return <div className="text-sm text-theme-tertiary">{t('banviewr.overview.timelineTooLong')}</div>;

  const max = Math.max(1, ...bars.map((b) => b.bans));
  const format = (start: number) => new Date(start * 1000).toLocaleString(i18n.language, step === 24
    ? { day: '2-digit', month: '2-digit' }
    : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const label = (bar: Bar) => [
    `${format(bar.start)} : ${t('banviewr.overview.timelineBans', { count: bar.bans })}`,
    ...bar.jails.map(([jail, bans]) => `${jail} ${bans}`),
  ].join('\n');
  const ticks = [0, Math.floor(bars.length / 2), bars.length - 1];

  return (
    <div>
      <div className="flex items-end gap-px h-32" role="img" aria-label={t('banviewr.overview.timeline')}>
        {bars.map((bar) => (
          <div key={bar.start} className="flex-1 h-full flex items-end group" title={label(bar)}>
            <div
              className="w-full rounded-t bg-red-500/70 group-hover:bg-red-400"
              style={{ height: bar.bans > 0 ? `${Math.max(3, (bar.bans / max) * 100)}%` : '1px', opacity: bar.bans > 0 ? 1 : 0.3 }}
            />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[11px] text-theme-tertiary mt-1 tabular-nums">
        {ticks.map((i) => <span key={i}>{format(bars[i].start)}</span>)}
      </div>
      <div className="text-[11px] text-theme-tertiary mt-0.5">{t('banviewr.overview.timelineMax', { count: max })}</div>
    </div>
  );
};
