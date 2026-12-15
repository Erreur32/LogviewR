/**
 * Error file details popover (Analysis page)
 *
 * Shown when hovering a file row: status/level counts, top errors, suspicious entries and
 * unique messages by severity. Rendered in a portal so it can be wide and show whole log
 * lines instead of squeezing them inside the plugin column.
 */

import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Info } from 'lucide-react';
import { getErrorExplanation } from '../../utils/errorExplanations';
import type { ErrorFileSummary, UniqueErrorSample } from './ErrorFilesCard';

const SEVERITY_ORDER: ('error' | 'warn' | 'info' | 'debug')[] = ['error', 'warn', 'info', 'debug'];
const SEVERITY_LABEL: Record<(typeof SEVERITY_ORDER)[number], string> = {
    error: 'dashboard.severityError',
    warn: 'dashboard.severityWarn',
    info: 'dashboard.severityInfo',
    debug: 'dashboard.severityDebug'
};
const LEVEL_COLOR: Record<string, string> = {
    error: 'text-red-400',
    warn: 'text-amber-400',
    info: 'text-blue-400'
};
const WEB_PLUGINS = ['apache', 'nginx', 'npm'];
const MAX_SAMPLES = 5;
const MARGIN = 12;

/** Maps a SuspiciousFinding category (raw or "injection:<sub>") to its i18n key. */
function suspiciousCategoryKey(category: string): string {
    const sub = category.startsWith('injection:') ? category.slice('injection:'.length) : category;
    return `dashboard.suspiciousCategory.${sub}`;
}

const Badge: React.FC<{ className: string; label: string; value: number | undefined }> = ({ className, label, value }) =>
    (value ?? 0) > 0 ? <span className={`text-xs px-1.5 py-0.5 rounded ${className}`}>{label}: {value}</span> : null;

/** One log line: count, optional tag, whole message (wrapped, never cut). */
const SampleLine: React.FC<{ count: number; tag?: React.ReactNode; message: string; border: string; extra?: React.ReactNode }> = ({ count, tag, message, border, extra }) => (
    <li className={`text-xs text-gray-300 font-mono pl-2 border-l-2 ${border}`}>
        <span className="flex items-start gap-2">
            <span className="text-gray-500 shrink-0">×{count}</span>
            {tag}
            <span className="flex-1 break-all whitespace-pre-wrap">{message}</span>
            {extra}
        </span>
    </li>
);

interface ErrorFileDetailsPopoverProps {
    file: ErrorFileSummary;
    /** Row the popover is attached to */
    anchor: HTMLElement;
    onMouseEnter: () => void;
    onMouseLeave: () => void;
}

export const ErrorFileDetailsPopover: React.FC<ErrorFileDetailsPopoverProps> = ({ file, anchor, onMouseEnter, onMouseLeave }) => {
    const { t } = useTranslation();
    const boxRef = useRef<HTMLDivElement>(null);
    const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

    // Below the row when it fits, else above; clamped to the viewport.
    useLayoutEffect(() => {
        const box = boxRef.current;
        if (!box) return;
        const row = anchor.getBoundingClientRect();
        const br = box.getBoundingClientRect();
        const left = Math.max(MARGIN, Math.min(row.left, window.innerWidth - br.width - MARGIN));
        const fitsBelow = row.bottom + 6 + br.height <= window.innerHeight - MARGIN;
        const top = fitsBelow ? row.bottom + 6 : Math.max(MARGIN, row.top - 6 - br.height);
        setPos({ left, top });
    }, [anchor, file]);

    const suspicious = file.suspiciousFindings ?? [];
    const topErrors = file.topErrors ?? [];
    const hasSamples = topErrors.length > 0 || SEVERITY_ORDER.some((sev) => (file.uniqueErrorsBySeverity[sev]?.length ?? 0) > 0);
    const isWeb = WEB_PLUGINS.includes(file.pluginId);

    const explanationIcon = (sample: UniqueErrorSample) => {
        const explanation = isWeb ? getErrorExplanation(sample.message, sample.level) : null;
        if (!explanation) return undefined;
        const text = `${t('dashboard.possibleExplanation')}: ${explanation.explanation}\n${t('dashboard.howToFix')}: ${explanation.howToFix}${explanation.possibleIntrusion ? `\n${t('dashboard.suspiciousIntrusion')}` : ''}`;
        return <span className="shrink-0 text-blue-400 cursor-help" title={text}><Info size={12} /></span>;
    };

    return createPortal(
        <div
            ref={boxRef}
            role="dialog"
            aria-label={file.fileName}
            onMouseEnter={onMouseEnter}
            onMouseLeave={onMouseLeave}
            className="fixed z-[10002] rounded-lg border border-theme-border bg-[#161b22] shadow-2xl p-3 space-y-3"
            style={{
                left: pos?.left ?? 0,
                top: pos?.top ?? 0,
                width: 'min(960px, calc(100vw - 24px))',
                visibility: pos ? 'visible' : 'hidden'
            }}
        >
            <div>
                <p className="text-sm font-semibold text-theme-primary">{file.fileName}</p>
                <p className="text-xs text-gray-500 font-mono break-all">{file.filePath}</p>
            </div>

            <div className="flex flex-wrap gap-2">
                <Badge className="text-amber-400 bg-amber-500/20" label={t('dashboard.badge4xx')} value={file.count4xx} />
                <Badge className="text-red-400 bg-red-500/20" label={t('dashboard.badge5xx')} value={file.count5xx} />
                <Badge className="text-blue-400 bg-blue-500/20" label={t('dashboard.badge3xx')} value={file.count3xx} />
                <Badge className="text-red-400 bg-red-500/20" label={t('dashboard.badgeError')} value={file.countErrorTag} />
                <Badge className="text-amber-400 bg-amber-500/20" label={t('dashboard.badgeWarn')} value={file.countWarnTag} />
                <Badge
                    className="text-red-300 bg-red-600/30 font-semibold"
                    label={`⚠ ${t('dashboard.badgeSuspicious')}`}
                    value={suspicious.reduce((sum, f) => sum + f.count, 0)}
                />
            </div>

            {!hasSamples && <p className="text-xs text-gray-500 italic">{t('dashboard.errorDetailComingSoon')}</p>}

            {topErrors.length > 0 && (
                <div>
                    <p className="text-xs font-medium text-gray-400 mb-1">{t('dashboard.errorSummaryTopErrorsTitle')} ({topErrors.length})</p>
                    <ul className="space-y-0.5">
                        {topErrors.slice(0, MAX_SAMPLES).map((sample, i) => (
                            <SampleLine
                                key={`top-${i}-${sample.message.slice(0, 40)}`}
                                count={sample.count}
                                border="border-cyan-600/60"
                                tag={<span className={`shrink-0 uppercase text-[10px] font-semibold ${LEVEL_COLOR[sample.level] ?? 'text-gray-400'}`}>{sample.level}</span>}
                                message={sample.message}
                            />
                        ))}
                    </ul>
                </div>
            )}

            {suspicious.length > 0 && (
                <div>
                    <p className="text-xs font-medium text-red-400 mb-1">{t('dashboard.badgeSuspicious')} ({suspicious.length})</p>
                    <ul className="space-y-0.5">
                        {suspicious.map((finding, i) => (
                            <SampleLine
                                key={`suspicious-${i}-${finding.category}`}
                                count={finding.count}
                                border="border-red-500/60"
                                tag={<span className="shrink-0 uppercase text-[10px] font-semibold text-red-400">{t(suspiciousCategoryKey(finding.category))}</span>}
                                message={finding.sample}
                            />
                        ))}
                    </ul>
                </div>
            )}

            {SEVERITY_ORDER.map((sev) => {
                const samples = file.uniqueErrorsBySeverity[sev];
                if (!samples?.length) return null;
                return (
                    <div key={sev}>
                        <p className="text-xs font-medium text-gray-400 mb-1">{t(SEVERITY_LABEL[sev])} ({samples.length})</p>
                        <ul className="space-y-0.5">
                            {samples.slice(0, MAX_SAMPLES).map((sample, i) => (
                                <SampleLine
                                    key={`${sev}-${i}-${sample.message.slice(0, 40)}`}
                                    count={sample.count}
                                    border="border-gray-600"
                                    message={sample.message}
                                    extra={explanationIcon(sample)}
                                />
                            ))}
                            {samples.length > MAX_SAMPLES && (
                                <li className="text-xs text-gray-500 pl-2">+{samples.length - MAX_SAMPLES} {t('dashboard.moreErrors')}</li>
                            )}
                        </ul>
                    </div>
                );
            })}
        </div>,
        document.body
    );
};
